-- App lock (mandatory for everyone): a 4-digit backup PIN checked by the server
-- with attempt limits, plus per-device WebAuthn credentials (Windows Hello,
-- Touch ID, fingerprint) that only the app-lock Edge Function writes and checks.
--
-- What this protects: an unattended, signed-in screen. It is a lock screen, not
-- a second sign-in factor: RLS does not depend on it, so someone with developer
-- tools and the open session can still call the API. See docs/SECURITY_MODEL.md.
-- Idempotent: safe to re-run.

-- ── tables (no direct access for app users; everything goes through functions) ──
create table if not exists public.app_lock (
  user_id uuid primary key references auth.users (id) on delete cascade,
  pin_hash text,                       -- bcrypt; the PIN itself is never stored
  failed_attempts int not null default 0,
  locked_until timestamptz,            -- wait before the next PIN attempt
  reset_required boolean not null default false, -- PIN disabled until a fresh sign-in sets a new one
  updated_at timestamptz not null default now()
);
alter table public.app_lock enable row level security;
revoke all on public.app_lock from anon, authenticated;

create table if not exists public.app_lock_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  credential_id text not null unique,  -- base64url, from the authenticator
  public_key text not null,            -- base64url COSE public key (public by design)
  counter bigint not null default 0,
  transports text[] not null default '{}',
  rp_id text not null,                 -- the web host it was registered on (credentials are origin-bound)
  label text not null default 'This device' check (char_length(label) between 1 and 80),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists app_lock_credentials_user on public.app_lock_credentials (user_id);
alter table public.app_lock_credentials enable row level security;
revoke all on public.app_lock_credentials from anon, authenticated;
-- People can see and remove their own devices; only the Edge Function adds them.
grant select (id, rp_id, label, created_at, last_used_at), delete on public.app_lock_credentials to authenticated;
drop policy if exists app_lock_credentials_select on public.app_lock_credentials;
create policy app_lock_credentials_select on public.app_lock_credentials for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists app_lock_credentials_delete on public.app_lock_credentials;
create policy app_lock_credentials_delete on public.app_lock_credentials for delete to authenticated using (user_id = (select auth.uid()));

-- One-time WebAuthn challenges. Written and consumed only by the Edge Function
-- (service role): if clients could write them, a recorded unlock could be replayed.
create table if not exists public.app_lock_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('register', 'unlock')),
  challenge text not null,
  rp_id text not null,
  expires_at timestamptz not null default now() + interval '2 minutes',
  used_at timestamptz
);
create index if not exists app_lock_challenges_user on public.app_lock_challenges (user_id);
alter table public.app_lock_challenges enable row level security;
revoke all on public.app_lock_challenges from anon, authenticated;

-- ── helpers ──
-- Mirrors isWeakPin() in src/features/applock/rules.ts.
create or replace function public.pin_is_weak(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p ~ '^(\d)\1{3}$'
      or p in ('0123','1234','2345','3456','4567','5678','6789','9876','8765','7654','6543','5432','4321','3210')
$$;

-- True when the caller's session was created (password, invite or recovery
-- link) within the window. amr timestamps survive token refreshes.
create or replace function public.session_is_fresh(p_window interval default interval '10 minutes') returns boolean
language sql stable set search_path = '' as $$
  select coalesce(
    (select max((e ->> 'timestamp')::bigint) from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) e),
    0) > extract(epoch from now() - p_window)
$$;

-- Wrong-PIN schedule: 4 free tries, then waits of 30 s, 1, 5, 15 and 30 min;
-- the 10th wrong PIN disables the PIN until a fresh sign-in sets a new one.
-- Returns a result instead of raising so the failed attempt is committed.
create or replace function public._app_lock_check(p_user uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.app_lock;
  n int;
  v_until timestamptz;
begin
  select * into r from public.app_lock where user_id = p_user for update;
  if r.pin_hash is null then return jsonb_build_object('ok', false, 'reason', 'no_pin'); end if;
  if r.reset_required then return jsonb_build_object('ok', false, 'reason', 'reset_required'); end if;
  if r.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'wait', 'locked_until', r.locked_until);
  end if;
  if coalesce(p_pin, '') ~ '^[0-9]{4}$' and extensions.crypt(p_pin, r.pin_hash) = r.pin_hash then
    update public.app_lock set failed_attempts = 0, locked_until = null, updated_at = now() where user_id = p_user;
    return jsonb_build_object('ok', true);
  end if;
  n := r.failed_attempts + 1;
  if n >= 10 then
    update public.app_lock set failed_attempts = n, locked_until = null, reset_required = true, updated_at = now() where user_id = p_user;
    return jsonb_build_object('ok', false, 'reason', 'reset_required');
  end if;
  update public.app_lock
     set failed_attempts = n,
         locked_until = now() + case n when 5 then interval '30 seconds' when 6 then interval '1 minute'
                                       when 7 then interval '5 minutes' when 8 then interval '15 minutes'
                                       when 9 then interval '30 minutes' else interval '0' end,
         updated_at = now()
   where user_id = p_user
  returning locked_until into v_until;
  return jsonb_build_object('ok', false, 'reason', 'wrong', 'remaining', 10 - n,
                            'locked_until', case when v_until > now() then v_until end);
end $$;
revoke all on function public._app_lock_check(uuid, text) from public, anon, authenticated;

-- ── API for the app ──
create or replace function public.app_lock_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r public.app_lock;
begin
  if uid is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into r from public.app_lock where user_id = uid;
  return jsonb_build_object(
    'has_pin', r.pin_hash is not null,
    'reset_required', coalesce(r.reset_required, false),
    'locked_until', case when r.locked_until > now() then r.locked_until end,
    'failed_attempts', coalesce(r.failed_attempts, 0),
    'fresh_session', public.session_is_fresh());
end $$;

create or replace function public.verify_app_lock_pin(p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  return public._app_lock_check(auth.uid(), p_pin);
end $$;

-- First PIN: no proof needed (nothing to protect yet). Changing it: the current
-- PIN (counted like any attempt) or a fresh sign-in (forgot-PIN recovery).
create or replace function public.set_app_lock_pin(p_pin text, p_current text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r public.app_lock;
  chk jsonb;
begin
  if uid is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' then raise exception 'The PIN must be 4 digits' using errcode = '22023'; end if;
  if public.pin_is_weak(p_pin) then raise exception 'That PIN is too easy to guess' using errcode = '22023'; end if;
  insert into public.app_lock (user_id) values (uid) on conflict (user_id) do nothing;
  select * into r from public.app_lock where user_id = uid for update;
  if r.pin_hash is not null and not public.session_is_fresh() then
    if r.reset_required then return jsonb_build_object('ok', false, 'reason', 'reset_required'); end if;
    chk := public._app_lock_check(uid, p_current);
    if not (chk ->> 'ok')::boolean then return chk; end if;
  end if;
  update public.app_lock
     set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)),
         failed_attempts = 0, locked_until = null, reset_required = false, updated_at = now()
   where user_id = uid;
  return jsonb_build_object('ok', true);
end $$;

-- "Forgot PIN": disables the PIN until the person signs in again and sets a new one.
create or replace function public.request_app_lock_reset() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  update public.app_lock set reset_required = true, updated_at = now() where user_id = auth.uid();
end $$;

revoke all on function public.app_lock_status(), public.verify_app_lock_pin(text), public.set_app_lock_pin(text, text),
  public.request_app_lock_reset() from public, anon;
grant execute on function public.app_lock_status(), public.verify_app_lock_pin(text), public.set_app_lock_pin(text, text),
  public.request_app_lock_reset() to authenticated;

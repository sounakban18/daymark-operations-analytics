-- Trusted provisioning of an Organization Super Admin (NOT the Platform Owner),
-- plus a server-verified "must change password" flag for accounts whose
-- initial password was set by someone else.
-- Idempotent: safe to re-run.

-- ───────────────────────── forced password change ─────────────────────────

create table if not exists public.password_change_required (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- sha256 of the auth password hash at the time the flag was set. The flag can
  -- only be cleared once the stored hash differs, i.e. the password really changed.
  password_fingerprint text not null,
  set_at timestamptz not null default now()
);

alter table public.password_change_required enable row level security;
drop policy if exists password_change_select on public.password_change_required;
create policy password_change_select on public.password_change_required for select to authenticated
  using (user_id = (select auth.uid()));
-- Clients may only learn whether the flag exists, never the fingerprint.
revoke all on public.password_change_required from anon, authenticated;
grant select (user_id, set_at) on public.password_change_required to authenticated;

create or replace function public.password_fingerprint(uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select encode(sha256(coalesce(u.encrypted_password, '')::bytea), 'hex') from auth.users u where u.id = uid
$$;

-- Called by the app after updateUser({ password }). Returns true when cleared.
create or replace function public.complete_password_change() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  delete from public.password_change_required r
  where r.user_id = auth.uid()
    and r.password_fingerprint is distinct from public.password_fingerprint(auth.uid());
  get diagnostics n = row_count;
  return n > 0 or not exists (select 1 from public.password_change_required where user_id = auth.uid());
end $$;

-- ───────────────────────── super admin provisioning ─────────────────────────

-- Server-only. Grants the org Super Admin role to an EXISTING auth user.
-- Never creates the Platform Owner. Refuses to silently change an existing
-- membership unless p_allow_existing is true (the script asks for confirmation).
create or replace function public.provision_org_super_admin(
  p_user_id uuid,
  p_org_name text default null,
  p_require_password_change boolean default false,
  p_allow_existing boolean default false,
  p_organization_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := p_organization_id;
  v_created_org boolean := false;
  v_email text;
  m public.organization_members;
begin
  select email into v_email from auth.users where id = p_user_id;
  if v_email is null then
    raise exception 'No auth user with id %', p_user_id;
  end if;

  if v_org is null then
    if (select count(*) from public.organizations) > 1 then
      raise exception 'More than one organization exists; pass p_organization_id explicitly';
    end if;
    select id into v_org from public.organizations limit 1;
    if v_org is null then
      if coalesce(btrim(p_org_name), '') = '' then
        raise exception 'No organization exists yet; an organization name is required';
      end if;
      insert into public.organizations (name) values (btrim(p_org_name)) returning id into v_org;
      v_created_org := true;
    end if;
  elsif not exists (select 1 from public.organizations where id = v_org) then
    raise exception 'Organization % not found', v_org;
  end if;

  -- handle_new_user normally creates this; backfill if the user predates the trigger.
  insert into public.profiles (id, display_name) values (p_user_id, left(split_part(v_email, '@', 1), 80))
  on conflict (id) do nothing;

  select * into m from public.organization_members where user_id = p_user_id;
  if found and m.organization_id <> v_org then
    raise exception 'This user already belongs to a different organization';
  end if;
  if found and not (m.role = 'super_admin' and m.status = 'active') and not p_allow_existing then
    raise exception 'User already has a % membership with role %; re-run with confirmation to promote', m.status, m.role;
  end if;

  insert into public.organization_members (organization_id, user_id, role, status, activated_at)
  values (v_org, p_user_id, 'super_admin', 'active', now())
  on conflict (organization_id, user_id) do update set role = 'super_admin', status = 'active';

  if p_require_password_change then
    insert into public.password_change_required (user_id, password_fingerprint)
    values (p_user_id, public.password_fingerprint(p_user_id))
    on conflict (user_id) do update set password_fingerprint = excluded.password_fingerprint, set_at = now();
  end if;

  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (v_org, null, 'super_admin.provision', 'organization_members', p_user_id::text,
          jsonb_build_object('previous_role', m.role, 'previous_status', m.status, 'created_org', v_created_org,
                             'require_password_change', p_require_password_change));

  return jsonb_build_object(
    'organization_id', v_org,
    'created_organization', v_created_org,
    'previous_role', m.role,
    'previous_status', m.status,
    'role', 'super_admin',
    'status', 'active',
    'is_platform_owner', public.is_platform_owner(p_user_id)
  );
end $$;

revoke execute on function public.provision_org_super_admin(uuid, text, boolean, boolean, uuid) from public, anon, authenticated;
grant execute on function public.provision_org_super_admin(uuid, text, boolean, boolean, uuid) to service_role;
revoke execute on function public.password_fingerprint(uuid) from public, anon, authenticated;
revoke execute on function public.complete_password_change() from public, anon;

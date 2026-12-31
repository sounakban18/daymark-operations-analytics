-- Optional provision-once signing keys for installations without Edge Function
-- VAPID secrets. Only the sender can read this RPC. Never put a private key in
-- a migration, a client response, or a pg_net request.
create or replace function public.push_vapid_keys(p_candidate jsonb default null, p_secret text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  keys jsonb;
  subject text;
begin
  if p_candidate is not null then
    if p_secret is null or not exists (
      select 1 from vault.decrypted_secrets where name = 'push_wake_secret' and decrypted_secret = p_secret
    ) then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    perform pg_advisory_xact_lock(hashtext('daymark.push_vapid_keys'));
  end if;
  select decrypted_secret::jsonb into keys from vault.decrypted_secrets where name = 'push_vapid_keys';
  if keys is null and p_candidate is not null then
    select decrypted_secret into subject from vault.decrypted_secrets where name = 'push_vapid_subject';
    if subject is null or subject !~ '^(mailto:|https://)[^[:space:]]+$'
       or coalesce(p_candidate->>'publicKey', '') !~ '^B[A-Za-z0-9_-]{86}$'
       or coalesce(p_candidate->>'privateKey', '') !~ '^[A-Za-z0-9_-]{43}$' then
      raise exception 'Missing or invalid Web Push configuration';
    end if;
    keys := jsonb_build_object('publicKey', p_candidate->>'publicKey',
                               'privateKey', p_candidate->>'privateKey', 'subject', subject);
    perform vault.create_secret(keys::text, 'push_vapid_keys', 'Daymark Web Push signing keys');
  end if;
  return keys;
end $$;
revoke all on function public.push_vapid_keys(jsonb, text) from public, anon, authenticated;
grant execute on function public.push_vapid_keys(jsonb, text) to service_role;

-- The test button targets one registered device of the verified caller.
-- Reset the cooldown only when the subscription itself is removed.
alter table public.push_subscriptions add column if not exists last_test_at timestamptz;
create or replace function public.push_test_subscription(p_user uuid, p_endpoint text)
returns table(endpoint text, p256dh text, auth text)
language sql security definer set search_path = '' as $$
  update public.push_subscriptions s set last_test_at = now()
  where s.user_id = p_user and s.endpoint = p_endpoint
    and (s.last_test_at is null or s.last_test_at < now() - interval '30 seconds')
    and exists (select 1 from public.organization_members m
                where m.user_id = p_user and m.organization_id = s.organization_id and m.status = 'active')
  returning s.endpoint, s.p256dh, s.auth
$$;
revoke all on function public.push_test_subscription(uuid, text) from public, anon, authenticated;
grant execute on function public.push_test_subscription(uuid, text) to service_role;

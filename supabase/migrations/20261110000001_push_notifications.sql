-- Web push: a browser alert when Daymark has something for you, with the app closed.
-- Plan and decisions: docs/PUSH_NOTIFICATIONS_PLAN.md.
--
-- public.notify stays the only gate for notifications and is not changed: a trigger
-- on what it actually inserts adds to a private queue. Every chat message queues too.
-- The send-push Edge Function drains the queue through push_claim, which checks
-- everything again and returns only a browser address and fixed text. The text never
-- includes a name, chat, task or message, so a lock screen shows nothing private.
-- Idempotent: safe to re-run.

create extension if not exists pg_net with schema extensions;
-- Supabase's setup lets API roles call pg_net. Only the database itself needs it.
revoke usage on schema net from anon, authenticated;
revoke execute on all functions in schema net from anon, authenticated;

-- Protects the wake call from strangers. It unlocks nothing else: the call has no
-- input, so at worst someone makes the sender look at the queue early. pg_net keeps
-- request headers in a table until sent, so the service-role key must never go there.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'push_wake_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_wake_secret', 'Wakes the Daymark push sender');
  end if;
end $$;

-- ── Tables (no direct access for anyone in the app) ──
create table if not exists public.push_subscriptions (
  endpoint text primary key, -- one browser, one person: signing in on it moves it
  user_id uuid not null references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);

create table if not exists public.push_queue (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  type text not null, -- a notification type, or 'message' for a chat message
  notification_id uuid references public.notifications (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  queued_at timestamptz not null default now(),
  claimed_at timestamptz,
  attempts integer not null default 0,
  constraint push_queue_one_source check (num_nonnulls(notification_id, message_id) = 1)
);
create index if not exists push_queue_oldest on public.push_queue (queued_at);

alter table public.push_subscriptions enable row level security;
alter table public.push_queue enable row level security;
revoke all on public.push_subscriptions, public.push_queue from anon, authenticated;

-- ── Turning it on and off ──
create or replace function public.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.current_org_id();
begin
  if v_org is null then
    raise exception 'Only active members can turn on push notifications' using errcode = '42501';
  end if;
  -- The sender calls this address with its own credentials, so it can only ever be a real push service.
  if length(p_endpoint) > 1000
     or p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]]+$' then
    raise exception 'This browser''s push service isn''t supported' using errcode = '22023';
  end if;
  if p_p256dh !~ '^[A-Za-z0-9_-]{87}=?$' or p_auth !~ '^[A-Za-z0-9_-]{22}(==)?$' then
    raise exception 'This browser sent an invalid push subscription' using errcode = '22023';
  end if;
  insert into public.push_subscriptions (endpoint, user_id, organization_id, p256dh, auth)
  values (p_endpoint, auth.uid(), v_org, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, organization_id = excluded.organization_id,
        p256dh = excluded.p256dh, auth = excluded.auth, last_seen_at = now();
end $$;

-- No address: all of mine (Sign out everywhere). Works for anyone signed in, so a
-- deactivated person can still sign out cleanly.
create or replace function public.unregister_push_subscription(p_endpoint text default null) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions s
  where s.user_id = auth.uid() and (p_endpoint is null or s.endpoint = p_endpoint)
$$;

revoke execute on function public.register_push_subscription(text, text, text), public.unregister_push_subscription(text) from public, anon;
grant execute on function public.register_push_subscription(text, text, text), public.unregister_push_subscription(text) to authenticated;

create or replace function public.members_remove_push_subscriptions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_subscriptions s where s.user_id = old.user_id;
  return null;
end $$;
revoke execute on function public.members_remove_push_subscriptions() from public, anon, authenticated;

drop trigger if exists members_remove_push_after_status on public.organization_members;
create trigger members_remove_push_after_status after update of status on public.organization_members
for each row when (new.status <> 'active') execute function public.members_remove_push_subscriptions();
drop trigger if exists members_remove_push_after_delete on public.organization_members;
create trigger members_remove_push_after_delete after delete on public.organization_members
for each row execute function public.members_remove_push_subscriptions();

-- ── Waking the sender ──
-- The address is added by hand at rollout (docs/SETUP.md). While it's missing, this
-- does nothing, which makes it the on-switch and the kill switch.
-- This runs inside the transaction of whoever is sending a message, so a failure here
-- must never stop them.
create or replace function public.push_wake() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if current_setting('daymark.push_woken', true) = '1' then
    return; -- once per transaction is enough: the sender empties the whole queue
  end if;
  perform set_config('daymark.push_woken', '1', true);
  select max(s.decrypted_secret) filter (where s.name = 'push_function_url'),
         max(s.decrypted_secret) filter (where s.name = 'push_wake_secret')
    into v_url, v_secret
  from vault.decrypted_secrets s where s.name in ('push_function_url', 'push_wake_secret');
  if v_url is not null then
    perform net.http_post(url := v_url, headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
                          timeout_milliseconds := 10000);
  end if;
exception when others then
  raise warning '[daymark] push wake failed: %', sqlerrm;
end $$;
revoke execute on function public.push_wake() from public, anon, authenticated;

-- Every minute: a lost wake or a failed run mustn't strand anything. Old rows go even
-- with sending switched off, so the queue can't grow without limit.
create or replace function public.push_sweep() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_queue q where q.queued_at < now() - interval '1 hour';
  if exists (select 1 from public.push_queue q where q.claimed_at is null or q.claimed_at < now() - interval '2 minutes') then
    perform public.push_wake();
  end if;
end $$;
revoke execute on function public.push_sweep() from public, anon, authenticated;

-- ── What goes in the queue ──
-- A trigger rather than a change inside notify: its "on conflict do nothing" means this
-- fires only for rows really inserted, so duplicates, a type turned off and people with
-- no access produce nothing. Held rows stay out: releasing Do not disturb sends no pushes
-- (decided 2026-11-02), everything waits in the app.
create or replace function public.notifications_enqueue_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.push_subscriptions s where s.user_id = new.recipient_id) then
    insert into public.push_queue (recipient_id, type, notification_id) values (new.recipient_id, new.type, new.id);
    perform public.push_wake();
  end if;
  return null;
end $$;
revoke execute on function public.notifications_enqueue_push() from public, anon, authenticated;

drop trigger if exists notifications_enqueue_push on public.notifications;
create trigger notifications_enqueue_push after insert on public.notifications
for each row when (not new.held) execute function public.notifications_enqueue_push();

-- Every chat message, for everyone in the chat with push on (decided 2026-11-02).
-- Who may really read it is checked in push_claim. Someone getting a mention or reply
-- push for this message doesn't get a second one. Preferences are compared as JSON,
-- never cast, because a bad value must not stop a message being sent.
create or replace function public.messages_enqueue_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_reply_author uuid;
begin
  select m.author_id into v_reply_author from public.messages m where m.id = new.reply_to_id;
  insert into public.push_queue (recipient_id, type, message_id)
  select gm.user_id, 'message', new.id
  from public.group_members gm
  join public.profiles p on p.id = gm.user_id
  where gm.group_id = new.group_id
    and gm.user_id is distinct from new.author_id
    and exists (select 1 from public.push_subscriptions s where s.user_id = gm.user_id)
    and not (gm.user_id = any (new.mentions) and p.notification_prefs -> 'mention' is distinct from 'false'::jsonb)
    and not (gm.user_id is not distinct from v_reply_author and p.notification_prefs -> 'reply' is distinct from 'false'::jsonb);
  if found then
    perform public.push_wake();
  end if;
  return null;
end $$;
revoke execute on function public.messages_enqueue_push() from public, anon, authenticated;

drop trigger if exists messages_enqueue_push on public.messages;
create trigger messages_enqueue_push after insert on public.messages
for each row when (new.restore_id is null) execute function public.messages_enqueue_push();

-- ── Sending ──
create or replace function public.push_text(p_type text) returns text
language sql immutable set search_path = '' as $$
  select case p_type
    when 'message' then 'New message in a chat'
    when 'assignment' then 'You have a new task'
    when 'mention' then 'You were mentioned in a chat'
    when 'reply' then 'Someone replied to you in a chat'
    when 'due_soon' then 'A task is due within 24 hours'
    when 'overdue' then 'A task is overdue'
    when 'approval_requested' then 'A task is waiting for your approval'
    when 'approval_result' then 'Your task was approved or sent back'
    when 'task_update' then 'A task''s status changed'
    when 'series_notice' then 'There''s an update on a repeating task'
    else 'You have a new notification'
  end
$$;
revoke execute on function public.push_text(text) from public, anon, authenticated;

-- Things can change between queueing and sending. The rules are the ones notify
-- and RLS already use, applied to the person receiving.
create or replace function public.push_still_allowed(q public.push_queue) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  n public.notifications;
  v_group uuid;
begin
  if not exists (select 1 from public.organization_members m where m.user_id = q.recipient_id and m.status = 'active')
     or exists (select 1 from public.user_availability a where a.user_id = q.recipient_id and a.offline_since is not null)
     or exists (select 1 from public.profiles p where p.id = q.recipient_id and p.notification_prefs -> q.type = 'false'::jsonb) then
    return false;
  end if;
  if q.message_id is not null then
    select m.group_id into v_group from public.messages m where m.id = q.message_id;
  else
    select * into n from public.notifications x where x.id = q.notification_id;
    if n.read_at is not null then
      return false;
    end if;
    if n.task_id is not null then
      return exists (select 1 from public.tasks t where t.id = n.task_id and public.task_row_visible_to(q.recipient_id, t));
    end if;
    v_group := n.group_id;
    if v_group is null then
      return true;
    end if;
  end if;
  return public.user_in_group(q.recipient_id, v_group) and public.user_has_perm(q.recipient_id, 'chat.read', v_group);
end $$;
revoke execute on function public.push_still_allowed(public.push_queue) from public, anon, authenticated;

-- Hands the sender what to deliver: one row per browser. A row that isn't settled comes
-- back after 2 minutes, up to 5 tries. Links hold only ids, and the screens they open
-- check access again.
create or replace function public.push_claim(p_secret text, p_limit integer default 100)
returns table (queue_id uuid, endpoint text, p256dh text, auth text, body text, url text, tag text)
language plpgsql security definer set search_path = '' as $$
declare
  q public.push_queue;
  v_group uuid;
begin
  if p_secret is distinct from (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_wake_secret') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  for q in
    select w.* from public.push_queue w
    where w.claimed_at is null or w.claimed_at < now() - interval '2 minutes'
    order by w.queued_at
    limit p_limit
    for update skip locked
  loop
    if q.attempts >= 5 or q.queued_at < now() - interval '1 hour' or not public.push_still_allowed(q) then
      delete from public.push_queue x where x.id = q.id;
      continue;
    end if;
    select m.group_id into v_group from public.messages m where m.id = q.message_id;
    return query
      select q.id, s.endpoint, s.p256dh, s.auth, public.push_text(q.type),
             case when q.message_id is not null then format('/chats/%s?message=%s', v_group, q.message_id)
                  else '/notifications?open=' || q.notification_id end,
             -- A chat's messages replace each other on screen; other alerts stay separate.
             case when q.message_id is not null then 'chat:' || v_group else q.notification_id::text end
      from public.push_subscriptions s where s.user_id = q.recipient_id;
    if found then
      update public.push_queue x set claimed_at = now(), attempts = x.attempts + 1 where x.id = q.id;
    else
      delete from public.push_queue x where x.id = q.id;
    end if;
  end loop;
end $$;

-- Done: those queue rows are finished, and those browsers told us they're gone for good.
create or replace function public.push_settle(p_done uuid[], p_gone text[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_queue q where q.id = any (p_done);
  delete from public.push_subscriptions s where s.endpoint = any (p_gone);
$$;

revoke execute on function public.push_claim(text, integer), public.push_settle(uuid[], text[]) from public, anon, authenticated;
grant execute on function public.push_claim(text, integer), public.push_settle(uuid[], text[]) to service_role;

-- ── Deadline reminders with the app closed ──
-- refresh_deadline_notifications only runs when someone opens the app. This does the
-- same for everyone, with the same dedupe keys, so whichever runs first wins.
create or replace function public.generate_deadline_notifications() returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.tasks;
  u uuid;
begin
  for t in
    select x.* from public.tasks x
    where x.status <> 'completed' and x.due_at is not null and x.due_at < now() + interval '24 hours'
  loop
    foreach u in array array_remove(array_prepend(t.assignee_id, t.co_assignees), null) loop
      perform public.notify(
        u,
        case when t.due_at < now() then 'overdue' else 'due_soon' end,
        t.id, t.group_id, null,
        (case when t.due_at < now() then 'overdue:' else 'due_soon:' end) || t.id || ':' || extract(epoch from t.due_at)::bigint
      );
    end loop;
  end loop;
end $$;
revoke execute on function public.generate_deadline_notifications() from public, anon, authenticated;

-- ── Schedules ──
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('daymark-push-sweep', 'daymark-deadlines', 'daymark-push-cleanup');
  perform cron.schedule('daymark-push-sweep', '* * * * *', 'select public.push_sweep()');
  perform cron.schedule('daymark-deadlines', '*/15 * * * *', 'select public.generate_deadline_notifications()');
  -- A browser not seen for 90 days has probably gone; opening Daymark there adds it back.
  perform cron.schedule('daymark-push-cleanup', '23 4 * * *', $job$delete from public.push_subscriptions where last_seen_at < now() - interval '90 days'$job$);
end $$;

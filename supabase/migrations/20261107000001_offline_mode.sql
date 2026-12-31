-- Personal Offline mode for the workspace owner and administrators. While it's
-- on: they look offline to everyone, every new notification is held, and new
-- messages from others stay hidden from them. The team chats normally. Coming
-- back releases everything at once, in one transaction, so nothing is lost or
-- duplicated. Sending stays possible and doesn't show them as online.
-- This is a choice, separate from losing the network. Idempotent: safe to re-run.

create table if not exists public.user_availability (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  offline_since timestamptz, -- null: online
  changed_at timestamptz not null default now()
);
alter table public.user_availability enable row level security;
revoke all on public.user_availability from anon, authenticated;
grant select on public.user_availability to authenticated;
drop policy if exists user_availability_select on public.user_availability;
create policy user_availability_select on public.user_availability for select to authenticated
  using (user_id = (select auth.uid()));

-- The row stays and flips (rather than being deleted) so other tabs and devices
-- hear about it: realtime can filter UPDATE events by user, not DELETE ones.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'user_availability') then
    alter publication supabase_realtime add table public.user_availability;
  end if;
end $$;

alter table public.notifications add column if not exists held boolean not null default false;
create index if not exists notifications_held on public.notifications (recipient_id) where held;

create or replace function public.my_offline_since() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select a.offline_since from public.user_availability a where a.user_id = auth.uid()
$$;
revoke execute on function public.my_offline_since() from public, anon;
grant execute on function public.my_offline_since() to authenticated;

-- ── What's held ──
-- Messages: others' messages after the moment you went offline. Your own stay visible.
drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select to authenticated
  using (organization_id = (select public.current_org_id())
         and public.is_group_member(group_id)
         and public.has_perm('chat.read', group_id)
         and ((select public.my_offline_since()) is null
              or created_at <= (select public.my_offline_since())
              or author_id = (select auth.uid())));

-- Notifications: all of them, no exceptions.
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated
  using (recipient_id = (select auth.uid()) and organization_id = (select public.current_org_id()) and not held);
drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_id = (select auth.uid()) and organization_id = (select public.current_org_id()) and not held)
  with check (recipient_id = (select auth.uid()));
drop policy if exists notifications_delete on public.notifications;
create policy notifications_delete on public.notifications for delete to authenticated
  using (recipient_id = (select auth.uid()) and not held);

create or replace function public.notify(p_recipient uuid, p_type text, p_task uuid, p_group uuid, p_message uuid, p_dedupe text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_prefs jsonb;
begin
  if p_recipient is null or (p_recipient = auth.uid() and p_type not in ('due_soon', 'overdue')) then
    return;
  end if;
  select m.organization_id, coalesce(p.notification_prefs, '{}'::jsonb) into v_org, v_prefs
  from public.organization_members m left join public.profiles p on p.id = m.user_id
  where m.user_id = p_recipient and m.status = 'active';
  if v_org is null or coalesce((v_prefs ->> p_type)::boolean, true) = false then
    return;
  end if;
  if p_task is not null and not exists (
    select 1 from public.tasks t where t.id = p_task and public.task_row_visible_to(p_recipient, t)
  ) then
    return;
  end if;
  insert into public.notifications (organization_id, recipient_id, actor_id, type, task_id, group_id, message_id, dedupe_key, held)
  values (v_org, p_recipient, auth.uid(), p_type, p_task, p_group, p_message, coalesce(p_dedupe, gen_random_uuid()::text),
          exists (select 1 from public.user_availability a where a.user_id = p_recipient and a.offline_since is not null))
  on conflict (recipient_id, dedupe_key) do nothing;
end $$;
revoke execute on function public.notify(uuid, text, uuid, uuid, uuid, text) from public, anon, authenticated;

-- Chat list: no previews, unread counts or mention marks from hidden messages.
-- SECURITY INVOKER, so messages_select above already removes them; the shape is unchanged.

-- Opening a chat while offline must not mark the hidden messages as read.
create or replace function public.group_reads_before_write() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_since timestamptz := public.my_offline_since();
begin
  if public.is_client() and v_since is not null then
    new.last_read_at := least(new.last_read_at, v_since);
  end if;
  return new;
end $$;
drop trigger if exists group_reads_before_write on public.group_reads;
create trigger group_reads_before_write before insert or update on public.group_reads
for each row execute function public.group_reads_before_write();

-- Exports follow the same rule.
create or replace function public.export_chat_history(p_group_id uuid)
returns table (id uuid, created_at timestamptz, author text, body text, attachment_name text, reply_to_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.current_org_id();
  v_since timestamptz := public.my_offline_since();
begin
  if not public.is_org_admin() then
    raise exception 'Only the workspace owner or an administrator can export chat history' using errcode = '42501';
  end if;
  if v_org is null or public.group_org(p_group_id) is distinct from v_org then
    raise exception 'Chat not found' using errcode = 'P0002';
  end if;
  if not public.is_group_member(p_group_id) then
    raise exception 'Join this chat before exporting it. Administrators only read chats they belong to.' using errcode = '42501';
  end if;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (v_org, auth.uid(), 'groups.export', 'groups', p_group_id::text,
          jsonb_build_object('id', p_group_id, 'name', (select g.name from public.groups g where g.id = p_group_id)));
  return query
    select m.id, m.created_at, coalesce(p.display_name, 'Unknown'), m.body, m.attachment_name, m.reply_to_id
    from public.messages m left join public.profiles p on p.id = m.author_id
    where m.group_id = p_group_id
      and (v_since is null or m.created_at <= v_since or m.author_id = auth.uid())
    order by m.created_at, m.id;
end $$;

-- ── Presence ──
create or replace function public.heartbeat(p_state text default 'active', p_client text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.current_org_id();
begin
  if auth.uid() is null or v_org is null then
    return; -- not signed in, pending or deactivated: never shown as online
  end if;
  if p_state not in ('active', 'away') then
    raise exception 'Unknown state' using errcode = '22023';
  end if;
  if public.my_offline_since() is not null then
    return; -- offline by choice: stay offline whatever the app is doing
  end if;
  insert into public.user_presence (user_id, organization_id, state, client, last_seen_at)
  values (auth.uid(), v_org, p_state, left(p_client, 40), now())
  on conflict (user_id) do update
    set organization_id = excluded.organization_id, state = excluded.state, client = excluded.client, last_seen_at = now();
end $$;

-- ── Switching ──
-- Internal: delivers everything held, in one step. Safe to repeat.
create or replace function public.release_offline(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_since timestamptz;
  v_notifications integer;
  v_messages integer;
begin
  select offline_since into v_since from public.user_availability where user_id = p_user for update;
  if v_since is null then
    return jsonb_build_object('notifications', 0, 'messages', 0);
  end if;
  select count(*) into v_messages from public.messages m
  join public.group_members gm on gm.group_id = m.group_id and gm.user_id = p_user
  where m.created_at > v_since and m.author_id <> p_user;
  update public.notifications set held = false where recipient_id = p_user and held;
  get diagnostics v_notifications = row_count;
  update public.user_availability set offline_since = null, changed_at = now() where user_id = p_user;
  return jsonb_build_object('notifications', v_notifications, 'messages', v_messages);
end $$;
revoke execute on function public.release_offline(uuid) from public, anon, authenticated;

create or replace function public.set_offline_mode(p_offline boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.current_org_id();
begin
  if not public.is_org_admin() then
    raise exception 'Only the workspace owner or an administrator can go offline' using errcode = '42501';
  end if;
  if not p_offline then
    return public.release_offline(auth.uid());
  end if;
  insert into public.user_availability (user_id, organization_id, offline_since)
  values (auth.uid(), v_org, now())
  on conflict (user_id) do update
    set offline_since = coalesce(public.user_availability.offline_since, now()), changed_at = now();
  update public.user_presence set state = 'offline' where user_id = auth.uid();
  return jsonb_build_object('notifications', 0, 'messages', 0);
end $$;

create or replace function public.my_availability() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_since timestamptz := public.my_offline_since();
begin
  if v_since is null then
    return jsonb_build_object('offline_since', null, 'held_notifications', 0, 'held_messages', 0);
  end if;
  return jsonb_build_object(
    'offline_since', v_since,
    'held_notifications', (select count(*) from public.notifications n where n.recipient_id = auth.uid() and n.held),
    'held_messages', (select count(*) from public.messages m
                      join public.group_members gm on gm.group_id = m.group_id and gm.user_id = auth.uid()
                      where m.created_at > v_since and m.author_id <> auth.uid()));
end $$;

revoke execute on function public.set_offline_mode(boolean), public.my_availability() from public, anon;
grant execute on function public.set_offline_mode(boolean), public.my_availability() to authenticated;

-- ── Losing access ends it ──
-- If someone stops being an administrator (or the owner) everything is released,
-- so nobody is stuck with hidden messages and no switch to turn it off.
create or replace function public.availability_after_access_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_user uuid := (r ->> 'user_id')::uuid;
begin
  if not exists (
    select 1 from public.organization_members m
    where m.user_id = v_user and m.status = 'active'
      and (m.role = 'super_admin' or exists (select 1 from public.platform_owners o where o.user_id = v_user))
  ) then
    perform public.release_offline(v_user);
  end if;
  return null;
end $$;
revoke execute on function public.availability_after_access_change() from public, anon, authenticated;

drop trigger if exists availability_after_member_change on public.organization_members;
create trigger availability_after_member_change after update of role, status on public.organization_members
for each row when (old.role is distinct from new.role or old.status is distinct from new.status)
execute function public.availability_after_access_change();
drop trigger if exists availability_after_owner_removed on public.platform_owners;
create trigger availability_after_owner_removed after delete on public.platform_owners
for each row execute function public.availability_after_access_change();

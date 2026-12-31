-- Chat attachments, administrator-only chat administration, chat export, and
-- presence for the "Active now" admin view. Idempotent.

-- ───────── Workspace owner / administrator ─────────
-- True for an active member of the caller's organization whose role is
-- super_admin, or the Platform Owner while they are an active member.
create or replace function public.is_org_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_member_role() = 'super_admin', false)
      or (public.current_org_id() is not null and public.is_platform_owner(auth.uid()))
$$;
revoke execute on function public.is_org_admin() from public, anon;
grant execute on function public.is_org_admin() to authenticated;

-- ───────── 1. Chat attachments ─────────
-- Private bucket: files are only reachable through short-lived signed URLs,
-- which Storage issues only when the SELECT policy below passes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-files', 'chat-files', false, 10485760, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'application/pdf', 'text/plain', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
])
on conflict (id) do update
set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- "<group id>/<random id>/<safe file name>"
create or replace function public.chat_file_group(object_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when object_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$'
              then split_part(object_name, '/', 1)::uuid end
$$;

alter table public.messages add column if not exists attachment_path text;
alter table public.messages add column if not exists attachment_name text;
alter table public.messages add column if not exists attachment_type text;
alter table public.messages add column if not exists attachment_size integer;

drop policy if exists chat_files_select on storage.objects;
drop policy if exists chat_files_insert on storage.objects;
drop policy if exists chat_files_delete on storage.objects;

-- Read: exactly the people who can read the chat's messages.
create policy chat_files_select on storage.objects for select to authenticated
  using (bucket_id = 'chat-files'
         and public.group_org(public.chat_file_group(name)) = (select public.current_org_id())
         and public.is_group_member(public.chat_file_group(name))
         and public.has_perm('chat.read', public.chat_file_group(name)));

-- Upload: exactly the people who can send in that (non-archived) chat.
create policy chat_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files'
              and public.chat_file_group(name) is not null
              and public.group_org(public.chat_file_group(name)) = (select public.current_org_id())
              and public.is_group_member(public.chat_file_group(name))
              and public.has_perm('chat.send', public.chat_file_group(name))
              and exists (select 1 from public.groups g where g.id = public.chat_file_group(storage.objects.name) and g.archived_at is null));

-- Delete: only your own upload that was never attached to a message (clean-up
-- after a failed send). Sent attachments are as immutable as messages.
create policy chat_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and owner_id = (select auth.uid())::text
         and not exists (select 1 from public.messages m where m.attachment_path = storage.objects.name));

-- A message needs text, an attachment, or both.
alter table public.messages drop constraint if exists messages_body_check;
alter table public.messages add constraint messages_body_check
  check (char_length(body) <= 4000 and (char_length(btrim(body)) >= 1 or attachment_path is not null));

alter table public.messages drop constraint if exists messages_attachment_shape;
alter table public.messages add constraint messages_attachment_shape check (
  (attachment_path is null and attachment_name is null and attachment_type is null and attachment_size is null)
  or (public.chat_file_group(attachment_path) = group_id
      and char_length(attachment_name) between 1 and 200
      and attachment_size between 1 and 10485760)
);

create or replace function public.messages_before_insert() returns trigger
language plpgsql set search_path = '' as $$
declare
  obj record;
begin
  if public.is_client() then
    new.author_id := auth.uid();
    new.created_at := now();
  end if;
  new.organization_id := public.group_org(new.group_id);
  new.body := btrim(new.body);
  if new.reply_to_id is not null and public.message_group(new.reply_to_id) is distinct from new.group_id then
    raise exception 'Replies must stay in the same group' using errcode = '22023';
  end if;
  if new.attachment_path is not null then
    -- The file must exist in this chat's folder and be the sender's own upload.
    -- Type and size come from Storage, never from the client.
    select o.owner_id, o.metadata into obj from storage.objects o
    where o.bucket_id = 'chat-files' and o.name = new.attachment_path;
    if not found or public.chat_file_group(new.attachment_path) is distinct from new.group_id
       or (public.is_client() and obj.owner_id is distinct from auth.uid()::text) then
      raise exception 'That attachment is not available. Upload it again.' using errcode = '42501';
    end if;
    new.attachment_type := obj.metadata ->> 'mimetype';
    new.attachment_size := (obj.metadata ->> 'size')::integer;
    new.attachment_name := left(btrim(coalesce(new.attachment_name, split_part(new.attachment_path, '/', 3))), 200);
  else
    new.attachment_name := null;
    new.attachment_type := null;
    new.attachment_size := null;
  end if;
  -- Keep only mentions of other people who can actually see this group.
  new.mentions := public.filter_group_mentions(new.group_id, new.author_id, new.mentions);
  return new;
end $$;

-- ───────── 2. Chat administration: owner / administrators only ─────────
-- Creating a chat and editing its name, description or department label now
-- require is_org_admin(). Archiving and membership keep their existing rules.
create or replace function public.groups_admin_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.is_client() then
    return new;
  end if;
  if tg_op = 'INSERT' and not public.is_org_admin() then
    raise exception 'Only the workspace owner or an administrator can create chats' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.name, new.description, new.department_id) is distinct from (old.name, old.description, old.department_id)
     and not public.is_org_admin() then
    raise exception 'Only the workspace owner or an administrator can edit a chat''s name or description' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists groups_admin_guard on public.groups;
create trigger groups_admin_guard before insert or update on public.groups
for each row execute function public.groups_admin_guard();

-- Export: owner / administrators, and only chats they belong to (administrators
-- never read chats they are not in). Every export is audited.
drop function if exists public.export_chat_history(uuid);
create function public.export_chat_history(p_group_id uuid)
returns table (id uuid, created_at timestamptz, author text, body text, attachment_name text, reply_to_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.current_org_id();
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
    order by m.created_at, m.id;
end $$;
revoke execute on function public.export_chat_history(uuid) from public, anon;
grant execute on function public.export_chat_history(uuid) to authenticated;

-- ───────── 3. Presence (heartbeat) ─────────
create table if not exists public.user_presence (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  state text not null default 'active' check (state in ('active', 'away', 'offline')),
  client text check (client is null or char_length(client) <= 40),
  last_seen_at timestamptz not null default now()
);
alter table public.user_presence enable row level security;

-- Only owner / administrators of the same organization can read presence.
-- Nobody writes directly: heartbeat() / presence_leave() write the caller's own row.
drop policy if exists presence_select_admins on public.user_presence;
create policy presence_select_admins on public.user_presence for select to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.is_org_admin()));
revoke all on public.user_presence from anon;
revoke insert, update, delete on public.user_presence from authenticated;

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
  insert into public.user_presence (user_id, organization_id, state, client, last_seen_at)
  values (auth.uid(), v_org, p_state, left(p_client, 40), now())
  on conflict (user_id) do update
    set organization_id = excluded.organization_id, state = excluded.state, client = excluded.client, last_seen_at = now();
end $$;

create or replace function public.presence_leave() returns void
language sql security definer set search_path = '' as $$
  update public.user_presence set state = 'offline', last_seen_at = now() where user_id = auth.uid()
$$;

revoke execute on function public.heartbeat(text, text) from public, anon;
revoke execute on function public.presence_leave() from public, anon;
grant execute on function public.heartbeat(text, text) to authenticated;
grant execute on function public.presence_leave() to authenticated;

-- Status is computed on the server clock: online = active heartbeat within 75 s,
-- away = tab/app in the background within 5 min, otherwise offline.
drop function if exists public.admin_active_users();
create function public.admin_active_users()
returns table (user_id uuid, display_name text, email text, avatar_path text, role text, job_title text,
               is_platform_owner boolean, status text, last_seen_at timestamptz, client text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_org_admin() then
    raise exception 'Only the workspace owner or an administrator can see who is online' using errcode = '42501';
  end if;
  return query
  select s.* from (
    select m.user_id, coalesce(p.display_name, '') as display_name, u.email::text as email, p.avatar_path, m.role, m.job_title,
           public.is_platform_owner(m.user_id) as is_platform_owner,
           case
             when pr.state = 'active' and pr.last_seen_at > now() - interval '75 seconds' then 'online'
             when pr.state in ('active', 'away') and pr.last_seen_at > now() - interval '5 minutes' then 'away'
             else 'offline'
           end as status,
           pr.last_seen_at, pr.client
    from public.organization_members m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = m.user_id
    left join public.user_presence pr on pr.user_id = m.user_id and pr.organization_id = m.organization_id
    where m.organization_id = public.current_org_id() and m.status = 'active'
  ) s
  order by case s.status when 'online' then 0 when 'away' then 1 else 2 end, s.last_seen_at desc nulls last, s.display_name;
end $$;
revoke execute on function public.admin_active_users() from public, anon;
grant execute on function public.admin_active_users() to authenticated;

-- Chat list preview: a file-only message reads as "📎 <file name>". Same query
-- otherwise; still SECURITY INVOKER so RLS on messages applies.
create or replace function public.list_my_groups()
returns table (id uuid, name text, description text, department_name text, last_message_at timestamptz,
               last_message_body text, last_message_author text, unread_count integer, has_mention boolean)
language sql stable set search_path = '' as $$
  select g.id, g.name, g.description, d.name, lm.created_at,
    case when lm.body = '' and lm.attachment_name is not null then '📎 ' || lm.attachment_name else lm.body end,
    p.display_name,
    (select count(*)::integer from public.messages m
      where m.group_id = g.id and m.author_id <> auth.uid() and m.created_at > coalesce(r.last_read_at, '-infinity')),
    exists (select 1 from public.messages m
      where m.group_id = g.id and auth.uid() = any (m.mentions) and m.created_at > coalesce(r.last_read_at, '-infinity'))
  from public.groups g
  join public.group_members gm on gm.group_id = g.id and gm.user_id = auth.uid()
  left join public.departments d on d.id = g.department_id
  left join public.group_reads r on r.group_id = g.id and r.user_id = auth.uid()
  left join lateral (
    select m.created_at, m.body, m.author_id, m.attachment_name from public.messages m
    where m.group_id = g.id order by m.created_at desc limit 1
  ) lm on true
  left join public.profiles p on p.id = lm.author_id
  where g.archived_at is null
  order by coalesce(lm.created_at, g.created_at) desc
$$;

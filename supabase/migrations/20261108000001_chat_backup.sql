-- Chat backup (ZIP built in the administrator's browser from data supplied here)
-- and restore (adds back only what's missing; existing data is never changed).
-- The contents list of every backup is signed with a key that never leaves the
-- database, so a restore accepts only unmodified backups made by this workspace:
-- nobody can edit a ZIP to plant messages under someone else's name.
-- Only chat data is ever read or written here: never passwords, PINs, biometric
-- registrations, sessions, roles or permissions. Idempotent: safe to re-run.

-- ── Signing key ──
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'chat_backup_signing_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'chat_backup_signing_key', 'Signs Daymark chat backups');
  end if;
end $$;

create or replace function public.chat_backup_sign(p_text text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(p_text, s.decrypted_secret, 'sha256'), 'hex')
  from vault.decrypted_secrets s where s.name = 'chat_backup_signing_key'
$$;
revoke execute on function public.chat_backup_sign(text) from public, anon, authenticated;

-- ── Tables (no direct access for anyone in the app) ──
create table if not exists public.chat_backups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  files jsonb not null default '[]'
);
create table if not exists public.chat_restores (
  id uuid primary key default gen_random_uuid(),
  backup_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  manifest jsonb not null,
  status text not null default 'staged' check (status in ('staged', 'applied', 'undone', 'cancelled')),
  open_until timestamptz, -- while set and in the future, this person may upload or clean up this backup's files
  result jsonb,
  created_at timestamptz not null default now(),
  applied_at timestamptz
);
-- A backup can be restored once (undoing it allows another try).
create unique index if not exists chat_restores_once on public.chat_restores (backup_id) where status = 'applied';
create table if not exists public.chat_restore_files (
  restore_id uuid not null references public.chat_restores (id) on delete cascade,
  chat_id uuid not null,
  doc jsonb not null,
  primary key (restore_id, chat_id)
);
alter table public.chat_backups enable row level security;
alter table public.chat_restores enable row level security;
alter table public.chat_restore_files enable row level security;
revoke all on public.chat_backups, public.chat_restores, public.chat_restore_files from anon, authenticated;

alter table public.messages add column if not exists restore_id uuid references public.chat_restores (id) on delete set null;
alter table public.groups add column if not exists restore_id uuid references public.chat_restores (id) on delete set null;
create index if not exists messages_restore on public.messages (restore_id) where restore_id is not null;

-- ── Triggers: a restore doesn't re-send notifications or re-filter old mentions ──
create or replace function public.messages_before_insert() returns trigger
language plpgsql set search_path = '' as $$
declare
  obj record;
begin
  if public.is_client() then
    new.author_id := auth.uid();
    new.created_at := now();
    new.restore_id := null;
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
  if new.restore_id is null then
    new.mentions := public.filter_group_mentions(new.group_id, new.author_id, new.mentions);
  end if;
  return new;
end $$;

create or replace function public.messages_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_reply_author uuid;
  u uuid;
begin
  if new.restore_id is not null then
    return null; -- an old message coming back: nobody needs telling again
  end if;
  foreach u in array new.mentions loop
    perform public.notify(u, 'mention', null, new.group_id, new.id);
  end loop;
  if new.reply_to_id is not null then
    select author_id into v_reply_author from public.messages where id = new.reply_to_id;
    if v_reply_author is not null and not (v_reply_author = any (new.mentions)) then
      perform public.notify(v_reply_author, 'reply', null, new.group_id, new.id);
    end if;
  end if;
  return null;
end $$;

-- ── Files during a backup or restore ──
-- A backup reads every chat's files, so an administrator may read them only while
-- their own audited backup is open (1 hour at most, closed when it finishes).
create or replace function public.has_open_chat_backup() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_backups b
                 where b.created_by = auth.uid() and b.organization_id = public.current_org_id()
                   and b.finished_at is null and b.created_at > now() - interval '1 hour')
    and public.is_org_admin()
$$;
-- A restore may touch exactly the files listed in its own signed contents list.
create or replace function public.chat_restore_allows(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_restores r
                 where r.created_by = auth.uid() and r.organization_id = public.current_org_id() and r.open_until > now()
                   and r.manifest -> 'attachments' @> jsonb_build_array(jsonb_build_object('storage_path', object_name)))
    and public.is_org_admin()
$$;
revoke execute on function public.has_open_chat_backup(), public.chat_restore_allows(text) from public, anon;
grant execute on function public.has_open_chat_backup(), public.chat_restore_allows(text) to authenticated;

drop policy if exists chat_files_select on storage.objects;
create policy chat_files_select on storage.objects for select to authenticated
  using (bucket_id = 'chat-files'
         and (
           (public.group_org(public.chat_file_group(name)) = (select public.current_org_id())
            and public.is_group_member(public.chat_file_group(name))
            and public.has_perm('chat.read', public.chat_file_group(name))
            and (owner_id = (select auth.uid())::text or public.chat_file_referenced(name) or (select public.is_org_admin())))
           or ((select public.has_open_chat_backup()) and public.group_org(public.chat_file_group(name)) = (select public.current_org_id()))
           or public.chat_restore_allows(name)));

drop policy if exists chat_files_insert on storage.objects;
create policy chat_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files'
              and public.chat_file_group(name) is not null
              and (
                (public.group_org(public.chat_file_group(name)) = (select public.current_org_id())
                 and public.is_group_member(public.chat_file_group(name))
                 and public.has_perm('chat.send', public.chat_file_group(name))
                 and exists (select 1 from public.groups g where g.id = public.chat_file_group(storage.objects.name) and g.archived_at is null))
                or public.chat_restore_allows(name)));

drop policy if exists chat_files_delete on storage.objects;
create policy chat_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files'
         and not public.chat_file_referenced(name)
         and (owner_id = (select auth.uid())::text
              or ((select public.is_org_admin()) and public.is_group_member(public.chat_file_group(name)))
              or public.chat_restore_allows(name)));

-- ── Download ──
create or replace function public.chat_backup_begin() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.current_org_id();
  b public.chat_backups;
begin
  if not public.is_org_admin() then
    raise exception 'Only the workspace owner or an administrator can back up chats' using errcode = '42501';
  end if;
  insert into public.chat_backups (organization_id, created_by) values (v_org, auth.uid()) returning * into b;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (v_org, auth.uid(), 'chats.backup', 'chats', b.id::text, jsonb_build_object('chats', (select count(*) from public.groups g where g.organization_id = v_org)));
  return jsonb_build_object('backup_id', b.id, 'chats',
    (select coalesce(jsonb_agg(g.id order by g.created_at), '[]') from public.groups g where g.organization_id = v_org));
end $$;

-- One chat, in its original order. The text returned is exactly what goes in the ZIP.
create or replace function public.chat_backup_chat(p_backup uuid, p_chat uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.chat_backups;
  v_text text;
  v_sha text;
  v_count integer;
  v_paths jsonb;
begin
  select * into b from public.chat_backups where id = p_backup and created_by = auth.uid() and finished_at is null for update;
  if not found or not public.is_org_admin() or b.organization_id is distinct from public.current_org_id()
     or public.group_org(p_chat) is distinct from b.organization_id then
    raise exception 'This backup is no longer open. Start again.' using errcode = '42501';
  end if;
  select count(*), coalesce(jsonb_agg(m.attachment_path) filter (where m.attachment_path is not null), '[]')
    into v_count, v_paths from public.messages m where m.group_id = p_chat;
  v_text := jsonb_build_object(
    'chat', (select jsonb_build_object('id', g.id, 'name', g.name, 'description', g.description, 'department_id', g.department_id,
                                       'created_by', g.created_by, 'archived_at', g.archived_at, 'created_at', g.created_at)
             from public.groups g where g.id = p_chat),
    'members', (select coalesce(jsonb_agg(gm.user_id), '[]') from public.group_members gm where gm.group_id = p_chat),
    'authors', (select coalesce(jsonb_object_agg(a.id, a.display_name), '{}')
                from (select distinct p.id, coalesce(p.display_name, '') as display_name from public.messages m
                      join public.profiles p on p.id = m.author_id where m.group_id = p_chat) a),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', m.id, 'group_id', m.group_id, 'author_id', m.author_id, 'body', m.body, 'reply_to_id', m.reply_to_id,
                    'mentions', m.mentions, 'client_id', m.client_id, 'created_at', m.created_at, 'edited_at', m.edited_at,
                    'attachment_path', m.attachment_path, 'attachment_name', m.attachment_name
                  ) order by m.created_at, m.id), '[]')
                 from public.messages m where m.group_id = p_chat)
  )::text;
  v_sha := encode(extensions.digest(convert_to(v_text, 'UTF8'), 'sha256'), 'hex');
  update public.chat_backups set files = files || jsonb_build_array(jsonb_build_object(
    'id', p_chat, 'file', 'chats/' || p_chat || '.json', 'sha256', v_sha, 'bytes', octet_length(convert_to(v_text, 'UTF8')),
    'messages', v_count, 'paths', v_paths)) where id = b.id;
  return jsonb_build_object('json', v_text, 'sha256', v_sha);
end $$;

-- Closes the backup and signs its contents list. Any file not delivered is listed
-- as missing, and the backup says it's incomplete.
create or replace function public.chat_backup_finish(p_backup uuid, p_attachments jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.chat_backups;
  v_attachments jsonb;
  v_missing jsonb;
  v_manifest text;
begin
  select * into b from public.chat_backups where id = p_backup and created_by = auth.uid() and finished_at is null for update;
  if not found or not public.is_org_admin() or b.organization_id is distinct from public.current_org_id() then
    raise exception 'This backup is no longer open. Start again.' using errcode = '42501';
  end if;
  -- Only files the chats actually refer to, with the size Storage reports.
  select coalesce(jsonb_agg(jsonb_build_object('path', 'attachments/' || (a ->> 'storage_path'), 'storage_path', a ->> 'storage_path',
                                               'sha256', a ->> 'sha256', 'size', (a ->> 'size')::bigint)), '[]')
    into v_attachments
  from jsonb_array_elements(coalesce(p_attachments, '[]')) a
  where exists (select 1 from jsonb_array_elements(b.files) f, jsonb_array_elements_text(f -> 'paths') p where p = a ->> 'storage_path')
    and (a ->> 'sha256') ~ '^[0-9a-f]{64}$'
    and exists (select 1 from storage.objects o where o.bucket_id = 'chat-files' and o.name = a ->> 'storage_path'
                                                  and (o.metadata ->> 'size')::bigint = (a ->> 'size')::bigint);
  select coalesce(jsonb_agg(distinct p), '[]') into v_missing
  from jsonb_array_elements(b.files) f, jsonb_array_elements_text(f -> 'paths') p
  where not (v_attachments @> jsonb_build_array(jsonb_build_object('storage_path', p)));
  v_manifest := jsonb_build_object(
    'format', 'daymark-chat-backup', 'version', 1, 'backup_id', b.id, 'organization_id', b.organization_id,
    'organization_name', (select o.name from public.organizations o where o.id = b.organization_id),
    'exported_at', now(), 'exported_by', auth.uid(), 'complete', jsonb_array_length(v_missing) = 0,
    'counts', jsonb_build_object('chats', jsonb_array_length(b.files),
                                 'messages', (select coalesce(sum((f ->> 'messages')::bigint), 0) from jsonb_array_elements(b.files) f),
                                 'attachments', jsonb_array_length(v_attachments)),
    'chats', (select coalesce(jsonb_agg(f - 'paths'), '[]') from jsonb_array_elements(b.files) f),
    'attachments', v_attachments, 'missing_attachments', v_missing)::text;
  update public.chat_backups set finished_at = now() where id = b.id;
  return jsonb_build_object('manifest', v_manifest, 'signature', public.chat_backup_sign(v_manifest));
end $$;

-- ── Restore ──
-- Step 1: accept only an unmodified backup of this workspace, not used before.
create or replace function public.chat_restore_begin(p_manifest text, p_signature text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.current_org_id();
  m jsonb;
  v_id uuid;
begin
  if not public.is_org_admin() then
    raise exception 'Only the workspace owner or an administrator can restore chats' using errcode = '42501';
  end if;
  if coalesce(p_signature, '') <> public.chat_backup_sign(coalesce(p_manifest, '')) then
    raise exception 'This file isn''t a Daymark backup, or it was changed after it was made' using errcode = '22023';
  end if;
  m := p_manifest::jsonb;
  if m ->> 'format' <> 'daymark-chat-backup' or (m ->> 'version')::int <> 1 then
    raise exception 'This backup was made by a version of Daymark that can''t be restored here' using errcode = '22023';
  end if;
  if (m ->> 'organization_id')::uuid is distinct from v_org then
    raise exception 'This backup belongs to another workspace' using errcode = '42501';
  end if;
  if exists (select 1 from public.chat_restores r where r.backup_id = (m ->> 'backup_id')::uuid and r.status = 'applied') then
    raise exception 'This backup has already been restored' using errcode = '22023';
  end if;
  delete from public.chat_restores where created_by = auth.uid() and status = 'staged';
  insert into public.chat_restores (backup_id, organization_id, created_by, manifest, open_until)
  values ((m ->> 'backup_id')::uuid, v_org, auth.uid(), m, now() + interval '2 hours')
  returning id into v_id;
  return v_id;
end $$;

-- Step 2: receive one chat; it must match the signed list exactly.
create or replace function public.chat_restore_stage(p_restore uuid, p_chat uuid, p_json text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.chat_restores;
  e jsonb;
  d jsonb;
begin
  select * into r from public.chat_restores
  where id = p_restore and created_by = auth.uid() and status = 'staged' and organization_id = public.current_org_id();
  if not found or not public.is_org_admin() then
    raise exception 'This restore is no longer open. Start again.' using errcode = '42501';
  end if;
  select c into e from jsonb_array_elements(r.manifest -> 'chats') c where (c ->> 'id')::uuid = p_chat;
  if e is null or encode(extensions.digest(convert_to(coalesce(p_json, ''), 'UTF8'), 'sha256'), 'hex') <> e ->> 'sha256' then
    raise exception 'A chat in this backup doesn''t match its contents list. The file may be damaged.' using errcode = '22023';
  end if;
  d := p_json::jsonb;
  if (d -> 'chat' ->> 'id')::uuid is distinct from p_chat or jsonb_array_length(d -> 'messages') <> (e ->> 'messages')::int then
    raise exception 'A chat in this backup has the wrong number of messages' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(d -> 'messages') x
             where (x ->> 'group_id')::uuid is distinct from p_chat
                or char_length(x ->> 'body') > 4000
                or (x ->> 'created_at')::timestamptz > (r.manifest ->> 'exported_at')::timestamptz
                or (x ->> 'attachment_path' is not null and public.chat_file_group(x ->> 'attachment_path') is distinct from p_chat)) then
    raise exception 'A message in this backup is not valid' using errcode = '22023';
  end if;
  insert into public.chat_restore_files (restore_id, chat_id, doc) values (r.id, p_chat, d)
  on conflict (restore_id, chat_id) do update set doc = excluded.doc;
end $$;

create or replace function public.chat_restore_rows(p_restore uuid)
returns table (id uuid, group_id uuid, author_id uuid, body text, reply_to_id uuid, mentions uuid[], client_id uuid,
               created_at timestamptz, edited_at timestamptz, attachment_path text, attachment_name text)
language sql stable security definer set search_path = '' as $$
  select x.id, x.group_id, x.author_id, x.body, x.reply_to_id, x.mentions, x.client_id, x.created_at, x.edited_at, x.attachment_path, x.attachment_name
  from public.chat_restore_files f,
       jsonb_to_recordset(f.doc -> 'messages') as x(id uuid, group_id uuid, author_id uuid, body text, reply_to_id uuid, mentions uuid[], client_id uuid,
                                                    created_at timestamptz, edited_at timestamptz, attachment_path text, attachment_name text)
  where f.restore_id = p_restore
$$;

-- Step 3: what would happen. Changes nothing.
create or replace function public.chat_restore_preview(p_restore uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.chat_restores;
begin
  select * into r from public.chat_restores
  where id = p_restore and created_by = auth.uid() and status = 'staged' and organization_id = public.current_org_id();
  if not found or not public.is_org_admin() then
    raise exception 'This restore is no longer open. Start again.' using errcode = '42501';
  end if;
  if (select count(*) from public.chat_restore_files f where f.restore_id = r.id) <> jsonb_array_length(r.manifest -> 'chats') then
    raise exception 'Some chats from this backup haven''t been received yet' using errcode = '22023';
  end if;
  return (
    with m as (
      select x.*,
             exists (select 1 from public.messages e where e.id = x.id) as present,
             exists (select 1 from public.profiles p where p.id = x.author_id) as author_ok,
             x.attachment_path is not null and exists (select 1 from storage.objects o where o.bucket_id = 'chat-files' and o.name = x.attachment_path) as file_there,
             x.attachment_path is not null and r.manifest -> 'attachments' @> jsonb_build_array(jsonb_build_object('storage_path', x.attachment_path)) as file_in_backup
      from public.chat_restore_rows(r.id) x
    ),
    a as (select * from m where not present and author_ok and (btrim(body) <> '' or file_there or file_in_backup))
    select jsonb_build_object(
      'backup_id', r.backup_id, 'exported_at', r.manifest ->> 'exported_at', 'complete', r.manifest -> 'complete',
      'total', (select count(*) from m),
      'to_add', (select count(*) from a),
      'already_here', (select count(*) from m where present),
      'skipped_removed_people', (select count(*) from m where not present and not author_ok),
      'removed_people', (select coalesce(jsonb_agg(distinct f.doc -> 'authors' ->> z.author_id::text), '[]')
                         from m z join public.chat_restore_files f on f.restore_id = r.id and f.chat_id = z.group_id
                         where not z.present and not z.author_ok),
      -- A message deleted on purpose is "missing" too, so the preview says so.
      'deleted_on_purpose', (select count(*) from a where exists (select 1 from public.audit_logs l where l.action = 'messages.delete' and l.entity_id = a.id::text and l.organization_id = r.organization_id)),
      'files_to_upload', (select coalesce(jsonb_agg(distinct a.attachment_path), '[]') from a where file_in_backup and not file_there),
      'messages_without_file', (select count(*) from a where attachment_path is not null and not file_there and not file_in_backup),
      'chats', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', f.chat_id, 'name', f.doc -> 'chat' ->> 'name',
                  'is_new', not exists (select 1 from public.groups g where g.id = f.chat_id),
                  'to_add', (select count(*) from a where a.group_id = f.chat_id)) order by f.doc -> 'chat' ->> 'name'), '[]')
                from public.chat_restore_files f where f.restore_id = r.id)));
end $$;

-- Step 4: adds what's missing, all or nothing. Existing rows are never touched.
create or replace function public.chat_restore_apply(p_restore uuid, p_confirm text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.chat_restores;
  v_chats integer;
  v_messages integer;
begin
  select * into r from public.chat_restores
  where id = p_restore and created_by = auth.uid() and status = 'staged' and organization_id = public.current_org_id() for update;
  if not found or not public.is_org_admin() then
    raise exception 'This restore is no longer open. Start again.' using errcode = '42501';
  end if;
  if p_confirm is distinct from 'RESTORE' then
    raise exception 'Type RESTORE to confirm' using errcode = '22023';
  end if;
  if exists (select 1 from public.chat_restores x where x.backup_id = r.backup_id and x.status = 'applied') then
    raise exception 'This backup has already been restored' using errcode = '22023';
  end if;

  -- Chats that no longer exist come back with the people still active in the workspace.
  insert into public.groups (id, organization_id, name, description, department_id, created_by, archived_at, created_at, restore_id)
  select f.chat_id, r.organization_id, f.doc -> 'chat' ->> 'name', f.doc -> 'chat' ->> 'description',
         (select d.id from public.departments d where d.id = (f.doc -> 'chat' ->> 'department_id')::uuid and d.organization_id = r.organization_id),
         (select p.id from public.profiles p where p.id = (f.doc -> 'chat' ->> 'created_by')::uuid),
         (f.doc -> 'chat' ->> 'archived_at')::timestamptz, (f.doc -> 'chat' ->> 'created_at')::timestamptz, r.id
  from public.chat_restore_files f
  where f.restore_id = r.id and not exists (select 1 from public.groups g where g.id = f.chat_id);
  get diagnostics v_chats = row_count;
  insert into public.group_members (group_id, user_id, organization_id)
  select g.id, u.user_id::uuid, r.organization_id
  from public.groups g
  join public.chat_restore_files f on f.restore_id = r.id and f.chat_id = g.id
  cross join lateral jsonb_array_elements_text(f.doc -> 'members') u(user_id)
  where g.restore_id = r.id
    and exists (select 1 from public.organization_members m where m.user_id = u.user_id::uuid and m.organization_id = r.organization_id and m.status = 'active')
  on conflict do nothing;

  -- Messages keep their original id, author and time, so they return to their
  -- place in the timeline. Replies are linked in a second pass.
  with x as (select * from public.chat_restore_rows(r.id)),
  ins as (
    insert into public.messages (id, group_id, author_id, body, mentions, client_id, created_at, edited_at, attachment_path, attachment_name, restore_id)
    select x.id, x.group_id, x.author_id, x.body, coalesce(x.mentions, '{}'), x.client_id, x.created_at, x.edited_at,
           case when f.name is not null then x.attachment_path end, case when f.name is not null then x.attachment_name end, r.id
    from x
    left join storage.objects f on f.bucket_id = 'chat-files' and f.name = x.attachment_path
    where exists (select 1 from public.profiles p where p.id = x.author_id)
      and not exists (select 1 from public.messages e where e.id = x.id)
      and (btrim(x.body) <> '' or f.name is not null)
    order by x.created_at, x.id
    on conflict do nothing
    returning 1
  )
  select count(*) into v_messages from ins;
  update public.messages t set reply_to_id = x.reply_to_id
  from public.chat_restore_rows(r.id) x
  where t.id = x.id and t.restore_id = r.id and x.reply_to_id is not null
    and exists (select 1 from public.messages p where p.id = x.reply_to_id and p.group_id = t.group_id);

  update public.chat_restores
     set status = 'applied', applied_at = now(), open_until = null,
         result = jsonb_build_object('messages', v_messages, 'chats', v_chats)
   where id = r.id;
  delete from public.chat_restore_files where restore_id = r.id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (r.organization_id, auth.uid(), 'chats.restore', 'chats', r.id::text,
          jsonb_build_object('backup_id', r.backup_id, 'messages', v_messages, 'chats', v_chats));
  return jsonb_build_object('restore_id', r.id, 'messages', v_messages, 'chats', v_chats);
end $$;

create or replace function public.chat_restore_cancel(p_restore uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.chat_restores set status = 'cancelled', open_until = now() + interval '10 minutes'
  where id = p_restore and created_by = auth.uid() and status = 'staged';
  delete from public.chat_restore_files where restore_id = p_restore
    and exists (select 1 from public.chat_restores r where r.id = p_restore and r.created_by = auth.uid());
end $$;

-- Takes one restore back out. Returns its files so the app can remove them.
create or replace function public.chat_restore_undo(p_restore uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.chat_restores;
  v_files jsonb;
  v_messages integer;
begin
  select * into r from public.chat_restores where id = p_restore and organization_id = public.current_org_id() and status = 'applied' for update;
  if not found or not public.is_org_admin() then
    raise exception 'This restore can''t be undone' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(m.attachment_path) filter (where m.attachment_path is not null), '[]') into v_files
  from public.messages m where m.restore_id = r.id;
  delete from public.messages where restore_id = r.id;
  get diagnostics v_messages = row_count;
  delete from public.groups g where g.restore_id = r.id and not exists (select 1 from public.messages m where m.group_id = g.id);
  update public.chat_restores set status = 'undone', open_until = now() + interval '1 hour', created_by = auth.uid() where id = r.id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (r.organization_id, auth.uid(), 'chats.restore_undo', 'chats', r.id::text, jsonb_build_object('messages', v_messages));
  return jsonb_build_object('messages', v_messages, 'files', v_files);
end $$;

-- The latest restore that can still be undone, so Undo survives a page refresh.
create or replace function public.chat_restore_last() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_org_admin() then (
    select jsonb_build_object('id', r.id, 'applied_at', r.applied_at, 'result', r.result)
    from public.chat_restores r
    where r.organization_id = public.current_org_id() and r.status = 'applied'
    order by r.applied_at desc limit 1) end
$$;

revoke execute on function public.chat_restore_rows(uuid) from public, anon, authenticated;
revoke execute on function public.chat_backup_begin(), public.chat_backup_chat(uuid, uuid), public.chat_backup_finish(uuid, jsonb),
  public.chat_restore_begin(text, text), public.chat_restore_stage(uuid, uuid, text), public.chat_restore_preview(uuid),
  public.chat_restore_apply(uuid, text), public.chat_restore_cancel(uuid), public.chat_restore_undo(uuid), public.chat_restore_last()
  from public, anon;
grant execute on function public.chat_backup_begin(), public.chat_backup_chat(uuid, uuid), public.chat_backup_finish(uuid, jsonb),
  public.chat_restore_begin(text, text), public.chat_restore_stage(uuid, uuid, text), public.chat_restore_preview(uuid),
  public.chat_restore_apply(uuid, text), public.chat_restore_cancel(uuid), public.chat_restore_undo(uuid), public.chat_restore_last()
  to authenticated;

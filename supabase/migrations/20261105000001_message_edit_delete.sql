-- Chat: authors edit their own messages for 15 minutes (server clock, overwrites
-- the text, shows "Edited"); only the workspace owner / administrators delete,
-- permanently, and only in chats they belong to. Both go through functions:
-- messages still has no UPDATE/DELETE policy, so no client can write directly.
-- Idempotent: safe to re-run.

alter table public.messages add column if not exists edited_at timestamptz;
create index if not exists messages_attachment_path on public.messages (attachment_path) where attachment_path is not null;

create or replace function public.edit_message(p_message_id uuid, p_body text, p_mentions uuid[] default '{}')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.messages;
  v_body text := btrim(coalesce(p_body, ''));
  v_mentions uuid[];
  u uuid;
begin
  select * into m from public.messages where id = p_message_id for update;
  -- Same answer for "doesn't exist" and "can't see it": no probing other chats.
  if not found or m.organization_id is distinct from public.current_org_id() or not public.is_group_member(m.group_id) then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  if m.author_id is distinct from auth.uid() then
    raise exception 'You can only edit your own messages' using errcode = '42501';
  end if;
  if now() - m.created_at > interval '15 minutes' then
    raise exception 'Messages can only be edited for 15 minutes after sending' using errcode = '22023';
  end if;
  if not public.has_perm('chat.send', m.group_id)
     or exists (select 1 from public.groups g where g.id = m.group_id and g.archived_at is not null) then
    raise exception 'You can''t send messages in this chat' using errcode = '42501';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'Messages can be up to 4000 characters' using errcode = '22023';
  end if;
  if v_body = '' and m.attachment_path is null then
    raise exception 'A message can''t be empty' using errcode = '22023';
  end if;
  v_mentions := public.filter_group_mentions(m.group_id, m.author_id, coalesce(p_mentions, '{}'));
  if v_body = m.body and v_mentions <@ m.mentions and m.mentions <@ v_mentions then
    return; -- nothing changed: no "Edited" label
  end if;
  update public.messages set body = v_body, mentions = v_mentions, edited_at = now() where id = m.id;
  -- Only people newly @mentioned hear about an edit.
  foreach u in array v_mentions loop
    if not (u = any (m.mentions)) then
      perform public.notify(u, 'mention', null, m.group_id, m.id, 'mention:' || m.id || ':' || u);
    end if;
  end loop;
end $$;

-- Returns the attachment path so the app can remove the file (Storage files can
-- only be deleted through the Storage API). Replies keep working without their
-- quote and tasks lose the link (both ON DELETE SET NULL); notifications about
-- this message go with it (ON DELETE CASCADE). The audit row never holds content.
create or replace function public.admin_delete_message(p_message_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  m public.messages;
begin
  if not public.is_org_admin() then
    raise exception 'Only the workspace owner or an administrator can delete messages' using errcode = '42501';
  end if;
  select * into m from public.messages where id = p_message_id for update;
  if not found or m.organization_id is distinct from public.current_org_id() then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  if not public.is_group_member(m.group_id) then
    raise exception 'Join this chat before deleting its messages' using errcode = '42501';
  end if;
  delete from public.messages where id = m.id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (m.organization_id, auth.uid(), 'messages.delete', 'messages', m.id::text,
          jsonb_build_object('group_id', m.group_id, 'author_id', m.author_id, 'sent_at', m.created_at,
                             'had_attachment', m.attachment_path is not null));
  return m.attachment_path;
end $$;

revoke execute on function public.edit_message(uuid, text, uuid[]), public.admin_delete_message(uuid) from public, anon;
grant execute on function public.edit_message(uuid, text, uuid[]), public.admin_delete_message(uuid) to authenticated;

-- ── Files ──
-- Security definer so the answer doesn't depend on which messages the caller can read.
create or replace function public.chat_file_referenced(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.messages m where m.attachment_path = object_name)
$$;
revoke execute on function public.chat_file_referenced(text) from public, anon;
grant execute on function public.chat_file_referenced(text) to authenticated;

-- A chat's file is readable only while a message uses it (or by its uploader
-- before sending), so a deleted message's file is out of reach at once, even if
-- removing it from Storage fails. Administrators in the chat can still see it, to remove it.
drop policy if exists chat_files_select on storage.objects;
create policy chat_files_select on storage.objects for select to authenticated
  using (bucket_id = 'chat-files'
         and public.group_org(public.chat_file_group(name)) = (select public.current_org_id())
         and public.is_group_member(public.chat_file_group(name))
         and public.has_perm('chat.read', public.chat_file_group(name))
         and (owner_id = (select auth.uid())::text or public.chat_file_referenced(name) or (select public.is_org_admin())));

-- Remove a file once no message uses it: the uploader, or an administrator in that chat.
drop policy if exists chat_files_delete on storage.objects;
create policy chat_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files'
         and not public.chat_file_referenced(name)
         and (owner_id = (select auth.uid())::text
              or ((select public.is_org_admin()) and public.is_group_member(public.chat_file_group(name)))));

-- ── Administrators joining a chat themselves are no longer audited ──
create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  if tg_table_name = 'group_members' and tg_op = 'INSERT' and r ->> 'user_id' = auth.uid()::text and public.is_org_admin() then
    return null;
  end if;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    (r ->> 'organization_id')::uuid,
    auth.uid(),
    tg_table_name || '.' || lower(tg_op),
    tg_table_name,
    coalesce(r ->> 'id', r ->> 'user_id'),
    case when tg_op = 'UPDATE' then jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)) else r end
  );
  return null;
end $$;
revoke execute on function public.audit_trigger() from public, anon, authenticated;

-- Daymark authorization layer: helper functions, RLS, guard triggers,
-- notification + audit triggers, workflow RPCs, owner bootstrap.
--
-- Conventions
-- * Helpers that read authorization tables are SECURITY DEFINER with an empty
--   search_path so RLS policies can call them without recursion.
-- * Guard triggers are SECURITY INVOKER so `current_user` tells us whether the
--   write came from a client ('authenticated') or from a trusted definer RPC
--   (owner role). Clients get field-level rules; RPCs enforce their own checks.

-- ───────────────────────── helpers ─────────────────────────

create or replace function public.is_client() returns boolean
language sql stable set search_path = '' as $$
  select current_user in ('authenticated', 'anon')
$$;

create or replace function public.current_org_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.organization_id from public.organization_members m
  where m.user_id = auth.uid() and m.status = 'active'
$$;

-- Default org for inserts; guard triggers still overwrite it from trusted context.
do $$
declare
  t text;
begin
  foreach t in array array['invitations', 'departments', 'department_members', 'groups', 'group_members', 'permission_grants',
                           'messages', 'tasks', 'task_checklist_items', 'task_comments'] loop
    execute format('alter table public.%I alter column organization_id set default public.current_org_id()', t);
  end loop;
end $$;

create or replace function public.current_member_role() returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.organization_members m
  where m.user_id = auth.uid() and m.status = 'active'
$$;

create or replace function public.is_platform_owner(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_owners p where p.user_id = uid)
$$;

-- Role defaults. Only super_admin carries privileges by role; manager/member
-- are labels with the baseline set. Everything else is an explicit grant.
-- Keep in sync with src/lib/permissions.ts (unit-tested).
create or replace function public.role_permissions(r text) returns text[]
language sql immutable set search_path = '' as $$
  select case when r = 'super_admin' then array[
    'home.read',
    'chat.read', 'chat.send', 'chat.manage_groups', 'chat.manage_members',
    'tasks.read', 'tasks.create', 'tasks.update_own', 'tasks.update_assigned', 'tasks.assign', 'tasks.delete', 'tasks.review',
    'calendar.read',
    'approvals.read', 'approvals.decide',
    'notifications.read', 'notifications.manage_preferences',
    'profile.read_own', 'profile.update_own',
    'admin.members.read', 'admin.members.invite', 'admin.members.update', 'admin.members.deactivate',
    'admin.departments.manage', 'admin.groups.manage', 'admin.permissions.manage', 'admin.audit.read'
  ] else array[
    'home.read', 'notifications.read', 'notifications.manage_preferences', 'profile.read_own', 'profile.update_own'
  ] end
$$;

-- Internal: does `uid` hold `perm` org-wide, or scoped to `scope_group`?
create or replace function public.user_has_perm(uid uuid, perm text, scope_group uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    where m.user_id = uid and m.status = 'active'
      and (
        perm = any (public.role_permissions(m.role))
        or exists (
          select 1 from public.permission_grants g
          where g.organization_id = m.organization_id and g.user_id = uid and g.permission = perm
            and (g.group_id is null or g.group_id = scope_group)
        )
      )
  )
$$;

create or replace function public.has_perm(perm text, scope_group uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.user_has_perm(auth.uid(), perm, scope_group)
$$;

create or replace function public.user_in_group(uid uuid, gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.group_members gm
    join public.groups g on g.id = gm.group_id
    join public.organization_members m
      on m.user_id = gm.user_id and m.organization_id = g.organization_id and m.status = 'active'
    where gm.group_id = gid and gm.user_id = uid
  )
$$;

create or replace function public.is_group_member(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.user_in_group(auth.uid(), gid)
$$;

create or replace function public.is_org_member(uid uuid, org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    where m.user_id = uid and m.organization_id = org and m.status <> 'deactivated'
  )
$$;

-- Task visibility rule (single source of truth):
-- * group task  → must be an active group member AND hold tasks.read for that group
-- * personal    → must hold tasks.read AND be creator, assignee or reviewer
create or replace function public.task_visible_to(uid uuid, t_org uuid, t_group uuid, t_created_by uuid, t_assignee uuid, t_reviewer uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    exists (select 1 from public.organization_members m where m.user_id = uid and m.organization_id = t_org and m.status = 'active')
    and case
      when t_group is not null then public.user_in_group(uid, t_group) and public.user_has_perm(uid, 'tasks.read', t_group)
      else public.user_has_perm(uid, 'tasks.read', null)
        and (uid = t_created_by or uid is not distinct from t_assignee or uid is not distinct from t_reviewer)
    end,
    false)
$$;

create or replace function public.task_visible(t_org uuid, t_group uuid, t_created_by uuid, t_assignee uuid, t_reviewer uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_visible_to(auth.uid(), t_org, t_group, t_created_by, t_assignee, t_reviewer)
$$;

create or replace function public.can_read_task(tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select public.task_visible_to(auth.uid(), t.organization_id, t.group_id, t.created_by, t.assignee_id, t.reviewer_id)
    from public.tasks t where t.id = tid), false)
$$;

create or replace function public.can_edit_task(tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select public.task_visible_to(auth.uid(), t.organization_id, t.group_id, t.created_by, t.assignee_id, t.reviewer_id)
      and (t.created_by = auth.uid() or t.assignee_id = auth.uid() or public.user_has_perm(auth.uid(), 'tasks.assign', t.group_id))
    from public.tasks t where t.id = tid), false)
$$;

create or replace function public.task_org(tid uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select organization_id from public.tasks where id = tid $$;

create or replace function public.group_org(gid uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select organization_id from public.groups where id = gid $$;

create or replace function public.department_org(did uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select organization_id from public.departments where id = did $$;

create or replace function public.message_group(mid uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select group_id from public.messages where id = mid $$;

-- Raises if an assignee/reviewer could not see the task they'd be attached to.
create or replace function public.validate_task_people(t_org uuid, t_group uuid, t_created_by uuid, t_assignee uuid, t_reviewer uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if t_assignee is not null and not public.task_visible_to(t_assignee, t_org, t_group, t_created_by, t_assignee, t_reviewer) then
    raise exception 'The assignee does not have access to this task' using errcode = '22023';
  end if;
  if t_reviewer is not null and not public.task_visible_to(t_reviewer, t_org, t_group, t_created_by, t_assignee, t_reviewer) then
    raise exception 'The reviewer does not have access to this task' using errcode = '22023';
  end if;
end $$;

-- Keeps only mentioned users who belong to the group. Answers nothing to
-- callers outside the group, so it can't be used to probe membership.
create or replace function public.filter_group_mentions(gid uuid, author uuid, uids uuid[]) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when not public.user_in_group(auth.uid(), gid) and auth.uid() is not null then '{}'::uuid[]
  else coalesce(array(
    select distinct u from unnest(uids) u
    where u <> author and public.user_in_group(u, gid)
  ), '{}') end
$$;

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- ───────────────────────── notifications ─────────────────────────

-- Internal. Respects recipient preferences, skips self-notifications (except
-- deadline reminders) and recipients who cannot see the referenced task.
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
    select 1 from public.tasks t where t.id = p_task
      and public.task_visible_to(p_recipient, t.organization_id, t.group_id, t.created_by, t.assignee_id, t.reviewer_id)
  ) then
    return;
  end if;
  insert into public.notifications (organization_id, recipient_id, actor_id, type, task_id, group_id, message_id, dedupe_key)
  values (v_org, p_recipient, auth.uid(), p_type, p_task, p_group, p_message, coalesce(p_dedupe, gen_random_uuid()::text))
  on conflict (recipient_id, dedupe_key) do nothing;
end $$;

-- ───────────────────────── triggers: identity ─────────────────────────

-- New auth user → profile; pending invitation → active membership with the
-- invited role; otherwise (single org exists) → 'pending' membership that an
-- admin must activate. user_metadata is only used for a display name.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invitations;
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1)), 80))
  on conflict (id) do nothing;

  select * into inv from public.invitations
  where email = lower(new.email) and status = 'pending'
  order by created_at desc limit 1;

  if found then
    insert into public.organization_members (organization_id, user_id, role, status, job_title, invited_by, activated_at)
    values (inv.organization_id, new.id, inv.role, 'active', inv.job_title, inv.invited_by, now())
    on conflict do nothing;
    insert into public.permission_grants (organization_id, user_id, permission, granted_by)
    select inv.organization_id, new.id, p, inv.invited_by from unnest(inv.initial_permissions) p
    on conflict do nothing;
    insert into public.group_members (group_id, user_id, organization_id, added_by)
    select g.id, new.id, inv.organization_id, inv.invited_by
    from public.groups g where g.id = any (inv.initial_group_ids) and g.organization_id = inv.organization_id and g.archived_at is null
    on conflict do nothing;
  elsif (select count(*) from public.organizations) = 1 then
    insert into public.organization_members (organization_id, user_id, status)
    select o.id, new.id, 'pending' from public.organizations o
    on conflict do nothing;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Backfill profiles for users created before this migration.
insert into public.profiles (id, display_name)
select u.id, left(split_part(u.email, '@', 1), 80) from auth.users u
on conflict (id) do nothing;

create or replace function public.org_members_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  new.updated_at := now();
  if new.status = 'active' and old.status <> 'active' then
    new.activated_at := coalesce(old.activated_at, now());
  end if;
  if not public.is_client() then
    return new;
  end if;
  if new.user_id <> old.user_id or new.organization_id <> old.organization_id or new.invited_by is distinct from old.invited_by then
    raise exception 'Membership identity fields cannot be changed' using errcode = '42501';
  end if;
  if new.user_id = uid and (new.role <> old.role or new.status <> old.status) then
    raise exception 'You cannot change your own role or status' using errcode = '42501';
  end if;
  if public.is_platform_owner(old.user_id) and not public.is_platform_owner(uid) then
    raise exception 'The Platform Owner is protected' using errcode = '42501';
  end if;
  if (new.role <> old.role or new.job_title is distinct from old.job_title) and not public.has_perm('admin.members.update') then
    raise exception 'You are not allowed to edit members' using errcode = '42501';
  end if;
  if new.role <> old.role and 'super_admin' in (new.role, old.role)
     and public.current_member_role() is distinct from 'super_admin' then
    raise exception 'Only super admins can grant or remove the super admin role' using errcode = '42501';
  end if;
  if new.status <> old.status and not public.has_perm('admin.members.deactivate') then
    raise exception 'You are not allowed to change member status' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists org_members_guard on public.organization_members;
create trigger org_members_guard before update on public.organization_members
for each row execute function public.org_members_guard();

create or replace function public.invitations_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.is_client() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.invited_by := auth.uid();
    new.organization_id := public.current_org_id();
    new.status := 'pending';
    new.accepted_at := null;
    new.email := lower(btrim(new.email));
    if new.role = 'super_admin' and public.current_member_role() is distinct from 'super_admin' then
      raise exception 'Only super admins can invite super admins' using errcode = '42501';
    end if;
    if exists (select 1 from unnest(new.initial_permissions) p
               where not (p = any (public.role_permissions('super_admin'))) or not public.has_perm(p)) then
      raise exception 'You can only grant access you hold yourself' using errcode = '42501';
    end if;
    if exists (select 1 from unnest(new.initial_group_ids) g
               where public.group_org(g) is distinct from new.organization_id
                  or not (public.has_perm('admin.groups.manage')
                          or (public.is_group_member(g) and public.has_perm('chat.manage_members', g)))) then
      raise exception 'You cannot add people to one of those groups' using errcode = '42501';
    end if;
  else
    if (new.email, new.role, new.job_title, new.invited_by, new.organization_id, new.initial_permissions, new.initial_group_ids) is distinct from
       (old.email, old.role, old.job_title, old.invited_by, old.organization_id, old.initial_permissions, old.initial_group_ids)
       or not (old.status = 'pending' and new.status = 'cancelled') then
      raise exception 'Only pending invitations can be cancelled' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists invitations_guard on public.invitations;
create trigger invitations_guard before insert or update on public.invitations
for each row execute function public.invitations_guard();

-- Cancelling an invitation deactivates the not-yet-accepted account it created.
create or replace function public.invitations_after_cancel() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.organization_members m set status = 'deactivated'
  from auth.users u
  where u.id = m.user_id and lower(u.email) = new.email and m.organization_id = new.organization_id
    and u.last_sign_in_at is null and not public.is_platform_owner(m.user_id);
  return null;
end $$;

drop trigger if exists invitations_after_cancel on public.invitations;
create trigger invitations_after_cancel after update on public.invitations
for each row when (old.status = 'pending' and new.status = 'cancelled')
execute function public.invitations_after_cancel();

-- ───────────────────────── triggers: org structure ─────────────────────────

create or replace function public.departments_before_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_client() then new.organization_id := public.current_org_id(); end if;
  return new;
end $$;

drop trigger if exists departments_before_insert on public.departments;
create trigger departments_before_insert before insert on public.departments
for each row execute function public.departments_before_insert();

create or replace function public.department_members_before_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.organization_id := public.department_org(new.department_id);
  if not public.is_org_member(new.user_id, new.organization_id) then
    raise exception 'That person is not a member of this organization' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists department_members_before_insert on public.department_members;
create trigger department_members_before_insert before insert on public.department_members
for each row execute function public.department_members_before_insert();

create or replace function public.groups_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' and public.is_client() then
    new.organization_id := public.current_org_id();
    new.created_by := auth.uid();
  end if;
  if tg_op = 'UPDATE' and (new.organization_id <> old.organization_id or new.created_by is distinct from old.created_by) then
    raise exception 'Group ownership fields cannot be changed' using errcode = '42501';
  end if;
  if new.department_id is not null and public.department_org(new.department_id) is distinct from new.organization_id then
    raise exception 'Department belongs to another organization' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists groups_before_write on public.groups;
create trigger groups_before_write before insert or update on public.groups
for each row execute function public.groups_before_write();

-- The creator becomes the first member so a new group is never orphaned.
create or replace function public.groups_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.created_by is not null then
    insert into public.group_members (group_id, user_id, organization_id, added_by)
    values (new.id, new.created_by, new.organization_id, new.created_by)
    on conflict do nothing;
  end if;
  return null;
end $$;

drop trigger if exists groups_after_insert on public.groups;
create trigger groups_after_insert after insert on public.groups
for each row execute function public.groups_after_insert();

create or replace function public.group_members_before_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.organization_id := public.group_org(new.group_id);
  if public.is_client() then new.added_by := auth.uid(); end if;
  if not public.is_org_member(new.user_id, new.organization_id) then
    raise exception 'That person is not a member of this organization' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists group_members_before_insert on public.group_members;
create trigger group_members_before_insert before insert on public.group_members
for each row execute function public.group_members_before_insert();

create or replace function public.permission_grants_before_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_client() then
    new.organization_id := public.current_org_id();
    new.granted_by := auth.uid();
  end if;
  if new.group_id is not null and public.group_org(new.group_id) is distinct from new.organization_id then
    raise exception 'Group belongs to another organization' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists permission_grants_before_insert on public.permission_grants;
create trigger permission_grants_before_insert before insert on public.permission_grants
for each row execute function public.permission_grants_before_insert();

-- ───────────────────────── triggers: chat ─────────────────────────

create or replace function public.messages_before_insert() returns trigger
language plpgsql set search_path = '' as $$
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
  -- Keep only mentions of other people who can actually see this group.
  new.mentions := public.filter_group_mentions(new.group_id, new.author_id, new.mentions);
  return new;
end $$;

drop trigger if exists messages_before_insert on public.messages;
create trigger messages_before_insert before insert on public.messages
for each row execute function public.messages_before_insert();

create or replace function public.messages_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_reply_author uuid;
  u uuid;
begin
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

drop trigger if exists messages_after_insert on public.messages;
create trigger messages_after_insert after insert on public.messages
for each row execute function public.messages_after_insert();

-- ───────────────────────── triggers: tasks ─────────────────────────

create or replace function public.tasks_before_write() returns trigger
language plpgsql set search_path = '' as $$
declare
  uid uuid := auth.uid();
  is_manager boolean;
begin
  new.updated_at := now();
  new.title := btrim(new.title);

  if public.is_client() then
    if tg_op = 'INSERT' then
      new.created_by := uid;
      new.organization_id := public.current_org_id();
      new.reviewer_id := null;
      if new.status not in ('todo', 'in_progress', 'blocked') then
        raise exception 'New tasks start as To do, In progress or Blocked' using errcode = '22023';
      end if;
      if new.assignee_id is not null and new.assignee_id <> uid and not public.has_perm('tasks.assign', new.group_id) then
        raise exception 'You are not allowed to assign tasks to other people' using errcode = '42501';
      end if;
      if new.source_message_id is not null and public.message_group(new.source_message_id) is distinct from new.group_id then
        raise exception 'A converted task must stay in the message''s group' using errcode = '22023';
      end if;
    else
      if new.organization_id <> old.organization_id or new.created_by <> old.created_by
         or new.source_message_id is distinct from old.source_message_id
         or new.reviewer_id is distinct from old.reviewer_id then
        raise exception 'These task fields cannot be changed directly' using errcode = '42501';
      end if;
      if new.status <> old.status and (old.status = 'in_review' or new.status = 'in_review') then
        raise exception 'Use "Submit for review" or a review decision to change this status' using errcode = '42501';
      end if;
      if new.status = 'completed' and old.status <> 'completed' and new.reviewer_id is not null then
        raise exception 'This task needs reviewer approval before it can be completed' using errcode = '42501';
      end if;
      is_manager := (old.created_by = uid and public.has_perm('tasks.update_own', old.group_id))
                    or public.has_perm('tasks.assign', old.group_id);
      if not is_manager then
        if (new.title, new.description, new.priority, new.due_at, new.group_id, new.assignee_id)
           is distinct from (old.title, old.description, old.priority, old.due_at, old.group_id, old.assignee_id) then
          raise exception 'You can only change the status of this task' using errcode = '42501';
        end if;
        if not (old.assignee_id = uid and public.has_perm('tasks.update_assigned', old.group_id)) then
          raise exception 'You are not allowed to update this task' using errcode = '42501';
        end if;
      elsif new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null
            and new.assignee_id <> uid and not public.has_perm('tasks.assign', new.group_id) then
        raise exception 'You are not allowed to assign tasks to other people' using errcode = '42501';
      end if;
      if new.group_id is distinct from old.group_id and new.source_message_id is not null then
        raise exception 'A converted task must stay in the message''s group' using errcode = '22023';
      end if;
    end if;
  end if;

  if new.status = 'completed' and (tg_op = 'INSERT' or old.status <> 'completed') then
    new.completed_at := now();
  elsif new.status <> 'completed' then
    new.completed_at := null;
  end if;

  perform public.validate_task_people(new.organization_id, new.group_id, new.created_by, new.assignee_id, new.reviewer_id);
  return new;
end $$;

drop trigger if exists tasks_before_write on public.tasks;
create trigger tasks_before_write before insert or update on public.tasks
for each row execute function public.tasks_before_write();

create or replace function public.tasks_after_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.assignee_id is not null then
      perform public.notify(new.assignee_id, 'assignment', new.id, new.group_id, null);
    end if;
  else
    if new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null then
      perform public.notify(new.assignee_id, 'assignment', new.id, new.group_id, null);
    end if;
    -- Review transitions send their own approval_* notifications.
    if new.status <> old.status and old.status <> 'in_review' and new.status <> 'in_review' then
      perform public.notify(new.assignee_id, 'task_update', new.id, new.group_id, null);
      if new.created_by is distinct from new.assignee_id then
        perform public.notify(new.created_by, 'task_update', new.id, new.group_id, null);
      end if;
    end if;
  end if;
  return null;
end $$;

drop trigger if exists tasks_after_write on public.tasks;
create trigger tasks_after_write after insert or update on public.tasks
for each row execute function public.tasks_after_write();

create or replace function public.task_children_before_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.organization_id := public.task_org(new.task_id);
  if public.is_client() then
    if tg_table_name = 'task_comments' then
      new.author_id := auth.uid();
      new.created_at := now();
    else
      new.created_by := auth.uid();
    end if;
  end if;
  return new;
end $$;

drop trigger if exists task_checklist_before_insert on public.task_checklist_items;
create trigger task_checklist_before_insert before insert on public.task_checklist_items
for each row execute function public.task_children_before_insert();

drop trigger if exists task_comments_before_insert on public.task_comments;
create trigger task_comments_before_insert before insert on public.task_comments
for each row execute function public.task_children_before_insert();

create or replace function public.checklist_before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.task_id <> old.task_id or new.organization_id <> old.organization_id or new.created_by <> old.created_by then
    raise exception 'Checklist item ownership cannot be changed' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists checklist_before_update on public.task_checklist_items;
create trigger checklist_before_update before update on public.task_checklist_items
for each row execute function public.checklist_before_update();

create or replace function public.notifications_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_client() and (to_jsonb(new) - 'read_at') is distinct from (to_jsonb(old) - 'read_at') then
    raise exception 'Only the read state of a notification can change' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists notifications_guard on public.notifications;
create trigger notifications_guard before update on public.notifications
for each row execute function public.notifications_guard();

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists departments_updated_at on public.departments;
create trigger departments_updated_at before update on public.departments
for each row execute function public.set_updated_at();

-- ───────────────────────── audit ─────────────────────────

create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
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

do $$
declare
  t text;
begin
  foreach t in array array['permission_grants', 'group_members', 'department_members', 'invitations', 'task_reviews', 'groups', 'departments', 'platform_owners'] loop
    execute format('drop trigger if exists audit on public.%I', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- Members: audit inserts and authorization-relevant updates only (not updated_at noise).
drop trigger if exists audit on public.organization_members;
drop trigger if exists audit_insert on public.organization_members;
drop trigger if exists audit_update on public.organization_members;
create trigger audit_insert after insert or delete on public.organization_members
for each row execute function public.audit_trigger();
create trigger audit_update after update on public.organization_members
for each row when (old.role is distinct from new.role or old.status is distinct from new.status or old.job_title is distinct from new.job_title)
execute function public.audit_trigger();

-- ───────────────────────── RPCs ─────────────────────────

create or replace function public.submit_task_for_review(p_task_id uuid, p_reviewer_id uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.tasks;
  uid uuid := auth.uid();
begin
  select * into t from public.tasks where id = p_task_id for update;
  if not found or not public.task_visible_to(uid, t.organization_id, t.group_id, t.created_by, t.assignee_id, t.reviewer_id) then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  if uid is distinct from coalesce(t.assignee_id, t.created_by) then
    raise exception 'Only the assignee can submit this task for review' using errcode = '42501';
  end if;
  if t.status in ('in_review', 'completed') then
    raise exception 'This task is already in review or completed' using errcode = '22023';
  end if;
  if p_reviewer_id is null or p_reviewer_id = uid then
    raise exception 'Choose someone else as the reviewer' using errcode = '22023';
  end if;
  if not public.user_has_perm(p_reviewer_id, 'approvals.decide', t.group_id)
     or not public.task_visible_to(p_reviewer_id, t.organization_id, t.group_id, t.created_by, t.assignee_id, p_reviewer_id) then
    raise exception 'That person cannot review this task' using errcode = '42501';
  end if;
  update public.tasks set status = 'in_review', reviewer_id = p_reviewer_id where id = t.id;
  insert into public.task_reviews (task_id, organization_id, actor_id, action, comment)
  values (t.id, t.organization_id, uid, 'submitted', nullif(btrim(p_note), ''));
  perform public.notify(p_reviewer_id, 'approval_requested', t.id, t.group_id, null);
end $$;

create or replace function public.decide_task_review(p_task_id uuid, p_decision text, p_comment text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.tasks;
  uid uuid := auth.uid();
begin
  if p_decision not in ('approved', 'changes_requested') then
    raise exception 'Unknown decision' using errcode = '22023';
  end if;
  -- Row lock + status check makes concurrent/double decisions impossible.
  select * into t from public.tasks where id = p_task_id for update;
  if not found or not public.task_visible_to(uid, t.organization_id, t.group_id, t.created_by, t.assignee_id, t.reviewer_id) then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  if t.status <> 'in_review' then
    raise exception 'This task is no longer awaiting review' using errcode = '22023';
  end if;
  if t.reviewer_id is distinct from uid or not public.user_has_perm(uid, 'approvals.decide', t.group_id) then
    raise exception 'You are not the reviewer for this task' using errcode = '42501';
  end if;
  if p_decision = 'changes_requested' and coalesce(btrim(p_comment), '') = '' then
    raise exception 'Explain what needs to change' using errcode = '22023';
  end if;
  update public.tasks
  set status = case when p_decision = 'approved' then 'completed' else 'in_progress' end
  where id = t.id;
  insert into public.task_reviews (task_id, organization_id, actor_id, action, comment)
  values (t.id, t.organization_id, uid, p_decision, nullif(btrim(p_comment), ''));
  perform public.notify(t.assignee_id, 'approval_result', t.id, t.group_id, null);
  if t.created_by is distinct from t.assignee_id then
    perform public.notify(t.created_by, 'approval_result', t.id, t.group_id, null);
  end if;
end $$;

-- Deadline reminders without a scheduler: the client calls this on load.
-- Deduplicated per task + due date, so repeated calls never spam.
create or replace function public.refresh_deadline_notifications() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notify(
    t.assignee_id,
    case when t.due_at < now() then 'overdue' else 'due_soon' end,
    t.id, t.group_id, null,
    (case when t.due_at < now() then 'overdue:' else 'due_soon:' end) || t.id || ':' || extract(epoch from t.due_at)::bigint
  )
  from public.tasks t
  where t.assignee_id = auth.uid() and t.status <> 'completed'
    and t.due_at is not null and t.due_at < now() + interval '24 hours';
end $$;

create or replace function public.accept_invitation() returns void
language sql security definer set search_path = '' as $$
  update public.invitations i set status = 'accepted', accepted_at = now()
  from auth.users u
  where u.id = auth.uid() and i.email = lower(u.email) and i.status = 'pending'
$$;

-- Admin member directory including emails (auth.users is not client-readable).
-- (Return type is extended in a later migration; drop first so re-runs succeed.)
drop function if exists public.admin_list_members();
create or replace function public.admin_list_members()
returns table (user_id uuid, display_name text, email text, role text, status text, job_title text,
               is_platform_owner boolean, departments text[], created_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_perm('admin.members.read') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
  select m.user_id, p.display_name, u.email::text, m.role, m.status, m.job_title,
         public.is_platform_owner(m.user_id),
         coalesce(array(select d.name from public.department_members dm join public.departments d on d.id = dm.department_id
                        where dm.user_id = m.user_id order by d.name), '{}'),
         m.created_at, u.last_sign_in_at
  from public.organization_members m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.organization_id = public.current_org_id()
  order by p.display_name;
end $$;

-- Chat list in one query (no N+1). SECURITY INVOKER: RLS on messages applies.
create or replace function public.list_my_groups()
returns table (id uuid, name text, description text, department_name text, last_message_at timestamptz,
               last_message_body text, last_message_author text, unread_count integer, has_mention boolean)
language sql stable set search_path = '' as $$
  select g.id, g.name, g.description, d.name, lm.created_at, lm.body, p.display_name,
    (select count(*)::integer from public.messages m
      where m.group_id = g.id and m.author_id <> auth.uid() and m.created_at > coalesce(r.last_read_at, '-infinity')),
    exists (select 1 from public.messages m
      where m.group_id = g.id and auth.uid() = any (m.mentions) and m.created_at > coalesce(r.last_read_at, '-infinity'))
  from public.groups g
  join public.group_members gm on gm.group_id = g.id and gm.user_id = auth.uid()
  left join public.departments d on d.id = g.department_id
  left join public.group_reads r on r.group_id = g.id and r.user_id = auth.uid()
  left join lateral (
    select m.created_at, m.body, m.author_id from public.messages m
    where m.group_id = g.id order by m.created_at desc limit 1
  ) lm on true
  left join public.profiles p on p.id = lm.author_id
  where g.archived_at is null
  order by coalesce(lm.created_at, g.created_at) desc
$$;

-- One-time, trusted bootstrap. Not executable by any API role: run it from the
-- Supabase SQL editor (postgres) after inviting/creating the owner's auth user.
create or replace function public.bootstrap_platform_owner(p_email text, p_org_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_org uuid;
begin
  if exists (select 1 from public.platform_owners) then
    raise exception 'A Platform Owner already exists';
  end if;
  select id into v_user from auth.users where lower(email) = lower(btrim(p_email));
  if v_user is null then
    raise exception 'No auth user with that email. Invite or create the user in Supabase Auth first.';
  end if;
  select id into v_org from public.organizations order by created_at limit 1;
  if v_org is null then
    insert into public.organizations (name) values (p_org_name) returning id into v_org;
  end if;
  insert into public.platform_owners (user_id) values (v_user);
  insert into public.organization_members (organization_id, user_id, role, status, activated_at)
  values (v_org, v_user, 'super_admin', 'active', now())
  on conflict (organization_id, user_id) do update set role = 'super_admin', status = 'active';
  return v_user;
end $$;

-- ───────────────────────── RLS ─────────────────────────

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.platform_owners enable row level security;
alter table public.organization_members enable row level security;
alter table public.invitations enable row level security;
alter table public.departments enable row level security;
alter table public.department_members enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_reads enable row level security;
alter table public.permission_grants enable row level security;
alter table public.messages enable row level security;
alter table public.tasks enable row level security;
alter table public.task_checklist_items enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_reviews enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

do $$
declare
  r record;
begin
  -- Drop all existing policies on our tables so this file is re-runnable.
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- organizations
create policy org_select on public.organizations for select to authenticated
  using (exists (select 1 from public.organization_members m where m.organization_id = organizations.id and m.user_id = (select auth.uid())));

-- profiles: self, or colleagues in the same organization
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid())
         or exists (select 1 from public.organization_members m
                    where m.user_id = profiles.id and m.organization_id = (select public.current_org_id())));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy platform_owners_select on public.platform_owners for select to authenticated
  using (user_id = (select auth.uid()) or (select public.current_org_id()) is not null);

-- organization_members: own row (so pending/deactivated users learn their state) + colleagues
create policy members_select on public.organization_members for select to authenticated
  using (user_id = (select auth.uid()) or organization_id = (select public.current_org_id()));
create policy members_update on public.organization_members for update to authenticated
  using (organization_id = (select public.current_org_id())
         and ((select public.has_perm('admin.members.update')) or (select public.has_perm('admin.members.deactivate'))))
  with check (organization_id = (select public.current_org_id()));

create policy invitations_select on public.invitations for select to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.has_perm('admin.members.invite')));
create policy invitations_insert on public.invitations for insert to authenticated
  with check (organization_id = (select public.current_org_id()) and (select public.has_perm('admin.members.invite')));
create policy invitations_update on public.invitations for update to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.has_perm('admin.members.invite')))
  with check (organization_id = (select public.current_org_id()));

-- departments: names are visible to colleagues; management needs the admin permission
create policy departments_select on public.departments for select to authenticated
  using (organization_id = (select public.current_org_id()));
create policy departments_insert on public.departments for insert to authenticated
  with check (organization_id = (select public.current_org_id()) and (select public.has_perm('admin.departments.manage')));
create policy departments_update on public.departments for update to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.has_perm('admin.departments.manage')))
  with check (organization_id = (select public.current_org_id()));

create policy department_members_select on public.department_members for select to authenticated
  using (organization_id = (select public.current_org_id()));
create policy department_members_insert on public.department_members for insert to authenticated
  with check (organization_id = (select public.current_org_id()) and (select public.has_perm('admin.departments.manage')));
create policy department_members_delete on public.department_members for delete to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.has_perm('admin.departments.manage')));

-- groups: members only (+ group administrators, who can see names to manage them)
create policy groups_select on public.groups for select to authenticated
  using (organization_id = (select public.current_org_id())
         and (public.is_group_member(id) or (select public.has_perm('admin.groups.manage'))));
create policy groups_insert on public.groups for insert to authenticated
  with check (organization_id = (select public.current_org_id())
              and ((select public.has_perm('admin.groups.manage')) or (select public.has_perm('chat.manage_groups'))));
create policy groups_update on public.groups for update to authenticated
  using (organization_id = (select public.current_org_id())
         and ((select public.has_perm('admin.groups.manage'))
              or (public.has_perm('chat.manage_groups', id) and public.is_group_member(id))))
  with check (organization_id = (select public.current_org_id()));

create policy group_members_select on public.group_members for select to authenticated
  using (organization_id = (select public.current_org_id())
         and (public.is_group_member(group_id) or (select public.has_perm('admin.groups.manage'))));
create policy group_members_insert on public.group_members for insert to authenticated
  with check (organization_id = (select public.current_org_id())
              and ((select public.has_perm('admin.groups.manage'))
                   or (public.is_group_member(group_id) and public.has_perm('chat.manage_members', group_id))));
create policy group_members_delete on public.group_members for delete to authenticated
  using (organization_id = (select public.current_org_id())
         and ((select public.has_perm('admin.groups.manage'))
              or (public.is_group_member(group_id) and public.has_perm('chat.manage_members', group_id))));

create policy group_reads_all on public.group_reads for all to authenticated
  using (user_id = (select auth.uid()) and public.is_group_member(group_id))
  with check (user_id = (select auth.uid()) and public.is_group_member(group_id));

-- permission_grants: own grants (for UI) or managers. Delegation rule: you can
-- only grant/revoke what you hold yourself at that scope, never for yourself,
-- and never touch the Platform Owner unless you are the Platform Owner.
create policy grants_select on public.permission_grants for select to authenticated
  using (organization_id = (select public.current_org_id())
         and (user_id = (select auth.uid()) or (select public.has_perm('admin.permissions.manage'))));
create policy grants_insert on public.permission_grants for insert to authenticated
  with check (organization_id = (select public.current_org_id())
              and (select public.has_perm('admin.permissions.manage'))
              and user_id <> (select auth.uid())
              and public.has_perm(permission, group_id)
              and public.is_org_member(user_id, organization_id)
              and (not public.is_platform_owner(user_id) or public.is_platform_owner((select auth.uid()))));
create policy grants_delete on public.permission_grants for delete to authenticated
  using (organization_id = (select public.current_org_id())
         and (select public.has_perm('admin.permissions.manage'))
         and user_id <> (select auth.uid())
         and public.has_perm(permission, group_id)
         and (not public.is_platform_owner(user_id) or public.is_platform_owner((select auth.uid()))));

-- messages: group members with chat.read/chat.send for that group. Immutable.
create policy messages_select on public.messages for select to authenticated
  using (organization_id = (select public.current_org_id())
         and public.is_group_member(group_id) and public.has_perm('chat.read', group_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (author_id = (select auth.uid())
              and organization_id = (select public.current_org_id())
              and public.is_group_member(group_id) and public.has_perm('chat.send', group_id)
              and exists (select 1 from public.groups g where g.id = group_id and g.archived_at is null));

-- tasks
create policy tasks_select on public.tasks for select to authenticated
  using (public.task_visible(organization_id, group_id, created_by, assignee_id, reviewer_id));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (organization_id = (select public.current_org_id())
              and created_by = (select auth.uid())
              and public.has_perm('tasks.create', group_id)
              and (group_id is null or public.is_group_member(group_id)));
create policy tasks_update on public.tasks for update to authenticated
  using (public.task_visible(organization_id, group_id, created_by, assignee_id, reviewer_id)
         and (created_by = (select auth.uid()) or assignee_id = (select auth.uid()) or public.has_perm('tasks.assign', group_id)))
  with check (organization_id = (select public.current_org_id())
              and (group_id is null or public.is_group_member(group_id)));
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.task_visible(organization_id, group_id, created_by, assignee_id, reviewer_id)
         and public.has_perm('tasks.delete', group_id));

create policy checklist_select on public.task_checklist_items for select to authenticated
  using (public.can_read_task(task_id));
create policy checklist_insert on public.task_checklist_items for insert to authenticated
  with check (public.can_edit_task(task_id));
create policy checklist_update on public.task_checklist_items for update to authenticated
  using (public.can_edit_task(task_id)) with check (public.can_edit_task(task_id));
create policy checklist_delete on public.task_checklist_items for delete to authenticated
  using (public.can_edit_task(task_id));

create policy comments_select on public.task_comments for select to authenticated
  using (public.can_read_task(task_id));
create policy comments_insert on public.task_comments for insert to authenticated
  with check (author_id = (select auth.uid()) and public.can_read_task(task_id));

create policy reviews_select on public.task_reviews for select to authenticated
  using (public.can_read_task(task_id));

create policy notifications_select on public.notifications for select to authenticated
  using (recipient_id = (select auth.uid()) and organization_id = (select public.current_org_id()));
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_id = (select auth.uid()) and organization_id = (select public.current_org_id()))
  with check (recipient_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated
  using (recipient_id = (select auth.uid()));

create policy audit_select on public.audit_logs for select to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.has_perm('admin.audit.read')));

-- ───────────────────────── privileges ─────────────────────────

-- The anon role never needs table access; sign-in goes through Supabase Auth.
revoke all on all tables in schema public from anon;
revoke all on public.audit_logs, public.task_reviews, public.platform_owners from authenticated;
grant select on public.audit_logs, public.task_reviews, public.platform_owners to authenticated;

-- Internal helpers that take an arbitrary user id are not callable over the API.
revoke execute on function public.user_has_perm(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.user_in_group(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.task_visible_to(uuid, uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.notify(uuid, text, uuid, uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.audit_trigger() from public, anon, authenticated;
revoke execute on function public.bootstrap_platform_owner(text, text) from public, anon, authenticated, service_role;
revoke execute on function public.admin_list_members() from public, anon;
revoke execute on function public.submit_task_for_review(uuid, uuid, text) from public, anon;
revoke execute on function public.decide_task_review(uuid, text, text) from public, anon;
revoke execute on function public.refresh_deadline_notifications() from public, anon;
revoke execute on function public.accept_invitation() from public, anon;
revoke execute on function public.list_my_groups() from public, anon;

-- ───────────────────────── realtime ─────────────────────────

-- Realtime postgres_changes honours the SELECT policies above for inserts and
-- updates. DELETE events are NOT filtered by RLS (they carry primary keys), so
-- tables whose keys would leak relationships (group_members, tasks) stay out.
do $$
declare
  t text;
  wanted text[] := array['messages', 'notifications', 'organization_members'];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array wanted loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
    for t in select tablename from pg_publication_tables
             where pubname = 'supabase_realtime' and schemaname = 'public' and not (tablename = any (wanted)) loop
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end loop;
  end if;
end $$;

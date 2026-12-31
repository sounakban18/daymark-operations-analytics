-- Members administration redesign (2026-10-27). Idempotent.
--
-- 1. Role hierarchy: changing the status of a super admin now requires the
--    caller to be a super admin (same rule that already applied to the role).
--    Before, anyone granted admin.members.deactivate could deactivate super
--    admins, which could leave the organization without one. Because nobody can
--    change their own status, any change that removes an active super admin is
--    now made by another active super admin, so at least one always remains.
-- 2. Invitations can carry starter departments. Adding someone to a department
--    needs admin.departments.manage (same as department_members_insert) and
--    never grants group access by itself.

alter table public.invitations add column if not exists initial_department_ids uuid[] not null default '{}';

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
  if new.status <> old.status and old.role = 'super_admin'
     and public.current_member_role() is distinct from 'super_admin' then
    raise exception 'Only super admins can change the status of a super admin' using errcode = '42501';
  end if;
  return new;
end $$;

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
    if cardinality(new.initial_department_ids) > 0 and (
         not public.has_perm('admin.departments.manage')
         or exists (select 1 from unnest(new.initial_department_ids) d
                    where not exists (select 1 from public.departments x
                                      where x.id = d and x.organization_id = new.organization_id and x.archived_at is null))) then
      raise exception 'You cannot add people to one of those departments' using errcode = '42501';
    end if;
  else
    if (new.email, new.role, new.job_title, new.invited_by, new.organization_id, new.initial_permissions, new.initial_group_ids,
        new.initial_department_ids) is distinct from
       (old.email, old.role, old.job_title, old.invited_by, old.organization_id, old.initial_permissions, old.initial_group_ids,
        old.initial_department_ids)
       or not (old.status = 'pending' and new.status = 'cancelled') then
      raise exception 'Only pending invitations can be cancelled' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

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
    insert into public.department_members (department_id, user_id, organization_id)
    select d.id, new.id, inv.organization_id
    from public.departments d where d.id = any (inv.initial_department_ids) and d.organization_id = inv.organization_id and d.archived_at is null
    on conflict do nothing;
  elsif (select count(*) from public.organizations) = 1 then
    insert into public.organization_members (organization_id, user_id, status)
    select o.id, new.id, 'pending' from public.organizations o
    on conflict do nothing;
  end if;
  return new;
end $$;

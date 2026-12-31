-- Profile photos. Idempotent.
--
-- Storage choice: a PUBLIC bucket. Photo URLs are readable by anyone who has the
-- URL (they are long, random, versioned filenames and are only shown to signed-in
-- colleagues, but they are not secret). Nothing else is stored there. Writes are
-- locked down by the policies below.

alter table public.profiles add column if not exists avatar_path text;

-- The stored path must be inside the profile owner's own folder, with a safe
-- generated filename. This stops a user pointing their profile at someone
-- else's file (or at an external URL).
alter table public.profiles drop constraint if exists profiles_avatar_path_owner;
alter table public.profiles add constraint profiles_avatar_path_owner check (
  avatar_path is null
  or (avatar_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{8,64}\.(jpg|png|webp)$' and split_part(avatar_path, '/', 1) = id::text)
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Only active members may write, and only into "<their user id>/<safe name>".
-- Public URLs don't need a SELECT policy; this one only allows listing/replacing
-- one's own files (required by the Storage API for upsert/delete).
drop policy if exists avatars_select_own on storage.objects;
drop policy if exists avatars_insert_own on storage.objects;
drop policy if exists avatars_update_own on storage.objects;
drop policy if exists avatars_delete_own on storage.objects;

create policy avatars_select_own on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy avatars_insert_own on storage.objects for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{8,64}\.(jpg|png|webp)$'
    and (select public.current_org_id()) is not null
  );

create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.current_org_id()) is not null);

create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Member directory now includes the photo path (return type changed → recreate).
drop function if exists public.admin_list_members();
create function public.admin_list_members()
returns table (user_id uuid, display_name text, email text, role text, status text, job_title text,
               is_platform_owner boolean, departments text[], created_at timestamptz, last_sign_in_at timestamptz,
               avatar_path text)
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
         m.created_at, u.last_sign_in_at, p.avatar_path
  from public.organization_members m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.organization_id = public.current_org_id()
  order by p.display_name;
end $$;
revoke execute on function public.admin_list_members() from public, anon;
grant execute on function public.admin_list_members() to authenticated;

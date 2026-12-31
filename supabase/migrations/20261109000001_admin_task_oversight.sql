-- The workspace owner and administrators can view every task in their own
-- workspace, read-only, with its checklist, comments and approval history
-- (product decision, 2026-10-31). Only the SELECT rules widen: can_read_task and
-- can_edit_task are unchanged, so updating, deleting, commenting and changing a
-- checklist still need the same access as before.
-- Idempotent: safe to re-run.

create or replace function public.can_view_task(tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_read_task(tid)
      or (public.is_org_admin()
          and exists (select 1 from public.tasks t where t.id = tid and t.organization_id = public.current_org_id()))
$$;
revoke execute on function public.can_view_task(uuid) from public, anon;
grant execute on function public.can_view_task(uuid) to authenticated;

drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using (public.task_row_visible(tasks)
         or (organization_id = (select public.current_org_id()) and (select public.is_org_admin())));

drop policy if exists checklist_select on public.task_checklist_items;
create policy checklist_select on public.task_checklist_items for select to authenticated
  using (public.can_view_task(task_id));

drop policy if exists comments_select on public.task_comments;
create policy comments_select on public.task_comments for select to authenticated
  using (public.can_view_task(task_id));

drop policy if exists reviews_select on public.task_reviews;
create policy reviews_select on public.task_reviews for select to authenticated
  using (public.can_view_task(task_id));

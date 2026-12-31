-- Recover pending work after scheduler downtime. Never rewind a series:
-- a missing historical row may have been intentionally deleted.
create or replace function public.task_series_run(p_series uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.task_series;
  cur timestamptz;
  n integer;
  created uuid;
  task_id uuid;
begin
  select * into s from public.task_series
  where id = p_series and stopped_at is null and next_run_at <= now()
  for update skip locked;
  if not found then
    return null;
  end if;

  cur := s.next_run_at;
  n := s.occurrences;
  -- Limit work per series. The next cron tick resumes at the first pending
  -- date, even if that date is still in the past. Keep the original due offset.
  for i in 1..7 loop
    exit when cur > now();
    if public.task_series_after_end(s, cur, n) then
      cur := null;
      exit;
    end if;
    task_id := public.task_series_create_occurrence(s, cur);
    -- An archived chat still consumes its scheduled date. A replay of an
    -- existing task must not consume another slot in a count-limited series.
    if task_id is not null or not exists (
      select 1 from public.tasks t where t.series_id = s.id and t.occurrence_at = cur
    ) then
      n := n + 1;
    end if;
    created := coalesce(task_id, created);
    cur := public.task_series_next(s.frequency, s.weekdays, s.month_day, s.start_at, s.time_zone, cur);
    if cur is null or public.task_series_after_end(s, cur, n) then
      cur := null;
      exit;
    end if;
  end loop;

  -- Tasks, checklists, count and cursor commit together. The existing scheduler
  -- rolls this series back on error and retries it independently.
  update public.task_series set occurrences = n, next_run_at = cur, last_error = null, updated_at = now() where id = s.id;
  return created;
end $$;
revoke execute on function public.task_series_run(uuid) from public, anon, authenticated;

-- The edit RPC recalculates next_run_at from now. Do not let a reschedule
-- discard pending dates while the cron worker catches up. Explicit stop is
-- still available. CREATE OR REPLACE retains the existing RPC permissions.
create or replace function public.update_task_series(
  p_series uuid, p_title text, p_description text, p_priority text, p_people uuid[], p_checklist text[] default null,
  p_frequency text default null, p_weekdays smallint[] default null, p_month_day smallint default null, p_start_at timestamptz default null,
  p_due_after_minutes integer default null, p_time_zone text default null, p_end_type text default null, p_end_date date default null, p_end_count integer default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.task_series;
  v_people uuid[] := public.task_people_in_order(p_people);
  v_old uuid[];
  v_start timestamptz;
begin
  select * into s from public.task_series where id = p_series for update;
  if not found or s.organization_id is distinct from public.current_org_id() then
    raise exception 'Repeating task not found' using errcode = 'P0002';
  end if;
  if not public.can_manage_task_series(s) then
    raise exception 'You are not allowed to change this repeating task' using errcode = '42501';
  end if;
  if s.stopped_at is not null then
    raise exception 'This repeating task has been stopped' using errcode = '22023';
  end if;
  if p_frequency is not null and s.next_run_at <= now() then
    raise exception 'Scheduled tasks are pending. Wait for them to finish before changing the schedule.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'Give the task a title (up to 200 characters)' using errcode = '22023';
  end if;
  -- Only people being added are checked: someone who has since left doesn't block an edit.
  v_old := array_remove(array_prepend(s.assignee_id, s.co_assignees), null);
  perform public.task_series_check_people(s.organization_id, s.group_id, s.created_by,
                                          array(select u from unnest(v_people) u where not (u = any (v_old))));
  update public.task_series
     set title = btrim(p_title), description = coalesce(p_description, ''), priority = coalesce(p_priority, 'normal'),
         assignee_id = v_people[1], co_assignees = coalesce(v_people[2:], '{}'),
         checklist = coalesce(p_checklist, checklist), updated_at = now()
   where id = s.id;
  if p_frequency is not null then
    perform public.task_series_check_schedule(p_frequency, p_weekdays, p_month_day, p_time_zone, coalesce(p_end_type, 'never'), p_end_date, p_end_count);
    if coalesce(p_due_after_minutes, 0) < 0 then
      raise exception 'The due time must be after the start time' using errcode = '22023';
    end if;
    v_start := coalesce(p_start_at, s.start_at);
    update public.task_series
       set frequency = p_frequency, weekdays = coalesce(p_weekdays, '{}'), month_day = p_month_day, start_at = v_start, time_zone = p_time_zone,
           due_after = make_interval(mins => p_due_after_minutes), end_type = coalesce(p_end_type, 'never'), end_date = p_end_date, end_count = p_end_count,
           next_run_at = public.task_series_next(p_frequency, p_weekdays, p_month_day, v_start, p_time_zone, greatest(now(), v_start - interval '1 second'))
     where id = s.id
    returning * into s;
    if public.task_series_after_end(s, s.next_run_at, s.occurrences) then
      update public.task_series set next_run_at = null where id = s.id;
    end if;
  end if;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (s.organization_id, auth.uid(), 'task_series.update', 'task_series', s.id::text, jsonb_build_object('title', btrim(p_title)));
end $$;

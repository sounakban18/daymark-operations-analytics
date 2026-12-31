-- Tasks: several assignees, and repeating tasks (Google-Meet style schedule).
-- Each occurrence is an ordinary task of its own. pg_cron creates it inside the
-- database at its start time, in the series' time zone, so no open app is needed.
-- Idempotent: safe to re-run.

-- ───────── 1. Several assignees ─────────
-- assignee_id stays the lead (everything that already reads it keeps working);
-- co_assignees are the others, with exactly the same rights as the lead.
alter table public.tasks add column if not exists co_assignees uuid[] not null default '{}';
create index if not exists tasks_co_assignees on public.tasks using gin (co_assignees);

create or replace function public.task_row_visible_to(uid uuid, t public.tasks) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_visible_to(uid, t.organization_id, t.group_id, t.created_by,
                                case when uid = any (t.co_assignees) then uid else t.assignee_id end, t.reviewer_id)
$$;
revoke execute on function public.task_row_visible_to(uuid, public.tasks) from public, anon, authenticated;

-- What RLS calls: people can only ever ask about themselves.
create or replace function public.task_row_visible(t public.tasks) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.task_row_visible_to(auth.uid(), t)
$$;
revoke execute on function public.task_row_visible(public.tasks) from public, anon;
grant execute on function public.task_row_visible(public.tasks) to authenticated;

create or replace function public.can_read_task(tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select public.task_row_visible_to(auth.uid(), t) from public.tasks t where t.id = tid), false)
$$;

create or replace function public.can_edit_task(tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select public.task_row_visible_to(auth.uid(), t)
      and (t.created_by = auth.uid() or t.assignee_id = auth.uid() or auth.uid() = any (t.co_assignees)
           or public.user_has_perm(auth.uid(), 'tasks.assign', t.group_id))
    from public.tasks t where t.id = tid), false)
$$;

drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using (public.task_row_visible(tasks));
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (public.task_row_visible(tasks)
         and (created_by = (select auth.uid()) or assignee_id = (select auth.uid()) or (select auth.uid()) = any (co_assignees)
              or public.has_perm('tasks.assign', group_id)))
  with check (organization_id = (select public.current_org_id())
              and (group_id is null or public.is_group_member(group_id)));
drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.task_row_visible(tasks) and public.has_perm('tasks.delete', group_id));

-- Notifications reach co-assignees: the visibility check now looks at the whole task.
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
  insert into public.notifications (organization_id, recipient_id, actor_id, type, task_id, group_id, message_id, dedupe_key)
  values (v_org, p_recipient, auth.uid(), p_type, p_task, p_group, p_message, coalesce(p_dedupe, gen_random_uuid()::text))
  on conflict (recipient_id, dedupe_key) do nothing;
end $$;
revoke execute on function public.notify(uuid, text, uuid, uuid, uuid, text) from public, anon, authenticated;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('assignment', 'mention', 'reply', 'due_soon', 'overdue', 'approval_requested', 'approval_result', 'task_update', 'admin', 'series_notice'));

-- ───────── 2. Series ─────────
create table if not exists public.task_series (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  -- What each occurrence starts from:
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 5000),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  group_id uuid references public.groups (id) on delete cascade,
  assignee_id uuid references public.profiles (id) on delete set null,
  co_assignees uuid[] not null default '{}',
  checklist text[] not null default '{}',
  -- The schedule:
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly')),
  weekdays smallint[] not null default '{}', -- 0 = Sunday … 6 = Saturday
  month_day smallint check (month_day between 1 and 31), -- shorter months use their last day
  start_at timestamptz not null, -- first occurrence; its local time of day repeats
  time_zone text not null,
  due_after interval check (due_after is null or due_after >= interval '0'), -- start → due, like a meeting's length
  end_type text not null default 'never' check (end_type in ('never', 'on_date', 'after')),
  end_date date,
  end_count integer check (end_count between 1 and 1000),
  -- Progress:
  occurrences integer not null default 0, -- scheduled dates passed, created or missed
  next_run_at timestamptz, -- null: finished or stopped
  stopped_at timestamptz,
  stopped_by uuid references public.profiles (id) on delete set null,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint task_series_schedule check (
    (frequency <> 'weekly' or cardinality(weekdays) between 1 and 7)
    and (frequency <> 'monthly' or month_day is not null)
    and (end_type <> 'on_date' or end_date is not null)
    and (end_type <> 'after' or end_count is not null))
);
create index if not exists task_series_due on public.task_series (next_run_at) where next_run_at is not null;
create index if not exists task_series_group on public.task_series (group_id);

alter table public.tasks add column if not exists series_id uuid references public.task_series (id) on delete set null;
alter table public.tasks add column if not exists occurrence_at timestamptz;
-- One task per scheduled moment, however many times the scheduler retries.
create unique index if not exists tasks_series_occurrence on public.tasks (series_id, occurrence_at) where series_id is not null;

alter table public.task_series enable row level security;
revoke all on public.task_series from anon, authenticated;
grant select on public.task_series to authenticated;
-- Same people who could see one of its tasks. Nobody writes directly; use the functions below.
create or replace function public.task_series_visible(s public.task_series) returns boolean
language sql stable security definer set search_path = '' as $$
  select s.organization_id = public.current_org_id()
     and public.task_visible_to(auth.uid(), s.organization_id, s.group_id, s.created_by,
                                case when auth.uid() = any (s.co_assignees) then auth.uid() else s.assignee_id end, null)
$$;
revoke execute on function public.task_series_visible(public.task_series) from public, anon;
grant execute on function public.task_series_visible(public.task_series) to authenticated;
drop policy if exists task_series_select on public.task_series;
create policy task_series_select on public.task_series for select to authenticated
  using (public.task_series_visible(task_series));

-- The next scheduled moment after p_after. Works on the calendar in the series'
-- time zone, so 09:00 stays 09:00 across daylight-saving changes.
create or replace function public.task_series_next(p_frequency text, p_weekdays smallint[], p_month_day smallint,
                                                   p_start timestamptz, p_time_zone text, p_after timestamptz)
returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  v_time time := (p_start at time zone p_time_zone)::time;
  d date := greatest((p_after at time zone p_time_zone)::date, (p_start at time zone p_time_zone)::date);
  c timestamptz;
begin
  for i in 0..400 loop
    if p_frequency = 'daily'
       or (p_frequency = 'weekly' and extract(dow from d)::smallint = any (p_weekdays))
       or (p_frequency = 'monthly' and extract(day from d)::int
             = least(p_month_day::int, extract(day from (date_trunc('month', d) + interval '1 month - 1 day'))::int)) then
      c := (d + v_time) at time zone p_time_zone;
      if c > p_after then
        return c;
      end if;
    end if;
    d := d + 1;
  end loop;
  return null;
end $$;

create or replace function public.task_series_after_end(s public.task_series, p_at timestamptz, p_done integer) returns boolean
language sql stable set search_path = '' as $$
  select (s.end_type = 'after' and p_done >= s.end_count)
      or (s.end_type = 'on_date' and (p_at at time zone s.time_zone)::date > s.end_date)
$$;

-- Internal: creates one occurrence. Whoever can no longer work on it is left out
-- and the others continue; the creator is told once per person. If nobody is
-- left the task is unassigned, so chat members and the creator can pick it up.
create or replace function public.task_series_create_occurrence(s public.task_series, p_at timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  wanted uuid[] := array_remove(array_prepend(s.assignee_id, s.co_assignees), null);
  people uuid[];
  v_task uuid;
  u uuid;
begin
  if s.group_id is not null and exists (select 1 from public.groups g where g.id = s.group_id and g.archived_at is not null) then
    return null; -- an archived chat takes no new work; the schedule keeps running in case it's restored
  end if;
  people := array(select x.u from unnest(wanted) with ordinality x(u, o)
                  where public.task_visible_to(x.u, s.organization_id, s.group_id, s.created_by, x.u, null) order by x.o);
  insert into public.tasks (organization_id, title, description, priority, created_by, assignee_id, co_assignees, group_id,
                            due_at, series_id, occurrence_at)
  values (s.organization_id, s.title, s.description, s.priority, s.created_by, people[1], coalesce(people[2:], '{}'), s.group_id,
          p_at + s.due_after, s.id, p_at)
  on conflict (series_id, occurrence_at) where series_id is not null do nothing
  returning id into v_task;
  if v_task is null then
    return null; -- a retry: this occurrence already exists
  end if;
  insert into public.task_checklist_items (task_id, organization_id, title, position, created_by)
  select v_task, s.organization_id, c.title, c.o - 1, s.created_by
  from unnest(s.checklist) with ordinality c(title, o);
  foreach u in array wanted loop
    if not (u = any (people)) then
      perform public.notify(s.created_by, 'series_notice', v_task, s.group_id, null, 'series_gone:' || s.id || ':' || u);
    end if;
  end loop;
  return v_task;
end $$;

-- Internal: moves one series forward. A run up to 30 minutes late still creates
-- its task; anything older counts as missed and is skipped (people carry on with
-- the task they have, and the next one appears on schedule).
create or replace function public.task_series_run(p_series uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.task_series;
  cur timestamptz;
  n integer;
  created uuid;
begin
  select * into s from public.task_series
  where id = p_series and stopped_at is null and next_run_at <= now()
  for update skip locked;
  if not found then
    return null;
  end if;
  cur := s.next_run_at;
  n := s.occurrences;
  while cur is not null and cur <= now() loop
    n := n + 1;
    if cur >= now() - interval '30 minutes' then
      created := coalesce(public.task_series_create_occurrence(s, cur), created);
    end if;
    if public.task_series_after_end(s, cur, n) then
      cur := null;
    else
      cur := public.task_series_next(s.frequency, s.weekdays, s.month_day, s.start_at, s.time_zone, cur);
      if cur is not null and public.task_series_after_end(s, cur, n) then
        cur := null;
      end if;
    end if;
  end loop;
  update public.task_series set occurrences = n, next_run_at = cur, last_error = null, updated_at = now() where id = s.id;
  return created;
end $$;

-- The scheduler. One failing series never blocks the others; it retries on the
-- next run and its last error stays visible on the series.
create or replace function public.generate_due_task_occurrences() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  n integer := 0;
begin
  for v_id in select id from public.task_series where next_run_at <= now() and stopped_at is null order by next_run_at limit 500 loop
    begin
      perform public.task_series_run(v_id);
      n := n + 1;
    exception when others then
      update public.task_series set last_error = left(sqlerrm, 300) where id = v_id;
      raise warning 'task series % failed: %', v_id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

create or replace function public.can_manage_task_series(s public.task_series) returns boolean
language sql stable security definer set search_path = '' as $$
  select s.organization_id = public.current_org_id()
     and ((s.created_by = auth.uid() and public.has_perm('tasks.update_own', s.group_id)) or public.has_perm('tasks.assign', s.group_id))
$$;

-- De-duplicates and keeps the chosen order (the first person leads).
create or replace function public.task_people_in_order(p_people uuid[]) returns uuid[]
language sql immutable set search_path = '' as $$
  select coalesce(array(select d.u from (select x.u, min(x.o) as o from unnest(p_people) with ordinality x(u, o) group by x.u) d order by d.o), '{}')
$$;
revoke execute on function public.task_people_in_order(uuid[]) from public, anon, authenticated;

-- Shared checks for what a person may put in a series.
create or replace function public.task_series_check_people(p_org uuid, p_group uuid, p_creator uuid, p_people uuid[]) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if cardinality(p_people) > 20 then
    raise exception 'A task can have up to 20 people' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_people) u where u <> auth.uid()) and not public.has_perm('tasks.assign', p_group) then
    raise exception 'You are not allowed to assign tasks to other people' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(p_people) u where not public.task_visible_to(u, p_org, p_group, p_creator, u, null)) then
    raise exception 'Someone you chose doesn''t have access to this chat or to tasks' using errcode = '22023';
  end if;
end $$;

create or replace function public.task_series_check_schedule(p_frequency text, p_weekdays smallint[], p_month_day smallint, p_time_zone text,
                                                            p_end_type text, p_end_date date, p_end_count integer) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_time_zone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  if p_frequency = 'weekly' and (cardinality(coalesce(p_weekdays, '{}')) = 0
       or exists (select 1 from unnest(p_weekdays) d where d not between 0 and 6)) then
    raise exception 'Choose at least one day of the week' using errcode = '22023';
  end if;
  if p_frequency = 'monthly' and (p_month_day is null or p_month_day not between 1 and 31) then
    raise exception 'Choose a day of the month from 1 to 31' using errcode = '22023';
  end if;
  if p_end_type = 'on_date' and p_end_date is null then
    raise exception 'Choose the date it should end on' using errcode = '22023';
  end if;
  if p_end_type = 'after' and (p_end_count is null or p_end_count not between 1 and 1000) then
    raise exception 'Choose how many times it should repeat (1 to 1000)' using errcode = '22023';
  end if;
end $$;

-- Creates a series; if its first moment has already arrived, the first task right away.
create or replace function public.create_task_series(
  p_title text, p_description text, p_priority text, p_group_id uuid, p_people uuid[], p_checklist text[],
  p_frequency text, p_weekdays smallint[], p_month_day smallint, p_start_at timestamptz, p_due_after_minutes integer,
  p_time_zone text, p_end_type text, p_end_date date, p_end_count integer)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.current_org_id();
  v_people uuid[] := public.task_people_in_order(p_people);
  s public.task_series;
  v_next timestamptz;
  v_task uuid;
begin
  if v_org is null or not public.has_perm('tasks.create', p_group_id) then
    raise exception 'You are not allowed to create tasks here' using errcode = '42501';
  end if;
  if p_group_id is not null and (public.group_org(p_group_id) is distinct from v_org or not public.is_group_member(p_group_id)
       or exists (select 1 from public.groups g where g.id = p_group_id and g.archived_at is not null)) then
    raise exception 'You can only create tasks in chats you belong to' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'Give the task a title (up to 200 characters)' using errcode = '22023';
  end if;
  if p_start_at is null or p_start_at < now() - interval '10 minutes' then
    raise exception 'Choose a start time from now on' using errcode = '22023';
  end if;
  if coalesce(p_due_after_minutes, 0) < 0 then
    raise exception 'The due time must be after the start time' using errcode = '22023';
  end if;
  perform public.task_series_check_schedule(p_frequency, p_weekdays, p_month_day, p_time_zone, coalesce(p_end_type, 'never'), p_end_date, p_end_count);
  perform public.task_series_check_people(v_org, p_group_id, auth.uid(), v_people);
  v_next := public.task_series_next(p_frequency, p_weekdays, p_month_day, p_start_at, p_time_zone, p_start_at - interval '1 second');
  insert into public.task_series (organization_id, created_by, title, description, priority, group_id, assignee_id, co_assignees, checklist,
                                  frequency, weekdays, month_day, start_at, time_zone, due_after, end_type, end_date, end_count, next_run_at)
  values (v_org, auth.uid(), btrim(p_title), coalesce(p_description, ''), coalesce(p_priority, 'normal'), p_group_id, v_people[1],
          coalesce(v_people[2:], '{}'), coalesce(p_checklist, '{}'), p_frequency, coalesce(p_weekdays, '{}'), p_month_day, p_start_at, p_time_zone,
          make_interval(mins => p_due_after_minutes), coalesce(p_end_type, 'never'), p_end_date, p_end_count, v_next)
  returning * into s;
  if public.task_series_after_end(s, v_next, 0) then
    raise exception 'This schedule ends before its first date' using errcode = '22023';
  end if;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (v_org, auth.uid(), 'task_series.create', 'task_series', s.id::text, jsonb_build_object('title', s.title));
  if v_next <= now() then
    v_task := public.task_series_run(s.id);
  end if;
  return jsonb_build_object('series_id', s.id, 'task_id', v_task, 'next_run_at', (select next_run_at from public.task_series where id = s.id));
end $$;

-- "This and future tasks". Tasks already created never change. Schedule fields are
-- optional: leave p_frequency null to keep the schedule.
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

-- Stops future tasks. Tasks already created stay as they are.
create or replace function public.stop_task_series(p_series uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.task_series;
begin
  select * into s from public.task_series where id = p_series for update;
  if not found or s.organization_id is distinct from public.current_org_id() then
    raise exception 'Repeating task not found' using errcode = 'P0002';
  end if;
  if not public.can_manage_task_series(s) then
    raise exception 'You are not allowed to stop this repeating task' using errcode = '42501';
  end if;
  if s.stopped_at is not null then
    return;
  end if;
  update public.task_series set stopped_at = now(), stopped_by = auth.uid(), next_run_at = null, updated_at = now() where id = s.id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (s.organization_id, auth.uid(), 'task_series.stop', 'task_series', s.id::text, jsonb_build_object('title', s.title));
end $$;

revoke execute on function public.task_series_create_occurrence(public.task_series, timestamptz), public.task_series_run(uuid),
  public.generate_due_task_occurrences(), public.task_series_check_people(uuid, uuid, uuid, uuid[]),
  public.task_series_check_schedule(text, smallint[], smallint, text, text, date, integer),
  public.task_series_after_end(public.task_series, timestamptz, integer),
  public.task_series_next(text, smallint[], smallint, timestamptz, text, timestamptz)
  from public, anon, authenticated;
revoke execute on function public.create_task_series(text, text, text, uuid, uuid[], text[], text, smallint[], smallint, timestamptz, integer, text, text, date, integer),
  public.update_task_series(uuid, text, text, text, uuid[], text[], text, smallint[], smallint, timestamptz, integer, text, text, date, integer),
  public.stop_task_series(uuid), public.can_manage_task_series(public.task_series)
  from public, anon;
grant execute on function public.create_task_series(text, text, text, uuid, uuid[], text[], text, smallint[], smallint, timestamptz, integer, text, text, date, integer),
  public.update_task_series(uuid, text, text, text, uuid[], text[], text, smallint[], smallint, timestamptz, integer, text, text, date, integer),
  public.stop_task_series(uuid), public.can_manage_task_series(public.task_series)
  to authenticated;

-- ───────── 3. Task rules with co-assignees and series ─────────
create or replace function public.tasks_before_write() returns trigger
language plpgsql set search_path = '' as $$
declare
  uid uuid := auth.uid();
  is_manager boolean;
  u uuid;
begin
  new.updated_at := now();
  new.title := btrim(new.title);

  -- The lead is never also a co-assignee; with no lead, the first co-assignee leads.
  new.co_assignees := array(select distinct x.u from unnest(new.co_assignees) x(u) where x.u is distinct from new.assignee_id order by x.u);
  if new.assignee_id is null and cardinality(new.co_assignees) > 0 then
    new.assignee_id := new.co_assignees[1];
    new.co_assignees := coalesce(new.co_assignees[2:], '{}');
  end if;
  if cardinality(new.co_assignees) > 19 then
    raise exception 'A task can have up to 20 people' using errcode = '22023';
  end if;

  if public.is_client() then
    if tg_op = 'INSERT' then
      new.created_by := uid;
      new.organization_id := public.current_org_id();
      new.reviewer_id := null;
      new.series_id := null; -- only the scheduler creates occurrences
      new.occurrence_at := null;
      if new.status not in ('todo', 'in_progress', 'blocked') then
        raise exception 'New tasks start as To do, In progress or Blocked' using errcode = '22023';
      end if;
      if ((new.assignee_id is not null and new.assignee_id <> uid) or exists (select 1 from unnest(new.co_assignees) x(u) where x.u <> uid))
         and not public.has_perm('tasks.assign', new.group_id) then
        raise exception 'You are not allowed to assign tasks to other people' using errcode = '42501';
      end if;
      if new.source_message_id is not null and public.message_group(new.source_message_id) is distinct from new.group_id then
        raise exception 'A converted task must stay in the message''s group' using errcode = '22023';
      end if;
    else
      if new.organization_id <> old.organization_id or new.created_by <> old.created_by
         or new.source_message_id is distinct from old.source_message_id
         or new.reviewer_id is distinct from old.reviewer_id
         or new.series_id is distinct from old.series_id or new.occurrence_at is distinct from old.occurrence_at then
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
        if (new.title, new.description, new.priority, new.due_at, new.group_id, new.assignee_id, new.co_assignees)
           is distinct from (old.title, old.description, old.priority, old.due_at, old.group_id, old.assignee_id, old.co_assignees) then
          raise exception 'You can only change the status of this task' using errcode = '42501';
        end if;
        if not ((old.assignee_id = uid or uid = any (old.co_assignees)) and public.has_perm('tasks.update_assigned', old.group_id)) then
          raise exception 'You are not allowed to update this task' using errcode = '42501';
        end if;
      elsif ((new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null and new.assignee_id <> uid)
             or exists (select 1 from unnest(new.co_assignees) x(u) where x.u <> uid and not (x.u = any (old.co_assignees)) and x.u is distinct from old.assignee_id))
            and not public.has_perm('tasks.assign', new.group_id) then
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

  -- Check people only when they change: a later update (like a deleted message
  -- clearing its link) must not fail because someone has since been deactivated.
  if tg_op = 'INSERT' or (new.group_id, new.created_by, new.assignee_id, new.reviewer_id, new.co_assignees)
                         is distinct from (old.group_id, old.created_by, old.assignee_id, old.reviewer_id, old.co_assignees) then
    perform public.validate_task_people(new.organization_id, new.group_id, new.created_by, new.assignee_id, new.reviewer_id);
    foreach u in array new.co_assignees loop
      if tg_op = 'INSERT' or new.group_id is distinct from old.group_id or not (u = any (old.co_assignees)) then
        perform public.validate_task_people(new.organization_id, new.group_id, new.created_by, u, null);
      end if;
    end loop;
  end if;
  return new;
end $$;

create or replace function public.tasks_after_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  u uuid;
begin
  if tg_op = 'INSERT' then
    foreach u in array array_remove(array_prepend(new.assignee_id, new.co_assignees), null) loop
      perform public.notify(u, 'assignment', new.id, new.group_id, null);
    end loop;
  else
    if new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null and not (new.assignee_id = any (old.co_assignees)) then
      perform public.notify(new.assignee_id, 'assignment', new.id, new.group_id, null);
    end if;
    foreach u in array new.co_assignees loop
      if not (u = any (old.co_assignees)) and u is distinct from old.assignee_id then
        perform public.notify(u, 'assignment', new.id, new.group_id, null);
      end if;
    end loop;
    -- Review transitions send their own approval_* notifications.
    if new.status <> old.status and old.status <> 'in_review' and new.status <> 'in_review' then
      foreach u in array array_remove(array_prepend(new.assignee_id, new.co_assignees), null) loop
        perform public.notify(u, 'task_update', new.id, new.group_id, null);
      end loop;
      if new.created_by is distinct from new.assignee_id and not (new.created_by = any (new.co_assignees)) then
        perform public.notify(new.created_by, 'task_update', new.id, new.group_id, null);
      end if;
    end if;
  end if;
  return null;
end $$;

create or replace function public.submit_task_for_review(p_task_id uuid, p_reviewer_id uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.tasks;
  uid uuid := auth.uid();
begin
  select * into t from public.tasks where id = p_task_id for update;
  if not found or not public.task_row_visible_to(uid, t) then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  if uid is distinct from coalesce(t.assignee_id, t.created_by) and not (uid = any (t.co_assignees)) then
    raise exception 'Only the people doing this task can submit it for review' using errcode = '42501';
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
  u uuid;
begin
  if p_decision not in ('approved', 'changes_requested') then
    raise exception 'Unknown decision' using errcode = '22023';
  end if;
  -- Row lock + status check makes concurrent/double decisions impossible.
  select * into t from public.tasks where id = p_task_id for update;
  if not found or not public.task_row_visible_to(uid, t) then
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
  foreach u in array array_remove(array_prepend(t.assignee_id, t.co_assignees), null) loop
    perform public.notify(u, 'approval_result', t.id, t.group_id, null);
  end loop;
  if t.created_by is distinct from t.assignee_id and not (t.created_by = any (t.co_assignees)) then
    perform public.notify(t.created_by, 'approval_result', t.id, t.group_id, null);
  end if;
end $$;

create or replace function public.refresh_deadline_notifications() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notify(
    auth.uid(),
    case when t.due_at < now() then 'overdue' else 'due_soon' end,
    t.id, t.group_id, null,
    (case when t.due_at < now() then 'overdue:' else 'due_soon:' end) || t.id || ':' || extract(epoch from t.due_at)::bigint
  )
  from public.tasks t
  where (t.assignee_id = auth.uid() or auth.uid() = any (t.co_assignees)) and t.status <> 'completed'
    and t.due_at is not null and t.due_at < now() + interval '24 hours';
end $$;

-- ───────── 4. The scheduler ─────────
create extension if not exists pg_cron;
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('daymark-task-series', 'daymark-cron-log-cleanup');
  perform cron.schedule('daymark-task-series', '* * * * *', 'select public.generate_due_task_occurrences()');
  -- The run log would otherwise grow by 1,440 rows a day.
  perform cron.schedule('daymark-cron-log-cleanup', '17 3 * * *', $job$delete from cron.job_run_details where end_time < now() - interval '7 days'$job$);
end $$;

-- Daymark schema. Single organization at launch, but every org-owned row
-- carries organization_id so RLS can scope consistently.
-- Statuses/roles are text + CHECK (easier to evolve than enums).
-- People columns reference profiles(id) (1:1 with auth.users, cascading) so
-- PostgREST can embed display names without extra round-trips.

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  avatar_url text check (avatar_url is null or avatar_url ~ '^https://'),
  -- Stores the user's *choice*; 'system' is never resolved to light/dark here.
  theme_preference text not null default 'system' check (theme_preference in ('system', 'light', 'dark')),
  time_zone text check (time_zone is null or char_length(time_zone) <= 64),
  -- { "<notification type>": false } disables that in-app category.
  notification_prefs jsonb not null default '{}'::jsonb check (jsonb_typeof(notification_prefs) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Platform Owner is NOT an org role. Only a database superuser (SQL editor /
-- bootstrap function) can write this table; no client policy exists for it.
create table if not exists public.platform_owners (
  user_id uuid primary key references auth.users (id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('super_admin', 'manager', 'member')),
  status text not null default 'pending' check (status in ('pending', 'active', 'deactivated')),
  job_title text check (job_title is null or char_length(job_title) <= 80),
  invited_by uuid references public.profiles (id) on delete set null,
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
-- Single-organization app: one membership per user keeps current_org_id() unambiguous.
create unique index if not exists organization_members_one_org on public.organization_members (user_id);

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role text not null default 'member' check (role in ('super_admin', 'manager', 'member')),
  job_title text check (job_title is null or char_length(job_title) <= 80),
  invited_by uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'cancelled')),
  -- Starter access applied when the invitee's account is created. Validated
  -- against the inviter's own permissions at insert time (invitations_guard).
  initial_permissions text[] not null default '{}',
  initial_group_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);
create unique index if not exists invitations_one_pending on public.invitations (organization_id, email) where status = 'pending';

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (description is null or char_length(description) <= 500),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists departments_name_unique on public.departments (organization_id, lower(name));

create table if not exists public.department_members (
  department_id uuid not null references public.departments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (department_id, user_id)
);

-- Groups are the chat conversations. All groups are private: visible only to members.
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (description is null or char_length(description) <= 500),
  department_id uuid references public.departments (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user on public.group_members (user_id);

create table if not exists public.group_reads (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.permission_grants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  permission text not null check (permission in (
    'home.read',
    'chat.read', 'chat.send', 'chat.manage_groups', 'chat.manage_members',
    'tasks.read', 'tasks.create', 'tasks.update_own', 'tasks.update_assigned', 'tasks.assign', 'tasks.delete', 'tasks.review',
    'calendar.read',
    'approvals.read', 'approvals.decide',
    'notifications.read', 'notifications.manage_preferences',
    'profile.read_own', 'profile.update_own',
    'admin.members.read', 'admin.members.invite', 'admin.members.update', 'admin.members.deactivate',
    'admin.departments.manage', 'admin.groups.manage', 'admin.permissions.manage', 'admin.audit.read'
  )),
  -- NULL = organization-wide; otherwise the grant only applies inside this group.
  group_id uuid references public.groups (id) on delete cascade,
  granted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint permission_grants_unique unique nulls not distinct (organization_id, user_id, permission, group_id)
);
create index if not exists permission_grants_user on public.permission_grants (user_id, permission);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  reply_to_id uuid references public.messages (id) on delete set null,
  mentions uuid[] not null default '{}',
  -- Client-generated id so a retried send after a dropped connection is idempotent.
  client_id uuid,
  created_at timestamptz not null default now(),
  constraint messages_client_unique unique (author_id, client_id)
);
create index if not exists messages_group_created on public.messages (group_id, created_at desc);
create index if not exists messages_mentions on public.messages using gin (mentions);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 5000),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'blocked', 'in_review', 'completed')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  priority_rank smallint generated always as (case priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end) stored,
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  assignee_id uuid references public.profiles (id) on delete set null,
  reviewer_id uuid references public.profiles (id) on delete set null,
  group_id uuid references public.groups (id) on delete cascade,
  source_message_id uuid references public.messages (id) on delete set null,
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tasks_completed_consistent check ((status = 'completed') = (completed_at is not null))
);
create index if not exists tasks_assignee_status_due on public.tasks (assignee_id, status, due_at);
create index if not exists tasks_created_by on public.tasks (created_by);
create index if not exists tasks_reviewer_status on public.tasks (reviewer_id, status);
create index if not exists tasks_group on public.tasks (group_id);
create index if not exists tasks_source_message on public.tasks (source_message_id);

create table if not exists public.task_checklist_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  is_done boolean not null default false,
  position integer not null default 0,
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists task_checklist_task on public.task_checklist_items (task_id, position);

create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists task_comments_task on public.task_comments (task_id, created_at);

-- Append-only review history (no update/delete policies; writes only via RPCs).
create table if not exists public.task_reviews (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_id uuid not null references public.profiles (id) on delete cascade,
  action text not null check (action in ('submitted', 'approved', 'changes_requested')),
  comment text check (comment is null or char_length(comment) <= 2000),
  created_at timestamptz not null default now()
);
create index if not exists task_reviews_task on public.task_reviews (task_id, created_at);
create index if not exists task_reviews_actor on public.task_reviews (actor_id, created_at desc);

-- Notifications store references only (no titles/snippets). The client resolves
-- titles through RLS-protected joins, so a revoked recipient sees a neutral row.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  type text not null check (type in ('assignment', 'mention', 'reply', 'due_soon', 'overdue', 'approval_requested', 'approval_result', 'task_update', 'admin')),
  task_id uuid references public.tasks (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  dedupe_key text not null default gen_random_uuid()::text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_dedupe unique (recipient_id, dedupe_key)
);
create index if not exists notifications_recipient on public.notifications (recipient_id, read_at, created_at desc);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_org_created on public.audit_logs (organization_id, created_at desc);

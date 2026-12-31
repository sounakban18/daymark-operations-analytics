-- Authorization test matrix. Run with `npm run test:db`.
-- Everything happens inside one transaction that scripts/db.mjs ROLLS BACK:
-- fixture users/rows never persist. Users are impersonated exactly like
-- PostgREST does it: `set local role authenticated` + request.jwt.claims.

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- A session whose sign-in happened `age` ago (amr timestamp), as Supabase Auth issues it.
create function pg_temp.login_fresh(uid uuid, age interval default interval '0') returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now() - age)::bigint)))::text, true);
  execute 'set local role authenticated';
end $$;

create function pg_temp.login_anon() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end $$;

create function pg_temp.logout() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.ok(name text, cond boolean) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', name; end if;
  raise notice 'ok    %', name;
end $$;

-- Passes if the statement errors OR affects zero rows (RLS-filtered write).
create function pg_temp.denied(name text, stmt text) returns void language plpgsql as $$
declare
  n bigint;
  msg text;
begin
  begin
    execute stmt;
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FAIL (was allowed): %', name; end if;
    msg := '0 rows';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
    msg := sqlerrm;
  end;
  raise notice 'ok    % — denied (%)', name, msg;
end $$;

create function pg_temp.allowed(name text, stmt text) returns void language plpgsql as $$
declare
  n bigint;
begin
  execute stmt;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'FAIL (no rows affected): %', name; end if;
  raise notice 'ok    %', name;
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise exception 'FAIL (error): % — %', name, sqlerrm;
end $$;

-- One person writes in a chat; afterwards nobody is logged in.
create function pg_temp.say(who uuid, grp uuid, txt text, tagged uuid[] default '{}', reply uuid default null) returns uuid language plpgsql as $$
declare
  mid uuid := gen_random_uuid();
begin
  perform pg_temp.login(who);
  insert into public.messages (id, group_id, body, mentions, reply_to_id) values (mid, grp, txt, tagged, reply);
  perform pg_temp.logout();
  return mid;
end $$;

-- What the push sender would get, kept in pg_temp.claimed for checking.
create function pg_temp.claim(secret text) returns void language plpgsql as $$
begin
  execute 'drop table if exists pg_temp.claimed';
  execute format('create temp table claimed as select * from public.push_claim(%L)', secret);
end $$;

create function pg_temp.set_prefs(who uuid, prefs jsonb) returns void language sql as $$
  update public.profiles set notification_prefs = prefs where id = who
$$;

do $$
declare
  org uuid := gen_random_uuid();
  owner uuid := gen_random_uuid();   -- platform owner, super_admin
  admin2 uuid := gen_random_uuid();  -- super_admin (not owner)
  mgr uuid := gen_random_uuid();     -- manager; reviewer; permission manager (limited)
  alice uuid := gen_random_uuid();   -- member of G1 with chat + task grants
  bob uuid := gen_random_uuid();     -- member of G2 only
  frank uuid := gen_random_uuid();   -- member of G1 with NO module grants
  eve uuid := gen_random_uuid();     -- in department D only
  carol uuid := gen_random_uuid();   -- deactivated, formerly in G1
  dave uuid := gen_random_uuid();    -- pending activation
  dept uuid := gen_random_uuid();
  g1 uuid := gen_random_uuid();
  g2 uuid := gen_random_uuid();
  m1 uuid := gen_random_uuid();
  m_e uuid := gen_random_uuid();
  m_r uuid := gen_random_uuid();
  t_src uuid := gen_random_uuid();
  path text;
  bk jsonb;
  bk_chat jsonb;
  bk2 jsonb;
  fin jsonb;
  pv jsonb;
  rs uuid;
  m_lost uuid;
  t_lost timestamptz;
  m_new uuid := gen_random_uuid();
  org2 uuid := gen_random_uuid();
  m_held uuid := gen_random_uuid();
  m_own uuid := gen_random_uuid();
  t_co uuid := gen_random_uuid();
  t_co2 uuid := gen_random_uuid();
  t_old uuid := gen_random_uuid();
  m_old uuid := gen_random_uuid();
  s_a uuid;
  s_backlog uuid;
  backlog_start timestamptz := now() - interval '217 hours';
  t_group uuid := gen_random_uuid();
  t_personal uuid := gen_random_uuid();
  t_review uuid := gen_random_uuid();
  t_over uuid := gen_random_uuid();
  t_over_g uuid := gen_random_uuid();
  g_over uuid := gen_random_uuid();
  t_other_org uuid := gen_random_uuid();
  org3 uuid := gen_random_uuid();
  had_org boolean := exists (select 1 from public.organizations);
  sa uuid;
  u uuid;
  push_secret text;
  ep_a text := 'https://fcm.googleapis.com/fcm/send/alice-browser';
  ep_a2 text := 'https://updates.push.services.mozilla.com/wpush/v2/alice-laptop';
  ep_b text := 'https://fcm.googleapis.com/fcm/send/bob-browser';
  ep_f text := 'https://fcm.googleapis.com/fcm/send/frank-browser';
  ep_m text := 'https://fcm.googleapis.com/fcm/send/mgr-browser';
  ep_s text := 'https://web.push.apple.com/admin2-iphone';
  bad_ep text;
  k_p text := repeat('A', 87);
  k_a text := repeat('B', 22);
  m_p uuid;
  m_a uuid;
  t_p uuid;
  n_id uuid;
  q_id uuid;
  push_type text;
  push_body text;
  push_count bigint;
  wake_url text := 'https://example.test/functions/v1/send-push';
begin
  insert into public.organizations (id, name) values (org, 'Test Org');
  foreach u in array array[owner, admin2, mgr, alice, bob, frank, eve, carol, dave] loop
    insert into auth.users (id, email, aud, role) values (u, u::text || '@example.test', 'authenticated', 'authenticated');
  end loop;
  perform pg_temp.ok('new auth user gets a profile', (select count(*) from public.profiles where id = alice) = 1);
  if had_org then
    -- Real org present: auto-pending only applies to a single-org database.
    insert into public.organization_members (organization_id, user_id, status)
    select org, x, 'pending' from unnest(array[owner, admin2, mgr, alice, bob, frank, eve, carol, dave]) x;
  else
    perform pg_temp.ok('uninvited auth user gets a pending membership',
      (select count(*) from public.organization_members where organization_id = org and status = 'pending') = 9);
  end if;

  insert into public.platform_owners (user_id) values (owner);
  update public.organization_members set status = 'active' where user_id <> dave;
  update public.organization_members set role = 'super_admin' where user_id in (owner, admin2);
  update public.organization_members set role = 'manager' where user_id = mgr;

  insert into public.departments (id, organization_id, name) values (dept, org, 'Production');
  insert into public.department_members (department_id, user_id) values (dept, eve), (dept, alice);
  insert into public.groups (id, organization_id, name, department_id) values (g1, org, 'Production floor', dept), (g2, org, 'Logistics', null);
  insert into public.group_members (group_id, user_id) values (g1, alice), (g1, mgr), (g1, frank), (g1, carol), (g2, bob);

  insert into public.permission_grants (organization_id, user_id, permission, group_id) values
    (org, alice, 'chat.read', null), (org, alice, 'chat.send', null), (org, alice, 'tasks.read', null),
    (org, alice, 'tasks.create', null), (org, alice, 'tasks.update_own', null), (org, alice, 'tasks.update_assigned', null),
    (org, alice, 'tasks.assign', g1),
    (org, bob, 'chat.read', null), (org, bob, 'tasks.read', null), (org, bob, 'tasks.create', null),
    (org, carol, 'chat.read', null), (org, carol, 'tasks.read', null),
    (org, eve, 'chat.read', null), (org, eve, 'tasks.read', null),
    (org, mgr, 'chat.read', null), (org, mgr, 'chat.send', null), (org, mgr, 'tasks.read', null), (org, mgr, 'tasks.create', null),
    (org, mgr, 'tasks.assign', null), (org, mgr, 'approvals.read', null), (org, mgr, 'approvals.decide', null),
    (org, mgr, 'admin.permissions.manage', null);
  update public.organization_members set status = 'deactivated' where user_id = carol;

  insert into public.messages (id, group_id, author_id, body) values (m1, g1, mgr, 'Please prepare the next batch');
  insert into public.tasks (id, organization_id, title, created_by, assignee_id, group_id, source_message_id)
    values (t_group, org, 'Prepare next batch', mgr, alice, g1, m1);
  insert into public.tasks (id, organization_id, title, created_by, assignee_id) values (t_personal, org, 'Alice private note', alice, alice);
  insert into public.tasks (id, organization_id, title, created_by, assignee_id) values (t_review, org, 'Calibrate mixer', mgr, alice);
  insert into public.task_checklist_items (task_id, title, created_by) values (t_group, 'Inspect line', mgr);
  insert into public.task_comments (task_id, author_id, body) values (t_group, mgr, 'Watch the temperature');

  -- ── unauthenticated ──
  perform pg_temp.login_anon();
  perform pg_temp.denied('anon cannot read tasks', 'select * from public.tasks');
  perform pg_temp.denied('anon cannot read messages', 'select * from public.messages');
  perform pg_temp.denied('anon cannot read members', 'select * from public.organization_members');

  -- ── deactivated / pending ──
  perform pg_temp.login(carol);
  perform pg_temp.ok('deactivated user sees no tasks', (select count(*) from public.tasks) = 0);
  perform pg_temp.ok('deactivated user (still in G1 table) sees no messages', (select count(*) from public.messages) = 0);
  perform pg_temp.ok('deactivated user sees only own membership row', (select count(*) from public.organization_members) = 1);
  perform pg_temp.denied('deactivated user cannot post', format('insert into public.messages (group_id, body) values (%L, %L)', g1, 'hi'));
  perform pg_temp.login(dave);
  perform pg_temp.ok('pending user sees own pending status', (select status from public.organization_members where user_id = dave) = 'pending');
  perform pg_temp.ok('pending user sees no groups', (select count(*) from public.groups) = 0);

  -- ── group isolation ──
  perform pg_temp.login(bob);
  perform pg_temp.ok('non-member cannot read G1 messages', (select count(*) from public.messages where group_id = g1) = 0);
  perform pg_temp.ok('non-member cannot see G1 at all', (select count(*) from public.groups where id = g1) = 0);
  perform pg_temp.ok('non-member cannot read G1 task', (select count(*) from public.tasks where id = t_group) = 0);
  perform pg_temp.ok('non-member cannot read G1 task checklist', (select count(*) from public.task_checklist_items where task_id = t_group) = 0);
  perform pg_temp.ok('non-member cannot read G1 task comments', (select count(*) from public.task_comments where task_id = t_group) = 0);
  perform pg_temp.ok('non-member cannot read another user''s personal task', (select count(*) from public.tasks where id = t_personal) = 0);
  perform pg_temp.ok('chat list excludes inaccessible groups', not exists (select 1 from public.list_my_groups() where id = g1));
  perform pg_temp.ok('search over tasks excludes inaccessible rows', (select count(*) from public.tasks where title ilike '%batch%') = 0);
  perform pg_temp.denied('non-member cannot post into G1', format('insert into public.messages (group_id, body) values (%L, %L)', g1, 'hi'));
  perform pg_temp.denied('cannot create a task in an inaccessible group', format('insert into public.tasks (title, group_id) values (%L, %L)', 'x', g1));
  perform pg_temp.denied('non-member cannot add self to G1', format('insert into public.group_members (group_id, user_id) values (%L, %L)', g1, bob));

  -- ── group membership ≠ module permission; department ≠ group ──
  perform pg_temp.login(frank);
  perform pg_temp.ok('group member without chat.read sees no messages', (select count(*) from public.messages where group_id = g1) = 0);
  perform pg_temp.ok('group member without tasks.read sees no group tasks', (select count(*) from public.tasks where group_id = g1) = 0);
  perform pg_temp.denied('group member without chat.send cannot post', format('insert into public.messages (group_id, body) values (%L, %L)', g1, 'hi'));
  perform pg_temp.login(eve);
  perform pg_temp.ok('department member does not get the department''s group', (select count(*) from public.groups where id = g1) = 0);
  perform pg_temp.ok('department member cannot read the department group''s messages', (select count(*) from public.messages where group_id = g1) = 0);

  -- ── self-escalation ──
  perform pg_temp.login(alice);
  perform pg_temp.denied('member cannot change own role', format('update public.organization_members set role = %L where user_id = %L', 'super_admin', alice));
  perform pg_temp.denied('member cannot grant self a permission', format('insert into public.permission_grants (user_id, permission) values (%L, %L)', alice, 'admin.audit.read'));
  perform pg_temp.denied('member cannot write platform_owners', format('insert into public.platform_owners (user_id) values (%L)', alice));
  perform pg_temp.denied('member cannot call bootstrap', 'select public.bootstrap_platform_owner(''x@example.test'', ''x'')');
  perform pg_temp.denied('member cannot call internal user_has_perm', format('select public.user_has_perm(%L, %L)', mgr, 'tasks.read'));
  perform pg_temp.denied('member cannot read audit log', 'select 1 from public.audit_logs where true having count(*) > 0');
  perform pg_temp.denied('member cannot list members with emails', 'select * from public.admin_list_members()');

  -- ── chat + message-to-task ──
  perform pg_temp.ok('member reads G1 messages', (select count(*) from public.messages where group_id = g1) = 1);
  insert into public.messages (group_id, body, author_id, mentions) values (g1, '  @mgr check this  ', mgr, array[mgr, bob]);
  perform pg_temp.ok('author_id is forced to the caller (no spoofing)',
    exists (select 1 from public.messages where author_id = alice) and (select count(*) from public.messages where author_id = mgr) = 1);
  perform pg_temp.ok('mentions are filtered to group members',
    (select mentions from public.messages where author_id = alice) = array[mgr]);
  insert into public.tasks (title, group_id, source_message_id, assignee_id) values ('From chat', g1, m1, mgr);
  perform pg_temp.ok('message converted to task (group-scoped assign)', (select count(*) from public.tasks where source_message_id = m1) = 2);
  perform pg_temp.denied('cannot assign a G1 task to a non-member', format('insert into public.tasks (title, group_id, assignee_id) values (%L, %L, %L)', 'x', g1, bob));
  perform pg_temp.denied('cannot assign a personal task to others without org-wide tasks.assign', format('insert into public.tasks (title, assignee_id) values (%L, %L)', 'x', mgr));
  perform pg_temp.denied('cannot move a task into an inaccessible group', format('update public.tasks set group_id = %L where id = %L', g2, t_personal));
  perform pg_temp.denied('assignee (not creator/manager) cannot rename a task', format('update public.tasks set title = %L where id = %L', 'renamed', t_review));
  perform pg_temp.allowed('assignee can change status', format('update public.tasks set status = %L where id = %L', 'in_progress', t_review));
  perform pg_temp.denied('cannot jump straight to in_review', format('update public.tasks set status = %L where id = %L', 'in_review', t_review));

  -- ── approvals ──
  perform pg_temp.denied('cannot pick a reviewer without approvals.decide', format('select public.submit_task_for_review(%L, %L)', t_review, frank));
  perform public.submit_task_for_review(t_review, mgr, 'Ready');
  perform pg_temp.ok('submission moves task to in_review', (select status from public.tasks where id = t_review) = 'in_review');
  perform pg_temp.denied('assignee cannot approve own submission', format('select public.decide_task_review(%L, %L)', t_review, 'approved'));
  perform pg_temp.denied('assignee cannot complete directly while in review', format('update public.tasks set status = %L where id = %L', 'completed', t_review));
  perform pg_temp.login(mgr);
  perform pg_temp.ok('reviewer got an approval_requested notification',
    exists (select 1 from public.notifications where type = 'approval_requested' and task_id = t_review));
  perform pg_temp.denied('request changes requires a comment', format('select public.decide_task_review(%L, %L, %L)', t_review, 'changes_requested', ' '));
  perform public.decide_task_review(t_review, 'approved', 'Looks good');
  perform pg_temp.ok('approval completes the task', (select status from public.tasks where id = t_review) = 'completed');
  perform pg_temp.denied('double decision is rejected', format('select public.decide_task_review(%L, %L)', t_review, 'approved'));
  perform pg_temp.ok('review history is recorded', (select count(*) from public.task_reviews where task_id = t_review) = 2);
  perform pg_temp.denied('review history is append-only', format('delete from public.task_reviews where task_id = %L', t_review));

  -- ── permission delegation ──
  perform pg_temp.denied('manager cannot delegate a permission they lack', format('insert into public.permission_grants (user_id, permission) values (%L, %L)', alice, 'admin.audit.read'));
  perform pg_temp.allowed('manager can delegate a permission they hold', format('insert into public.permission_grants (user_id, permission) values (%L, %L)', bob, 'approvals.read'));

  -- ── platform owner protection ──
  perform pg_temp.login(admin2);
  perform pg_temp.denied('super admin cannot deactivate the Platform Owner', format('update public.organization_members set status = %L where user_id = %L', 'deactivated', owner));
  perform pg_temp.denied('super admin cannot demote the Platform Owner', format('update public.organization_members set role = %L where user_id = %L', 'member', owner));
  perform pg_temp.ok('super admin can read audit log', (select count(*) from public.audit_logs) > 0);
  perform pg_temp.ok('super admin cannot read group messages without membership', (select count(*) from public.messages) = 0);
  perform pg_temp.ok('admin_list_members returns emails for admins', (select count(*) from public.admin_list_members() where email like '%@example.test') = 9);
  perform pg_temp.allowed('super admin can activate a pending member', format('update public.organization_members set status = %L where user_id = %L', 'active', dave));

  -- ── notifications don't leak ──
  perform pg_temp.login(bob);
  perform pg_temp.ok('non-member mentioned in G1 got no notification', (select count(*) from public.notifications) = 0);
  perform pg_temp.login(alice);
  perform pg_temp.ok('assignee got an assignment notification', exists (select 1 from public.notifications where type = 'assignment' and task_id = t_group));
  perform pg_temp.denied('cannot rewrite a notification', format('update public.notifications set task_id = %L where recipient_id = %L', t_personal, alice));
  perform pg_temp.allowed('can mark own notifications read', 'update public.notifications set read_at = now() where read_at is null');

  -- ── invitations ──
  perform pg_temp.login(alice);
  perform pg_temp.denied('member cannot invite', format('insert into public.invitations (email) values (%L)', 'new@example.test'));
  perform pg_temp.login(mgr);
  perform pg_temp.denied('manager without invite permission cannot invite', format('insert into public.invitations (email) values (%L)', 'new@example.test'));
  perform pg_temp.login(admin2);
  perform pg_temp.allowed('super admin invites with starter access',
    format('insert into public.invitations (email, role, initial_permissions, initial_group_ids) values (%L, %L, %L, %L)',
           'new@example.test', 'member', array['chat.read', 'tasks.read'], array[g1]));
  perform pg_temp.logout();
  u := gen_random_uuid();
  insert into auth.users (id, email, aud, role) values (u, 'NEW@example.test', 'authenticated', 'authenticated');
  perform pg_temp.ok('invited user becomes active with the invited role',
    (select status from public.organization_members where user_id = u) = 'active');
  perform pg_temp.ok('invited user gets starter grants', (select count(*) from public.permission_grants where user_id = u) = 2);
  perform pg_temp.ok('invited user joins starter groups', exists (select 1 from public.group_members where user_id = u and group_id = g1));
  perform pg_temp.login(u);
  perform public.accept_invitation();
  perform pg_temp.ok('invitee cannot read invitations', (select count(*) from public.invitations) = 0);
  perform pg_temp.login(admin2);
  perform pg_temp.ok('admin sees the accepted invitation', (select status from public.invitations where email = 'new@example.test') = 'accepted');

  -- ── super admin provisioning (server-only) ──
  perform pg_temp.logout();
  sa := gen_random_uuid();
  insert into auth.users (id, email, aud, role) values (sa, 'first.admin@example.test', 'authenticated', 'authenticated');
  insert into public.organization_members (organization_id, user_id, status) values (org, sa, 'pending') on conflict do nothing;
  perform pg_temp.login(sa);
  perform pg_temp.ok('authenticating alone does not make anyone an admin',
    not public.has_perm('admin.members.read') and not public.has_perm('admin.permissions.manage') and public.current_org_id() is null);
  perform pg_temp.denied('authenticated users cannot call provision_org_super_admin',
    format('select public.provision_org_super_admin(%L, null, false, true, %L)', sa, org));
  perform pg_temp.login(alice);
  perform pg_temp.denied('members cannot provision themselves', format('select public.provision_org_super_admin(%L, null, false, true, %L)', alice, org));
  perform pg_temp.logout();
  perform pg_temp.denied('existing membership is not promoted without confirmation',
    format('select public.provision_org_super_admin(%L, null, true, false, %L)', sa, org));
  perform public.provision_org_super_admin(sa, null, true, true, org);
  perform pg_temp.ok('provisioned user is an active super admin',
    (select role || '/' || status from public.organization_members where user_id = sa) = 'super_admin/active');
  perform pg_temp.ok('provisioning does not create a Platform Owner', not public.is_platform_owner(sa));
  perform pg_temp.ok('provisioning is audited', exists (select 1 from public.audit_logs where action = 'super_admin.provision' and entity_id = sa::text));
  perform pg_temp.login(sa);
  perform pg_temp.ok('super admin holds every admin permission',
    public.has_perm('admin.members.invite') and public.has_perm('admin.permissions.manage') and public.has_perm('admin.departments.manage')
    and public.has_perm('admin.groups.manage') and public.has_perm('admin.audit.read'));
  perform pg_temp.ok('super admin is scoped to their organization', public.current_org_id() = org);
  perform pg_temp.ok('super admin sees the forced password change flag', exists (select user_id from public.password_change_required));
  perform pg_temp.denied('password fingerprint is not readable', 'select password_fingerprint from public.password_change_required');
  perform pg_temp.denied('flag cannot be deleted directly', 'delete from public.password_change_required');
  perform pg_temp.ok('flag is not cleared while the password is unchanged', public.complete_password_change() = false);
  perform pg_temp.logout();
  update auth.users set encrypted_password = 'rotated-hash' where id = sa;
  perform pg_temp.login(sa);
  perform pg_temp.ok('flag clears after a real password change', public.complete_password_change() = true);
  perform pg_temp.ok('flag row is gone', not exists (select 1 from public.password_change_required));

  -- ── profile photos (storage + profile path) ──
  perform pg_temp.login(alice);
  perform pg_temp.allowed('member uploads a photo into their own folder',
    format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'avatars', alice || '/photo_abcdef12.jpg'));
  perform pg_temp.denied('member cannot upload into another user''s folder',
    format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'avatars', bob || '/photo_abcdef12.jpg'));
  perform pg_temp.denied('unsafe filenames are rejected',
    format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'avatars', alice || '/../evil.jpg'));
  perform pg_temp.denied('non-image extensions are rejected',
    format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'avatars', alice || '/photo_abcdef12.svg'));
  perform pg_temp.allowed('member points their profile at their own photo',
    format('update public.profiles set avatar_path = %L where id = %L', alice || '/photo_abcdef12.jpg', alice));
  perform pg_temp.denied('profile cannot point at another user''s file',
    format('update public.profiles set avatar_path = %L where id = %L', bob || '/photo_abcdef12.jpg', alice));
  perform pg_temp.denied('member cannot change someone else''s photo',
    format('update public.profiles set avatar_path = null where id = %L', bob));
  perform pg_temp.login(bob);
  -- Storage blocks direct SQL deletes unless this flag is set; it lets us exercise the DELETE policy itself.
  perform set_config('storage.allow_delete_query', 'true', true);
  perform pg_temp.denied('another user cannot delete my photo',
    format('delete from storage.objects where bucket_id = %L and name = %L', 'avatars', alice || '/photo_abcdef12.jpg'));
  perform pg_temp.login(carol);
  perform pg_temp.denied('deactivated user cannot upload',
    format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'avatars', carol || '/photo_abcdef12.jpg'));
  perform pg_temp.login(alice);
  perform pg_temp.allowed('member removes their own photo',
    format('delete from storage.objects where bucket_id = %L and name = %L', 'avatars', alice || '/photo_abcdef12.jpg'));

  -- ── members admin: hierarchy for status changes, departments on invitations ──
  perform pg_temp.logout();
  insert into public.permission_grants (organization_id, user_id, permission) values
    (org, mgr, 'admin.members.deactivate'), (org, mgr, 'admin.members.invite');
  perform pg_temp.login(mgr);
  perform pg_temp.denied('delegated deactivate cannot deactivate a super admin',
    format('update public.organization_members set status = %L where user_id = %L', 'deactivated', admin2));
  perform pg_temp.allowed('delegated deactivate can deactivate a member',
    format('update public.organization_members set status = %L where user_id = %L', 'deactivated', eve));
  perform pg_temp.allowed('delegated deactivate can reactivate a member',
    format('update public.organization_members set status = %L where user_id = %L', 'active', eve));
  perform pg_temp.denied('inviting into a department needs admin.departments.manage',
    format('insert into public.invitations (email, initial_department_ids) values (%L, %L)', 'dept@example.test', array[dept]));
  perform pg_temp.login(admin2);
  perform pg_temp.allowed('super admin can deactivate another super admin',
    format('update public.organization_members set status = %L where user_id = %L', 'deactivated', sa));
  perform pg_temp.allowed('super admin can reactivate another super admin',
    format('update public.organization_members set status = %L where user_id = %L', 'active', sa));
  perform pg_temp.denied('cannot invite into another organization''s department',
    format('insert into public.invitations (email, initial_department_ids) values (%L, %L)', 'dept@example.test', array[gen_random_uuid()]));
  perform pg_temp.allowed('super admin invites into a department',
    format('insert into public.invitations (email, initial_department_ids) values (%L, %L)', 'dept@example.test', array[dept]));
  perform pg_temp.logout();
  u := gen_random_uuid();
  insert into auth.users (id, email, aud, role) values (u, 'dept@example.test', 'authenticated', 'authenticated');
  perform pg_temp.ok('invited user joins starter departments', exists (select 1 from public.department_members where user_id = u and department_id = dept));
  perform pg_temp.ok('department membership grants no group access', not exists (select 1 from public.group_members where user_id = u));

  -- ── chat administration: owner / administrators only ──
  perform pg_temp.logout();
  insert into public.permission_grants (organization_id, user_id, permission) values (org, mgr, 'chat.manage_groups');
  perform pg_temp.login(mgr);
  perform pg_temp.denied('manager with chat.manage_groups cannot create a chat',
    format('insert into public.groups (organization_id, name) values (%L, %L)', org, 'Side chat'));
  perform pg_temp.denied('manager cannot edit a chat description',
    format('update public.groups set description = %L where id = %L', 'new text', g1));
  perform pg_temp.allowed('manager can still archive a chat they manage',
    format('update public.groups set archived_at = now() where id = %L', g1));
  perform pg_temp.allowed('manager can restore it',
    format('update public.groups set archived_at = null where id = %L', g1));
  perform pg_temp.login(admin2);
  perform pg_temp.allowed('administrator creates a chat',
    format('insert into public.groups (organization_id, name) values (%L, %L)', org, 'Leads'));
  perform pg_temp.allowed('administrator edits a chat description',
    format('update public.groups set description = %L where id = %L', 'Floor team', g1));

  -- ── chat export ──
  perform pg_temp.login(alice);
  perform pg_temp.denied('members cannot export chat history', format('select * from public.export_chat_history(%L)', g1));
  perform pg_temp.login(admin2);
  perform pg_temp.denied('administrators cannot export chats they are not in', format('select * from public.export_chat_history(%L)', g1));
  perform pg_temp.logout();
  insert into public.group_members (group_id, user_id) values (g1, admin2);
  perform pg_temp.login(admin2);
  perform pg_temp.ok('administrator exports a chat they belong to', (select count(*) from public.export_chat_history(g1)) >= 1);
  perform pg_temp.ok('chat export is audited', exists (select 1 from public.audit_logs where action = 'groups.export' and entity_id = g1::text));

  -- ── chat attachments ──
  perform pg_temp.login(alice);
  perform pg_temp.allowed('member uploads a file into their chat',
    format('insert into storage.objects (bucket_id, name, owner_id, metadata) values (%L, %L, %L, %L)',
           'chat-files', g1 || '/' || gen_random_uuid() || '/plan.pdf', alice, '{"mimetype":"application/pdf","size":1234}'));
  perform pg_temp.denied('cannot upload into a chat you are not in',
    format('insert into storage.objects (bucket_id, name, owner_id) values (%L, %L, %L)', 'chat-files', g2 || '/' || gen_random_uuid() || '/x.pdf', alice));
  perform pg_temp.denied('unsafe file names are rejected',
    format('insert into storage.objects (bucket_id, name, owner_id) values (%L, %L, %L)', 'chat-files', g1 || '/' || gen_random_uuid() || '/../x.pdf', alice));
  perform pg_temp.allowed('a file can be sent without text',
    format('insert into public.messages (group_id, body, attachment_path, attachment_name, attachment_type, attachment_size) values (%L, %L, %L, %L, %L, %L)',
           g1, '', (select name from storage.objects where bucket_id = 'chat-files' and owner_id = alice::text limit 1), 'plan.pdf', 'text/html', 1));
  perform pg_temp.ok('type and size come from Storage, not the client',
    (select attachment_type || '/' || attachment_size from public.messages where attachment_name = 'plan.pdf') = 'application/pdf/1234');
  perform pg_temp.denied('an empty message without a file is rejected', format('insert into public.messages (group_id, body) values (%L, %L)', g1, ' '));
  perform pg_temp.denied('cannot attach a file that does not exist',
    format('insert into public.messages (group_id, body, attachment_path, attachment_name) values (%L, %L, %L, %L)', g1, 'x', g1 || '/' || gen_random_uuid() || '/ghost.pdf', 'ghost.pdf'));
  perform pg_temp.login(mgr);
  perform pg_temp.denied('cannot send someone else''s upload',
    format('insert into public.messages (group_id, body, attachment_path, attachment_name) values (%L, %L, %L, %L)',
           g1, 'x', (select name from storage.objects where bucket_id = 'chat-files' and owner_id = alice::text limit 1), 'plan.pdf'));
  perform pg_temp.ok('chat members can read the file', (select count(*) from storage.objects where bucket_id = 'chat-files') >= 1);
  perform pg_temp.login(bob);
  perform pg_temp.ok('non-members cannot see chat files', (select count(*) from storage.objects where bucket_id = 'chat-files') = 0);
  perform pg_temp.login(alice);
  perform set_config('storage.allow_delete_query', 'true', true);
  perform pg_temp.denied('a sent attachment cannot be deleted',
    format('delete from storage.objects where bucket_id = %L and owner_id = %L', 'chat-files', alice));

  -- ── presence ──
  perform pg_temp.login(alice);
  perform public.heartbeat('active', 'web');
  perform pg_temp.ok('members cannot read presence', (select count(*) from public.user_presence) = 0);
  perform pg_temp.denied('members cannot open the active-users view', 'select * from public.admin_active_users()');
  perform pg_temp.denied('presence cannot be written directly',
    format('insert into public.user_presence (user_id, organization_id) values (%L, %L)', bob, org));
  perform pg_temp.login(carol);
  perform public.heartbeat('active', 'web');
  perform pg_temp.login(admin2);
  perform pg_temp.ok('administrator sees an active member online',
    (select status from public.admin_active_users() where user_id = alice) = 'online');
  perform pg_temp.ok('deactivated people are never listed', not exists (select 1 from public.admin_active_users() where user_id = carol));
  perform pg_temp.ok('people who never opened Daymark show offline', (select status from public.admin_active_users() where user_id = bob) = 'offline');
  perform pg_temp.login(alice);
  perform public.presence_leave();
  perform pg_temp.login(admin2);
  perform pg_temp.ok('signing out shows offline right away', (select status from public.admin_active_users() where user_id = alice) = 'offline');

  -- ── app lock ──
  perform pg_temp.login(alice);
  perform pg_temp.ok('no PIN until the person creates one', not (public.app_lock_status() ->> 'has_pin')::boolean);
  perform pg_temp.denied('PIN must be 4 digits', 'select public.set_app_lock_pin(''12a4'')');
  perform pg_temp.denied('easy PINs are rejected', 'select public.set_app_lock_pin(''1111'')');
  perform pg_temp.ok('first PIN is set without other proof', (public.set_app_lock_pin('2580') ->> 'ok')::boolean);
  perform pg_temp.denied('members cannot read PIN data', 'select * from public.app_lock');
  perform pg_temp.logout();
  perform pg_temp.ok('PIN stored only as a bcrypt hash',
    (select pin_hash like '_2a_08_%' and length(pin_hash) = 60 and position('2580' in pin_hash) = 0 from public.app_lock where user_id = alice));
  perform pg_temp.login(alice);
  perform pg_temp.ok('correct PIN unlocks', (public.verify_app_lock_pin('2580') ->> 'ok')::boolean);
  perform pg_temp.ok('wrong PIN is refused with tries left', (public.verify_app_lock_pin('1357') ->> 'remaining')::int = 9);
  perform pg_temp.ok('correct PIN resets the count', (public.verify_app_lock_pin('2580') ->> 'ok')::boolean);
  perform pg_temp.ok('count is back to zero', (public.app_lock_status() ->> 'failed_attempts')::int = 0);
  for i in 1..4 loop perform public.verify_app_lock_pin('1357'); end loop;
  perform pg_temp.ok('4 wrong PINs: no wait yet', public.app_lock_status() ->> 'locked_until' is null);
  perform pg_temp.ok('5th wrong PIN starts a wait', public.verify_app_lock_pin('1357') ->> 'locked_until' is not null);
  perform pg_temp.ok('during the wait even the right PIN is refused', public.verify_app_lock_pin('2580') ->> 'reason' = 'wait');
  perform pg_temp.logout();
  update public.app_lock set locked_until = now() - interval '1 second' where user_id = alice; -- the wait passes
  perform pg_temp.login(alice);
  perform pg_temp.ok('changing the PIN needs the right current PIN', public.set_app_lock_pin('8642', '1357') ->> 'reason' = 'wrong');
  perform pg_temp.ok('a wrong current PIN counts as a failed try', (public.app_lock_status() ->> 'failed_attempts')::int = 6);
  perform pg_temp.logout();
  update public.app_lock set failed_attempts = 9, locked_until = null where user_id = alice;
  perform pg_temp.login(alice);
  perform pg_temp.ok('10th wrong PIN disables the PIN', public.verify_app_lock_pin('1357') ->> 'reason' = 'reset_required');
  perform pg_temp.ok('then even the right PIN is refused', public.verify_app_lock_pin('2580') ->> 'reason' = 'reset_required');
  perform pg_temp.ok('an old session cannot set a new PIN', public.set_app_lock_pin('8642', '2580') ->> 'reason' = 'reset_required');
  perform pg_temp.login_fresh(alice, interval '1 hour');
  perform pg_temp.ok('an hour-old sign-in is not fresh', not (public.app_lock_status() ->> 'fresh_session')::boolean);
  perform pg_temp.ok('an hour-old sign-in cannot reset the PIN', public.set_app_lock_pin('8642') ->> 'reason' = 'reset_required');
  perform pg_temp.login_fresh(alice);
  perform pg_temp.ok('a fresh sign-in sets a new PIN', (public.set_app_lock_pin('8642') ->> 'ok')::boolean);
  perform pg_temp.ok('the new PIN works', (public.verify_app_lock_pin('8642') ->> 'ok')::boolean);
  perform pg_temp.login(alice);
  perform public.request_app_lock_reset();
  perform pg_temp.ok('"Forgot PIN" disables the PIN', public.verify_app_lock_pin('8642') ->> 'reason' = 'reset_required');
  perform pg_temp.login(bob);
  perform pg_temp.ok('PIN state is per person', not (public.app_lock_status() ->> 'has_pin')::boolean);
  perform pg_temp.denied('the internal checker cannot be called', format('select public._app_lock_check(%L, %L)', alice, '8642'));
  perform pg_temp.logout();
  insert into public.app_lock_credentials (user_id, credential_id, public_key, rp_id) values (alice, 'cred-a', 'pk', 'localhost');
  insert into public.app_lock_challenges (user_id, kind, challenge, rp_id) values (alice, 'unlock', 'ch', 'localhost');
  perform pg_temp.login(bob);
  perform pg_temp.ok('cannot see other people''s unlock devices', (select count(*) from public.app_lock_credentials) = 0);
  perform pg_temp.denied('cannot remove other people''s unlock devices', 'delete from public.app_lock_credentials');
  perform pg_temp.login(alice);
  perform pg_temp.ok('sees own unlock devices', (select count(*) from public.app_lock_credentials) = 1);
  perform pg_temp.denied('cannot read stored keys or counters', 'select public_key, counter from public.app_lock_credentials');
  perform pg_temp.denied('cannot add an unlock device directly',
    format('insert into public.app_lock_credentials (user_id, credential_id, public_key, rp_id) values (%L, %L, %L, %L)', alice, 'x', 'y', 'localhost'));
  perform pg_temp.denied('cannot read challenges', 'select * from public.app_lock_challenges');
  perform pg_temp.denied('cannot plant a challenge (replay)',
    format('insert into public.app_lock_challenges (user_id, kind, challenge, rp_id) values (%L, %L, %L, %L)', alice, 'unlock', 'x', 'localhost'));
  perform pg_temp.allowed('can remove own unlock device', 'delete from public.app_lock_credentials');
  perform pg_temp.login_anon();
  perform pg_temp.denied('signed-out callers cannot check PINs', 'select public.verify_app_lock_pin(''8642'')');

  -- ── message edit / delete ──
  perform pg_temp.login(alice);
  insert into public.messages (id, group_id, body) values (m_e, g1, 'first text');
  insert into public.messages (id, group_id, body, reply_to_id) values (m_r, g1, 'a reply', m_e);
  insert into public.tasks (id, title, group_id, source_message_id) values (t_src, 'From that message', g1, m_e);
  perform public.edit_message(m_e, 'second text', array[mgr]);
  perform public.edit_message(m_e, 'second text', array[mgr]);
  perform pg_temp.ok('author edits own message: new text, Edited mark, same id and time',
    (select body = 'second text' and edited_at is not null and created_at = now() from public.messages where id = m_e));
  perform pg_temp.denied('author cannot empty a message', format('select public.edit_message(%L, %L)', m_e, '   '));
  perform pg_temp.denied('no direct update of messages', format('update public.messages set body = %L where id = %L', 'x', m_e));
  perform pg_temp.denied('no direct delete of messages', format('delete from public.messages where id = %L', m_e));
  perform pg_temp.denied('members cannot delete, not even their own', format('select public.admin_delete_message(%L)', m_e));
  perform pg_temp.login(mgr);
  perform pg_temp.ok('someone newly mentioned by an edit is told, once',
    (select count(*) from public.notifications where message_id = m_e and type = 'mention') = 1);
  perform pg_temp.denied('cannot edit someone else''s message', format('select public.edit_message(%L, %L)', m_e, 'hacked'));
  perform pg_temp.denied('managers cannot delete messages', format('select public.admin_delete_message(%L)', m_e));
  perform pg_temp.login(bob);
  perform pg_temp.denied('outsiders cannot edit', format('select public.edit_message(%L, %L)', m_e, 'hacked'));
  perform pg_temp.login(owner);
  perform pg_temp.denied('administrators outside the chat cannot delete', format('select public.admin_delete_message(%L)', m_e));
  perform pg_temp.logout();
  update public.messages set created_at = now() - interval '16 minutes' where id = m_e;
  perform pg_temp.login(alice);
  perform pg_temp.denied('cannot edit after 15 minutes (server clock)', format('select public.edit_message(%L, %L)', m_e, 'late'));
  perform pg_temp.login(admin2);
  perform public.admin_delete_message(m_e);
  perform pg_temp.logout();
  perform pg_temp.ok('delete removes the row', not exists (select 1 from public.messages where id = m_e));
  perform pg_temp.ok('a reply survives without its quote', (select reply_to_id is null from public.messages where id = m_r));
  perform pg_temp.ok('a linked task survives without its link', (select source_message_id is null from public.tasks where id = t_src));
  perform pg_temp.ok('notifications about it are gone', not exists (select 1 from public.notifications where message_id = m_e));
  perform pg_temp.ok('delete is audited without the text',
    (select metadata::text not like '%second text%' from public.audit_logs where action = 'messages.delete' and entity_id = m_e::text));
  -- a sent file: unreachable and removable once its message is deleted
  perform pg_temp.login(admin2);
  path := public.admin_delete_message((select id from public.messages where attachment_name = 'plan.pdf' and group_id = g1 limit 1));
  perform pg_temp.login(mgr);
  perform pg_temp.ok('a deleted message''s file can no longer be opened',
    not exists (select 1 from storage.objects where bucket_id = 'chat-files' and name = path));
  perform pg_temp.login(bob);
  perform pg_temp.denied('outsiders cannot remove the file', format('delete from storage.objects where name = %L', path));
  perform pg_temp.login(admin2);
  perform pg_temp.allowed('the administrator can remove the file', format('delete from storage.objects where name = %L', path));
  -- an administrator joining is not audited; adding someone else still is
  perform pg_temp.login(admin2);
  insert into public.group_members (group_id, user_id) values (g2, admin2);
  insert into public.group_members (group_id, user_id) values (g2, frank);
  perform pg_temp.logout();
  perform pg_temp.ok('an administrator joining a chat is not audited',
    not exists (select 1 from public.audit_logs where action = 'group_members.insert' and metadata ->> 'group_id' = g2::text and metadata ->> 'user_id' = admin2::text));
  perform pg_temp.ok('adding someone else is still audited',
    exists (select 1 from public.audit_logs where action = 'group_members.insert' and metadata ->> 'group_id' = g2::text and metadata ->> 'user_id' = frank::text));
  delete from public.group_members where group_id = g2 and user_id in (admin2, frank);

  -- ── several assignees ──
  perform pg_temp.logout();
  insert into public.permission_grants (organization_id, user_id, permission, group_id) values
    (org, frank, 'tasks.read', null), (org, frank, 'tasks.update_assigned', null);
  perform pg_temp.login(alice);
  insert into public.tasks (id, title, group_id, assignee_id, co_assignees) values (t_co, 'Shared work', g1, alice, array[frank]);
  perform pg_temp.login(frank);
  perform pg_temp.ok('a co-assignee sees the task', exists (select 1 from public.tasks where id = t_co));
  perform pg_temp.ok('a co-assignee is told', exists (select 1 from public.notifications where task_id = t_co and type = 'assignment'));
  perform pg_temp.allowed('a co-assignee can change the status', format('update public.tasks set status = %L where id = %L', 'in_progress', t_co));
  perform pg_temp.denied('a co-assignee cannot change the title', format('update public.tasks set title = %L where id = %L', 'x', t_co));
  perform pg_temp.login(alice);
  perform pg_temp.denied('someone without access cannot be added', format('update public.tasks set co_assignees = array[%L]::uuid[] where id = %L', bob, t_co));
  perform pg_temp.login(bob);
  perform pg_temp.denied('assigning others still needs permission',
    format('insert into public.tasks (title, assignee_id, co_assignees) values (%L, %L, array[%L]::uuid[])', 'x', bob, alice));
  perform pg_temp.login(mgr);
  insert into public.tasks (id, title, assignee_id, co_assignees) values (t_co2, 'Private shared', alice, array[eve]);
  insert into public.tasks (title, co_assignees) values ('Lead test', array[alice]);
  perform pg_temp.login(eve);
  perform pg_temp.ok('a co-assignee sees a private task', exists (select 1 from public.tasks where id = t_co2));
  perform pg_temp.logout();
  perform pg_temp.ok('with no lead, the first person leads',
    (select count(*) from public.tasks where title = 'Lead test' and assignee_id = alice and co_assignees = '{}') = 1);
  -- a later change can't fail because someone was deactivated meanwhile
  insert into public.messages (id, group_id, author_id, body) values (m_old, g1, mgr, 'old message');
  insert into public.tasks (id, organization_id, title, created_by, assignee_id, group_id, source_message_id) values (t_old, org, 'Old task', mgr, frank, g1, m_old);
  update public.organization_members set status = 'deactivated' where user_id = frank;
  delete from public.messages where id = m_old;
  perform pg_temp.ok('deleting a message works even if its task''s assignee has left',
    (select source_message_id is null from public.tasks where id = t_old));
  update public.organization_members set status = 'active' where user_id = frank;

  perform pg_temp.login(bob);
  perform pg_temp.denied('a member cannot ask what access someone else has',
    format('select public.task_row_visible_to(%L::uuid, null::public.tasks)', alice));
  perform pg_temp.denied('internal task helpers stay closed', $s$select public.task_people_in_order('{}'::uuid[])$s$);
  perform pg_temp.logout();

  -- ── repeating tasks: the calendar ──
  perform pg_temp.ok('monthly on the 31st uses the last day of February',
    public.task_series_next('monthly', '{}', 31::smallint, '2027-01-31 09:00+00', 'UTC', '2027-01-31 09:00+00') = '2027-02-28 09:00+00');
  perform pg_temp.ok('and goes back to the 31st when the month has one',
    public.task_series_next('monthly', '{}', 31::smallint, '2027-01-31 09:00+00', 'UTC', '2027-02-28 09:00+00') = '2027-03-31 09:00+00');
  perform pg_temp.ok('weekly picks the next chosen weekday',
    public.task_series_next('weekly', array[1, 4]::smallint[], null, '2026-11-02 09:00+00', 'UTC', '2026-11-02 09:00+00') = '2026-11-05 09:00+00');
  perform pg_temp.ok('09:00 stays 09:00 across daylight saving',
    (public.task_series_next('daily', '{}', null, '2027-03-13 09:00 America/New_York', 'America/New_York', '2027-03-13 09:00 America/New_York') at time zone 'America/New_York')::time = '09:00'
    and public.task_series_next('daily', '{}', null, '2027-03-13 09:00 America/New_York', 'America/New_York', '2027-03-13 09:00 America/New_York')
        - '2027-03-13 09:00 America/New_York'::timestamptz = interval '23 hours');

  -- ── repeating tasks: permissions ──
  perform pg_temp.login(frank);
  perform pg_temp.denied('no tasks.create, no series',
    format('select public.create_task_series(%L, %L, %L, %L, %L, %L, %L, %L, %L, now() + interval %L, 60, %L, %L, null, null)',
           'x', '', 'normal', g1, '{}', '{}', 'daily', '{}', null, '1 hour', 'UTC', 'never'));
  perform pg_temp.login(bob);
  perform pg_temp.denied('cannot create in a chat you are not in',
    format('select public.create_task_series(%L, %L, %L, %L, %L, %L, %L, %L, %L, now() + interval %L, 60, %L, %L, null, null)',
           'x', '', 'normal', g1, '{}', '{}', 'daily', '{}', null, '1 hour', 'UTC', 'never'));
  perform pg_temp.denied('cannot assign others without permission',
    format('select public.create_task_series(%L, %L, %L, null, array[%L]::uuid[], %L, %L, %L, %L, now() + interval %L, 60, %L, %L, null, null)',
           'x', '', 'normal', alice, '{}', 'daily', '{}', null, '1 hour', 'UTC', 'never'));
  perform pg_temp.login(alice);
  perform pg_temp.denied('rejects an unknown time zone',
    format('select public.create_task_series(%L, %L, %L, %L, %L, %L, %L, %L, %L, now() + interval %L, 60, %L, %L, null, null)',
           'x', '', 'normal', g1, '{}', '{}', 'daily', '{}', null, '1 hour', 'Mars/Base', 'never'));
  perform pg_temp.denied('rejects a due time before the start',
    format('select public.create_task_series(%L, %L, %L, %L, %L, %L, %L, %L, %L, now() + interval %L, -5, %L, %L, null, null)',
           'x', '', 'normal', g1, '{}', '{}', 'daily', '{}', null, '1 hour', 'UTC', 'never'));
  s_a := ((public.create_task_series('Daily check', 'Do it', 'high', g1, array[alice, frank], array['Step one', 'Step two'], 'daily', '{}', null,
                                     now() + interval '1 hour', 90, 'UTC', 'never', null, null)) ->> 'series_id')::uuid;
  perform pg_temp.ok('a future start creates no task yet', not exists (select 1 from public.tasks where series_id = s_a));
  perform pg_temp.denied('series cannot be written directly', format('update public.task_series set title = %L where id = %L', 'x', s_a));
  perform pg_temp.denied('the scheduler cannot be called by members', 'select public.generate_due_task_occurrences()');
  perform pg_temp.denied('tasks cannot be attached to a series directly', format('update public.tasks set series_id = %L where id = %L', s_a, t_co));
  perform pg_temp.login(frank);
  perform pg_temp.ok('people on a series can see it', exists (select 1 from public.task_series where id = s_a));
  perform pg_temp.denied('they cannot stop it without managing rights', format('select public.stop_task_series(%L)', s_a));
  perform pg_temp.login(bob);
  perform pg_temp.ok('outsiders cannot see it', not exists (select 1 from public.task_series where id = s_a));

  -- ── repeating tasks: generation ──
  perform pg_temp.logout();
  update public.task_series set next_run_at = now() - interval '1 minute' where id = s_a;
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('the scheduler creates the task with the series'' content',
    (select count(*) from public.tasks where series_id = s_a and title = 'Daily check' and priority = 'high' and status = 'todo'
       and assignee_id = alice and co_assignees = array[frank] and due_at = occurrence_at + interval '90 minutes') = 1);
  perform pg_temp.ok('the checklist starts unticked, in order',
    (select array_agg(i.title order by i.position) from public.task_checklist_items i join public.tasks t on t.id = i.task_id where t.series_id = s_a and not i.is_done) = array['Step one', 'Step two']);
  perform pg_temp.ok('the next one is scheduled', (select next_run_at > now() and occurrences = 1 from public.task_series where id = s_a));
  update public.task_series set next_run_at = (select occurrence_at from public.tasks where series_id = s_a) where id = s_a;
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('a retry of the same moment never duplicates', (select count(*) from public.tasks where series_id = s_a) = 1);
  perform pg_temp.ok('a retry does not advance the counter twice',
    (select occurrences = 1 from public.task_series where id = s_a));

  -- Ten daily dates due, the newest already an hour late. Use a real past
  -- start so every next date is derived by the production calendar helper.
  insert into public.task_series (organization_id, created_by, title, frequency, start_at, time_zone,
                                  next_run_at, due_after, checklist)
    select organization_id, created_by, 'Recover daily', 'daily', backlog_start, 'UTC',
           backlog_start, interval '90 minutes', array['Review'] from public.task_series where id = s_a
    returning id into s_backlog;
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('extended downtime leaves an exact continuation point after a bounded batch',
    (select occurrences = 7 and next_run_at = backlog_start + interval '168 hours' from public.task_series where id = s_backlog)
    and (select count(*) from public.tasks where series_id = s_backlog) = 7);
  perform pg_temp.login(alice);
  perform pg_temp.denied('rescheduling cannot erase pending work',
    format('select public.update_task_series(%L, %L, %L, %L, %L, null, %L, %L, null, now(), 90, %L)',
           s_backlog, 'Recover daily', '', 'normal', '{}', 'daily', '{}', 'UTC'));
  perform pg_temp.logout();
  perform public.generate_due_task_occurrences();
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('catch-up creates every date once with its original deadline and checklist',
    (select count(*) = 10 and bool_and(t.due_at = t.occurrence_at + interval '90 minutes')
       from public.tasks t join public.task_checklist_items i on i.task_id = t.id
       where t.series_id = s_backlog and i.title = 'Review' and not i.is_done)
    and not exists (select backlog_start + i * interval '24 hours' from generate_series(0,9) i
                    except select occurrence_at from public.tasks where series_id = s_backlog)
    and (select occurrences = 10 and next_run_at = backlog_start + interval '240 hours'
         from public.task_series where id = s_backlog));
  perform pg_temp.login(alice);
  perform public.update_task_series(s_backlog, 'Recover daily', '', 'normal', '{}', null, 'daily', '{}', null, now(), 90, 'UTC');
  perform pg_temp.logout();
  -- Use distinct dates for the remaining boundary checks.
  update public.task_series set next_run_at = backlog_start - interval '1 hour', start_at = backlog_start - interval '1 hour',
    occurrences = 0, end_type = 'after', end_count = 2 where id = s_backlog;
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('catch-up stops at the occurrence limit',
    (select occurrences = 2 and next_run_at is null from public.task_series where id = s_backlog)
    and (select count(*) from public.tasks where series_id = s_backlog) = 12);
  update public.task_series set next_run_at = backlog_start - interval '2 hours', start_at = backlog_start - interval '2 hours',
    end_type = 'on_date', end_date = ((backlog_start - interval '2 hours') at time zone 'UTC')::date where id = s_backlog;
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('catch-up includes the last local date and stops there',
    (select occurrences = 3 and next_run_at is null from public.task_series where id = s_backlog)
    and (select count(*) from public.tasks where series_id = s_backlog) = 13);
  -- Force the calendar calculation to fail after the first insert.
  update public.task_series set time_zone = 'Invalid/Zone', end_type = 'after', end_count = 4,
    next_run_at = backlog_start - interval '3 hours' where id = s_backlog;
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('a failed batch leaves both the cursor and task rows untouched',
    (select occurrences = 3 and next_run_at = backlog_start - interval '3 hours' and last_error is not null
       from public.task_series where id = s_backlog)
    and (select count(*) from public.tasks where series_id = s_backlog) = 13);
  update public.task_series set time_zone = 'UTC' where id = s_backlog;
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('the next successful run recovers the failed date once and clears the error',
    (select occurrences = 4 and next_run_at is null and last_error is null from public.task_series where id = s_backlog)
    and (select count(*) from public.tasks where series_id = s_backlog) = 14);
  perform pg_temp.login(alice);
  perform pg_temp.allowed('a task from a series can be completed on its own',
    format('update public.tasks set status = %L where series_id = %L', 'completed', s_a));
  perform public.update_task_series(s_a, 'Renamed', 'New', 'low', array[alice]);
  perform pg_temp.logout();
  perform pg_temp.ok('this-and-future changes the series', (select title = 'Renamed' and co_assignees = '{}' from public.task_series where id = s_a));
  perform pg_temp.ok('tasks already created stay as they are', (select count(*) from public.tasks where series_id = s_a and title = 'Daily check') = 1);
  update public.task_series set next_run_at = now() - interval '2 minutes', assignee_id = frank, co_assignees = array[alice, mgr] where id = s_a;
  update public.organization_members set status = 'deactivated' where user_id = frank;
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('if the lead left, the others continue on the new task',
    (select count(*) from public.tasks where series_id = s_a and title = 'Renamed' and assignee_id = alice and co_assignees = array[mgr]) = 1);
  update public.organization_members set status = 'active' where user_id = frank;
  update public.organization_members set status = 'deactivated' where user_id = alice;
  update public.task_series set next_run_at = now() - interval '3 minutes', assignee_id = mgr, co_assignees = '{}' where id = s_a;
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('if the creator lost access, the series keeps going',
    (select count(*) from public.tasks where series_id = s_a and title = 'Renamed' and assignee_id = mgr) >= 1);
  update public.organization_members set status = 'active' where user_id = alice;
  perform pg_temp.login(alice);
  perform pg_temp.ok('the creator is told when someone has left, once',
    (select count(*) from public.notifications where type = 'series_notice') = 1);
  perform public.stop_task_series(s_a);
  perform pg_temp.logout();
  perform pg_temp.ok('stop ends future tasks', (select next_run_at is null and stopped_at is not null from public.task_series where id = s_a));
  update public.task_series set end_type = 'after', end_count = 1, occurrences = 0, next_run_at = now() - interval '4 minutes', stopped_at = null where id = s_a;
  perform public.generate_due_task_occurrences();
  perform pg_temp.ok('"after N times" finishes the series', (select next_run_at is null and occurrences = 1 from public.task_series where id = s_a));

  -- ── offline mode ──
  perform pg_temp.login(alice);
  perform pg_temp.denied('members cannot go offline', 'select public.set_offline_mode(true)');
  perform pg_temp.denied('availability cannot be written directly',
    format('insert into public.user_availability (user_id, organization_id, offline_since) values (%L, %L, now())', alice, org));
  perform pg_temp.login(mgr);
  perform pg_temp.denied('managers cannot go offline', 'select public.set_offline_mode(true)');
  perform pg_temp.login(admin2);
  perform public.heartbeat('active', 'web');
  perform public.set_offline_mode(true);
  perform public.heartbeat('active', 'web');
  perform pg_temp.logout();
  -- now() is frozen in this transaction: put the switch a minute back so "new" means after it.
  update public.user_availability set offline_since = now() - interval '1 minute' where user_id = admin2;
  perform pg_temp.login(owner);
  perform pg_temp.ok('an offline administrator shows offline, even while the app beats',
    (select status from public.admin_active_users() where user_id = admin2) = 'offline');
  -- someone writes in a chat admin2 belongs to, and mentions them
  perform pg_temp.login(mgr);
  insert into public.messages (id, group_id, body, mentions) values (m_held, g1, 'while you were away', array[admin2]);
  perform pg_temp.ok('everyone else chats normally', exists (select 1 from public.messages where id = m_held));
  perform pg_temp.login(admin2);
  perform pg_temp.ok('new messages stay hidden', not exists (select 1 from public.messages where id = m_held));
  perform pg_temp.ok('hidden messages don''t show in the chat list',
    (select coalesce(last_message_body, '') <> 'while you were away' and not has_mention from public.list_my_groups() where id = g1));
  perform pg_temp.ok('the notification is held', not exists (select 1 from public.notifications where message_id = m_held));
  perform pg_temp.ok('and it is counted',
    (public.my_availability() ->> 'held_notifications')::int = 1 and (public.my_availability() ->> 'held_messages')::int >= 1);
  perform pg_temp.denied('a held notification cannot be touched', format('update public.notifications set read_at = now() where message_id = %L', m_held));
  insert into public.messages (id, group_id, body) values (m_own, g1, 'still able to send');
  perform pg_temp.ok('you can still send, and see what you send', exists (select 1 from public.messages where id = m_own));
  insert into public.group_reads (group_id, user_id, last_read_at) values (g1, admin2, now())
    on conflict (group_id, user_id) do update set last_read_at = excluded.last_read_at;
  perform pg_temp.login(frank);
  perform pg_temp.denied('nobody else can end it for you', 'select public.set_offline_mode(false)');
  perform pg_temp.login(admin2);
  perform public.set_offline_mode(false);
  perform public.set_offline_mode(false);
  perform pg_temp.ok('coming back delivers the message', exists (select 1 from public.messages where id = m_held));
  perform pg_temp.ok('and the notification, once', (select count(*) from public.notifications where message_id = m_held) = 1);
  perform pg_temp.ok('opening the chat while offline didn''t mark them read', (select unread_count >= 1 and has_mention from public.list_my_groups() where id = g1));
  perform public.heartbeat('active', 'web');
  perform pg_temp.login(owner);
  perform pg_temp.ok('presence follows real activity again', (select status from public.admin_active_users() where user_id = admin2) = 'online');
  -- losing access ends it, and nothing stays hidden
  perform pg_temp.login(admin2);
  perform public.set_offline_mode(true);
  perform pg_temp.logout();
  update public.user_availability set offline_since = now() - interval '1 minute' where user_id = admin2;
  update public.organization_members set role = 'member' where user_id = admin2;
  perform pg_temp.ok('losing the administrator role ends offline mode', (select offline_since is null from public.user_availability where user_id = admin2));
  update public.organization_members set role = 'super_admin' where user_id = admin2;

  -- ── chat backup and restore ──
  perform pg_temp.login(alice);
  perform pg_temp.denied('members cannot back up', 'select public.chat_backup_begin()');
  perform pg_temp.denied('members cannot start a restore', format('select public.chat_restore_begin(%L, %L)', '{}', 'x'));
  perform pg_temp.denied('backup tables are closed', 'select * from public.chat_backups');
  perform pg_temp.denied('restore tables are closed', 'select * from public.chat_restores');
  perform pg_temp.denied('the signing function is closed', format('select public.chat_backup_sign(%L)', 'x'));
  perform pg_temp.login(owner); -- owner is in neither chat: a backup still covers all of them
  bk := public.chat_backup_begin();
  perform pg_temp.ok('a backup covers every chat in the workspace', (select count(*) from jsonb_array_elements_text(bk -> 'chats') c where c::uuid in (g1, g2)) = 2);
  perform pg_temp.ok('and only this workspace', not exists (select 1 from jsonb_array_elements_text(bk -> 'chats') c join public.groups x on x.id = c::uuid where x.organization_id <> org));
  bk_chat := public.chat_backup_chat((bk ->> 'backup_id')::uuid, g1);
  perform pg_temp.ok('a chat comes with a checksum of its exact text',
    bk_chat ->> 'sha256' = encode(extensions.digest(convert_to(bk_chat ->> 'json', 'UTF8'), 'sha256'), 'hex'));
  perform pg_temp.ok('messages stay in their timeline', (select bool_and(a <= b) from (
      select (x ->> 'created_at')::timestamptz a, lead((x ->> 'created_at')::timestamptz) over (order by o) b
      from jsonb_array_elements((bk_chat ->> 'json')::jsonb -> 'messages') with ordinality t(x, o)) s where b is not null) is not false);
  bk2 := public.chat_backup_chat((bk ->> 'backup_id')::uuid, g2);
  perform pg_temp.ok('while its backup is open an administrator can read that chat''s files (only then)', public.has_open_chat_backup());
  perform pg_temp.ok('the backup is audited', exists (select 1 from public.audit_logs where action = 'chats.backup' and entity_id = bk ->> 'backup_id'));
  fin := public.chat_backup_finish((bk ->> 'backup_id')::uuid, '[]');
  perform pg_temp.ok('closing the backup closes file access', not public.has_open_chat_backup());
  perform pg_temp.denied('a closed backup cannot continue', format('select public.chat_backup_chat(%L, %L)', bk ->> 'backup_id', g1));
  perform pg_temp.ok('the contents list has version, workspace, counts and checksums',
    (fin ->> 'manifest')::jsonb @> jsonb_build_object('format', 'daymark-chat-backup', 'version', 1, 'organization_id', org)
    and jsonb_array_length((fin ->> 'manifest')::jsonb -> 'chats') = 2);
  perform pg_temp.login(admin2);
  perform pg_temp.denied('someone else''s open backup cannot be used', format('select public.chat_backup_finish(%L, %L)', bk ->> 'backup_id', '[]'));
  -- a message disappears; another is added after the backup
  perform pg_temp.logout();
  select id, created_at into m_lost, t_lost from public.messages where group_id = g1 and id <> m_r and id = any (
    select (x ->> 'id')::uuid from jsonb_array_elements((bk_chat ->> 'json')::jsonb -> 'messages') x where x ->> 'attachment_path' is null) order by created_at limit 1;
  delete from public.messages where id = m_lost;
  insert into public.messages (id, group_id, author_id, body) values (m_new, g1, mgr, 'written after the backup');
  update public.messages set body = 'changed after the backup' where id = m_r;
  perform pg_temp.login(admin2);
  perform pg_temp.denied('a changed contents list is refused', format('select public.chat_restore_begin(%L, %L)', (fin ->> 'manifest') || ' ', fin ->> 'signature'));
  perform pg_temp.denied('a forged signature is refused', format('select public.chat_restore_begin(%L, %L)', fin ->> 'manifest', repeat('0', 64)));
  rs := public.chat_restore_begin(fin ->> 'manifest', fin ->> 'signature');
  perform pg_temp.denied('a changed chat file is refused', format('select public.chat_restore_stage(%L, %L, %L)', rs, g1, (bk_chat ->> 'json') || ' '));
  perform public.chat_restore_stage(rs, g1, bk_chat ->> 'json');
  perform pg_temp.denied('preview needs every chat', format('select public.chat_restore_preview(%L)', rs));
  perform public.chat_restore_stage(rs, g2, bk2 ->> 'json');
  pv := public.chat_restore_preview(rs);
  perform pg_temp.ok('the preview counts what is missing', (pv ->> 'to_add')::int = 1);
  perform pg_temp.ok('and changes nothing', not exists (select 1 from public.messages where id = m_lost));
  perform pg_temp.denied('apply needs the typed confirmation', format('select public.chat_restore_apply(%L, %L)', rs, 'yes'));
  perform pg_temp.login(owner);
  perform pg_temp.denied('someone else''s restore cannot be applied', format('select public.chat_restore_apply(%L, %L)', rs, 'RESTORE'));
  perform pg_temp.login(admin2);
  perform public.chat_restore_apply(rs, 'RESTORE');
  perform pg_temp.logout();
  perform pg_temp.ok('the missing message is back, at its original time and author',
    (select created_at = t_lost and restore_id = rs from public.messages where id = m_lost));
  perform pg_temp.ok('newer messages are untouched', exists (select 1 from public.messages where id = m_new and restore_id is null));
  perform pg_temp.ok('existing messages are not overwritten', (select body = 'changed after the backup' and restore_id is null from public.messages where id = m_r));
  perform pg_temp.ok('nobody is notified again', not exists (select 1 from public.notifications where message_id = m_lost));
  perform pg_temp.ok('the restore is audited', exists (select 1 from public.audit_logs where action = 'chats.restore' and entity_id = rs::text));
  perform pg_temp.login(admin2);
  perform pg_temp.denied('a backup cannot be restored twice', format('select public.chat_restore_begin(%L, %L)', fin ->> 'manifest', fin ->> 'signature'));
  perform pg_temp.login(alice);
  perform pg_temp.denied('members cannot undo a restore', format('select public.chat_restore_undo(%L)', rs));
  perform pg_temp.login(admin2);
  perform public.chat_restore_undo(rs);
  perform pg_temp.logout();
  perform pg_temp.ok('undo takes only that restore back out',
    not exists (select 1 from public.messages where id = m_lost) and exists (select 1 from public.messages where id = m_new));
  -- a whole chat that's gone comes back with active members only; the workspace check holds
  delete from public.groups where id = g2;
  perform pg_temp.login(admin2);
  rs := public.chat_restore_begin(fin ->> 'manifest', fin ->> 'signature');
  perform public.chat_restore_stage(rs, g1, bk_chat ->> 'json');
  perform public.chat_restore_stage(rs, g2, bk2 ->> 'json');
  perform pg_temp.ok('the preview marks a missing chat as new',
    exists (select 1 from jsonb_array_elements(public.chat_restore_preview(rs) -> 'chats') c where (c ->> 'id')::uuid = g2 and (c ->> 'is_new')::boolean));
  perform public.chat_restore_apply(rs, 'RESTORE');
  perform pg_temp.logout();
  perform pg_temp.ok('a missing chat comes back', exists (select 1 from public.groups where id = g2 and restore_id = rs));
  perform pg_temp.ok('with its active members', exists (select 1 from public.group_members where group_id = g2 and user_id = bob));
  insert into public.organizations (id, name) values (org2, 'Other workspace');
  update public.organization_members set organization_id = org2 where user_id = eve;
  update public.organization_members set role = 'super_admin' where user_id = eve;
  perform pg_temp.login(eve);
  perform pg_temp.denied('another workspace''s backup is refused', format('select public.chat_restore_begin(%L, %L)', fin ->> 'manifest', fin ->> 'signature'));
  perform pg_temp.logout();
  update public.organization_members set organization_id = org, role = 'member' where user_id = eve;

  -- ── owner and administrators: view every task, change nothing ──
  perform pg_temp.logout();
  insert into public.tasks (id, organization_id, title, created_by, assignee_id) values (t_over, org, 'Private to Alice', alice, alice);
  insert into public.groups (id, organization_id, name) values (g_over, org, 'A chat admins have not joined');
  insert into public.group_members (group_id, user_id) values (g_over, alice), (g_over, mgr);
  insert into public.messages (group_id, author_id, body) values (g_over, mgr, 'Only members read this');
  insert into public.tasks (id, organization_id, title, created_by, assignee_id, group_id) values (t_over_g, org, 'In a chat admin2 is not in', mgr, alice, g_over);
  insert into public.task_checklist_items (task_id, title, created_by) values (t_over, 'Private step', alice);
  insert into public.task_comments (task_id, author_id, body) values (t_over, alice, 'Private comment');
  insert into public.organizations (id, name) values (org3, 'Another workspace');
  insert into public.tasks (id, organization_id, title, created_by) values (t_other_org, org3, 'Another workspace task', alice);
  perform pg_temp.login(admin2);
  perform pg_temp.ok('an administrator can view a private task', exists (select 1 from public.tasks where id = t_over));
  perform pg_temp.ok('and a task in a chat they are not in', exists (select 1 from public.tasks where id = t_over_g));
  perform pg_temp.ok('with its checklist', exists (select 1 from public.task_checklist_items where task_id = t_over));
  perform pg_temp.ok('and its comments', exists (select 1 from public.task_comments where task_id = t_over));
  perform pg_temp.ok('and can tell it is view-only', public.can_view_task(t_over) and not public.can_read_task(t_over));
  perform pg_temp.ok('viewing does not reveal the chat''s messages',
    not exists (select 1 from public.messages where group_id = g_over));
  perform pg_temp.denied('an administrator cannot edit it', format('update public.tasks set title = %L where id = %L', 'changed', t_over));
  perform pg_temp.denied('or change its status', format('update public.tasks set status = %L where id = %L', 'completed', t_over));
  perform pg_temp.denied('or delete it', format('delete from public.tasks where id = %L', t_over));
  perform pg_temp.denied('or comment on it', format('insert into public.task_comments (task_id, author_id, body) values (%L, %L, %L)', t_over, admin2, 'x'));
  perform pg_temp.denied('or add to its checklist', format('insert into public.task_checklist_items (task_id, title) values (%L, %L)', t_over, 'x'));
  perform pg_temp.denied('or tick its checklist', format('update public.task_checklist_items set is_done = true where task_id = %L', t_over));
  perform pg_temp.denied('or remove from its checklist', format('delete from public.task_checklist_items where task_id = %L', t_over));
  perform pg_temp.denied('or ask for approval on it', format('select public.submit_task_for_review(%L, %L, %L)', t_over, mgr, ''));
  perform pg_temp.denied('or edit a task in a chat they are not in', format('update public.tasks set title = %L where id = %L', 'changed', t_over_g));
  perform pg_temp.denied('or delete it either', format('delete from public.tasks where id = %L', t_over_g));
  perform pg_temp.ok('nothing was changed', (select title = 'Private to Alice' and status = 'todo' from public.tasks where id = t_over));
  perform pg_temp.ok('another workspace stays hidden', not exists (select 1 from public.tasks where id = t_other_org) and not public.can_view_task(t_other_org));
  perform pg_temp.login(owner);
  perform pg_temp.ok('the workspace owner can view it too', exists (select 1 from public.tasks where id = t_over));
  perform pg_temp.denied('and cannot change it', format('update public.tasks set title = %L where id = %L', 'changed', t_over));
  perform pg_temp.login(mgr);
  perform pg_temp.ok('a manager with wide permissions gains nothing', not exists (select 1 from public.tasks where id = t_over) and not public.can_view_task(t_over));
  perform pg_temp.login(bob);
  perform pg_temp.ok('a member gains nothing', not exists (select 1 from public.tasks where id = t_over) and not public.can_view_task(t_over));
  perform pg_temp.ok('nor sees its checklist or comments',
    not exists (select 1 from public.task_checklist_items where task_id = t_over) and not exists (select 1 from public.task_comments where task_id = t_over));
  perform pg_temp.login_anon();
  perform pg_temp.denied('signed-out callers cannot ask', format('select public.can_view_task(%L)', t_over));
  perform pg_temp.logout();
  update public.organization_members set status = 'deactivated' where user_id = admin2;
  perform pg_temp.login(admin2);
  perform pg_temp.ok('a deactivated administrator sees nothing', not exists (select 1 from public.tasks where id = t_over));
  perform pg_temp.logout();
  update public.organization_members set status = 'active' where user_id = admin2;
  perform pg_temp.login(alice);
  perform pg_temp.allowed('the person on the task can still change it', format('update public.tasks set status = %L where id = %L', 'in_progress', t_over));

  -- ── push notifications: who can turn it on, and what can be registered ──
  perform pg_temp.logout();
  select s.decrypted_secret into push_secret from vault.decrypted_secrets s where s.name = 'push_wake_secret';
  perform pg_temp.ok('the wake secret exists', coalesce(length(push_secret), 0) >= 32);
  insert into public.group_members (group_id, user_id) values (g1, admin2), (g1, eve) on conflict do nothing;
  update public.profiles set display_name = 'Push Secret Name' where id = mgr;
  update public.organization_members set status = 'pending' where user_id = dave;
  perform pg_temp.login_anon();
  perform pg_temp.denied('anon cannot turn on push', format('select public.register_push_subscription(%L, %L, %L)', ep_a, k_p, k_a));
  perform pg_temp.denied('anon cannot make web requests from the database', 'select net.http_post(''https://example.test'')');
  perform pg_temp.login(carol);
  perform pg_temp.denied('a deactivated person cannot turn on push', format('select public.register_push_subscription(%L, %L, %L)', ep_a, k_p, k_a));
  perform public.unregister_push_subscription();
  perform pg_temp.ok('but can still sign out cleanly', true);
  perform pg_temp.login(dave);
  perform pg_temp.denied('a pending person cannot turn on push', format('select public.register_push_subscription(%L, %L, %L)', ep_a, k_p, k_a));
  perform pg_temp.login(alice);
  foreach bad_ep in array array['https://evil.example.test/hook', 'http://fcm.googleapis.com/fcm/send/x', 'https://fcm.googleapis.com.evil.test/x',
                                'https://fcm.googleapis.com@evil.test/x', 'https://evil.test/https://fcm.googleapis.com/x', 'https://169.254.169.254/latest',
                                'https://fcm.googleapis.com/', 'https://fcm.googleapis.com/a b'] loop
    perform pg_temp.denied('the sender only ever calls real push services: ' || bad_ep, format('select public.register_push_subscription(%L, %L, %L)', bad_ep, k_p, k_a));
  end loop;
  perform pg_temp.denied('malformed encryption keys are refused', format('select public.register_push_subscription(%L, %L, %L)', ep_a, 'short', k_a));
  perform pg_temp.denied('a malformed auth secret is refused', format('select public.register_push_subscription(%L, %L, %L)', ep_a, k_p, 'short'));
  foreach bad_ep in array array['https://fcm.googleapis.com/wp/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x',
                                'https://wns2-par02p.notify.windows.com/w/?token=x'] loop
    perform public.register_push_subscription(bad_ep, k_p, k_a);
  end loop;
  perform public.unregister_push_subscription();
  perform pg_temp.ok('Chrome, Firefox, Safari and Edge push services are accepted', true);
  perform public.register_push_subscription(ep_a, k_p, k_a);
  perform pg_temp.denied('subscriptions cannot be read by the app', 'select * from public.push_subscriptions');
  perform pg_temp.denied('subscriptions cannot be changed directly', format('update public.push_subscriptions set user_id = %L', bob));
  perform pg_temp.denied('subscriptions cannot be added directly',
    format('insert into public.push_subscriptions (endpoint, user_id, organization_id, p256dh, auth) values (%L, %L, %L, %L, %L)', ep_b, bob, org, k_p, k_a));
  perform pg_temp.denied('the push queue is closed', 'select * from public.push_queue');
  perform pg_temp.denied('the app cannot claim pushes', format('select * from public.push_claim(%L)', 'x'));
  perform pg_temp.denied('the app cannot settle pushes', 'select public.push_settle(''{}'', ''{}'')');
  perform pg_temp.denied('the app cannot wake the sender', 'select public.push_wake()');
  perform pg_temp.denied('the app cannot run the sweep', 'select public.push_sweep()');
  perform pg_temp.denied('the app cannot run the deadline scheduler', 'select public.generate_deadline_notifications()');
  perform pg_temp.denied('the app cannot make web requests from the database', 'select net.http_post(''https://example.test'')');
  perform pg_temp.denied('the app cannot read waiting web requests', 'select * from net.http_request_queue');
  perform pg_temp.login(bob);
  perform public.register_push_subscription(ep_a, k_p, k_a);
  perform pg_temp.logout();
  perform pg_temp.ok('signing in on a shared browser moves the subscription', (select user_id from public.push_subscriptions where endpoint = ep_a) = bob);
  perform pg_temp.login(alice);
  perform public.register_push_subscription(ep_a, k_p, k_a);
  perform pg_temp.login(bob);
  perform public.unregister_push_subscription(ep_a);
  perform public.register_push_subscription(ep_b, k_p, k_a);
  perform pg_temp.logout();
  perform pg_temp.ok('nobody can remove someone else''s subscription', (select user_id from public.push_subscriptions where endpoint = ep_a) = alice);
  perform pg_temp.login(alice);
  perform public.register_push_subscription(ep_a2, k_p, k_a);
  perform public.unregister_push_subscription(ep_a2);
  perform pg_temp.logout();
  perform pg_temp.ok('removing one browser leaves the other', (select count(*) from public.push_subscriptions where user_id = alice) = 1);
  perform pg_temp.login(alice);
  perform public.register_push_subscription(ep_a2, k_p, k_a);
  perform public.unregister_push_subscription();
  perform pg_temp.logout();
  perform pg_temp.ok('signing out everywhere removes all of mine', (select count(*) from public.push_subscriptions where user_id = alice) = 0);
  perform pg_temp.ok('and nobody else''s', (select count(*) from public.push_subscriptions where user_id = bob) = 1);
  perform pg_temp.login(alice);
  perform public.register_push_subscription(ep_a, k_p, k_a);
  perform pg_temp.logout();
  update public.organization_members set status = 'deactivated' where user_id = alice;
  perform pg_temp.ok('deactivating removes subscriptions', (select count(*) from public.push_subscriptions where user_id = alice) = 0);
  update public.organization_members set status = 'active' where user_id = alice;
  perform pg_temp.ok('reactivating does not bring them back', (select count(*) from public.push_subscriptions where user_id = alice) = 0);
  perform pg_temp.login(eve);
  perform public.register_push_subscription('https://fcm.googleapis.com/fcm/send/eve', k_p, k_a);
  perform pg_temp.logout();
  delete from public.organization_members where user_id = eve;
  perform pg_temp.ok('removing the membership removes subscriptions', (select count(*) from public.push_subscriptions where user_id = eve) = 0);
  insert into public.organization_members (organization_id, user_id, status) values (org, eve, 'active');

  -- ── push notifications: chat messages ──
  delete from public.push_queue;
  foreach u in array array[alice, frank, mgr, admin2] loop
    perform pg_temp.login(u);
    perform public.register_push_subscription(case u when alice then ep_a when frank then ep_f when mgr then ep_m else ep_s end, k_p, k_a);
  end loop;
  m_p := pg_temp.say(mgr, g1, 'push-secret-body');
  perform pg_temp.ok('every chat message queues a push for people in the chat', exists (select 1 from public.push_queue q where q.recipient_id = alice and q.message_id = m_p and q.type = 'message'));
  perform pg_temp.ok('the sender is not pushed', not exists (select 1 from public.push_queue q where q.recipient_id = mgr));
  perform pg_temp.ok('someone without push queues nothing', not exists (select 1 from public.push_queue q where q.recipient_id = eve));
  perform pg_temp.ok('someone outside the chat queues nothing', not exists (select 1 from public.push_queue q where q.recipient_id = bob));
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('it goes to their browser with fixed text and a link',
    exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a and c.p256dh = k_p and c.auth = k_a and c.body = 'New message in a chat'
            and c.url = format('/chats/%s?message=%s', g1, m_p) and c.tag = 'chat:' || g1));
  perform pg_temp.ok('a chat member who may not read it is not pushed', not exists (select 1 from pg_temp.claimed c where c.endpoint = ep_f));
  perform pg_temp.ok('a claimed push carries nothing private',
    not exists (select 1 from pg_temp.claimed c where to_jsonb(c)::text ~* 'push.secret|production floor'));
  perform public.push_settle(array(select c.queue_id from pg_temp.claimed c), '{}');
  perform pg_temp.ok('settling empties the queue', not exists (select 1 from public.push_queue));
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('nothing is sent twice', not exists (select 1 from pg_temp.claimed));

  m_p := pg_temp.say(mgr, g1, 'push-secret-body', array[alice]);
  select n.id into n_id from public.notifications n where n.message_id = m_p and n.recipient_id = alice;
  perform pg_temp.ok('a mention queues one push, not two', (select count(*) from public.push_queue q where q.recipient_id = alice) = 1
    and (select q.type from public.push_queue q where q.recipient_id = alice) = 'mention');
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('a mention says so and opens through the notification',
    exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a and c.body = 'You were mentioned in a chat' and c.url = '/notifications?open=' || n_id and c.tag = n_id::text));
  perform pg_temp.ok('a mention carries nothing private', not exists (select 1 from pg_temp.claimed c where to_jsonb(c)::text ~* 'push.secret|production floor'));
  delete from public.push_queue;
  m_a := pg_temp.say(alice, g1, 'first');
  delete from public.push_queue;
  m_p := pg_temp.say(mgr, g1, 'answer', '{}', m_a);
  perform pg_temp.ok('a reply queues one push, not two', (select count(*) from public.push_queue q where q.recipient_id = alice) = 1
    and (select q.type from public.push_queue q where q.recipient_id = alice) = 'reply');
  delete from public.push_queue;

  perform pg_temp.set_prefs(alice, '{"mention": false}');
  m_p := pg_temp.say(mgr, g1, 'hello', array[alice]);
  perform pg_temp.ok('with mentions off, that message still counts as a chat message',
    (select q.type from public.push_queue q where q.recipient_id = alice) = 'message');
  delete from public.push_queue;
  perform pg_temp.set_prefs(alice, '{"message": false}');
  m_p := pg_temp.say(mgr, g1, 'hello');
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('turning off chat messages stops those pushes', not exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a));
  perform pg_temp.ok('and leaves nothing behind', not exists (select 1 from public.push_queue q where q.recipient_id = alice));
  delete from public.push_queue;
  m_p := pg_temp.say(mgr, g1, 'hello', array[alice]);
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('mentions still push with chat messages off', exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a and c.body = 'You were mentioned in a chat'));
  delete from public.push_queue;
  perform pg_temp.set_prefs(alice, '{"message": "nonsense"}');
  m_p := pg_temp.say(mgr, g1, 'hello');
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('a nonsense preference breaks nothing', exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a));
  delete from public.push_queue;
  perform pg_temp.set_prefs(alice, '{}');

  q_id := gen_random_uuid();
  insert into public.chat_restores (id, backup_id, organization_id, manifest) values (q_id, gen_random_uuid(), org, '{}');
  insert into public.messages (group_id, author_id, body, restore_id) values (g1, mgr, 'old', q_id);
  perform pg_temp.ok('a restored message queues nothing', not exists (select 1 from public.push_queue));

  -- ── push notifications: Do not disturb ──
  perform pg_temp.login(admin2);
  perform public.set_offline_mode(true);
  perform pg_temp.logout();
  update public.user_availability set offline_since = now() - interval '1 minute' where user_id = admin2;
  m_p := pg_temp.say(mgr, g1, 'while away', array[admin2]);
  perform pg_temp.ok('a held notification queues nothing', not exists (select 1 from public.push_queue q where q.recipient_id = admin2 and q.notification_id is not null));
  perform pg_temp.say(mgr, g1, 'still away');
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('nothing is sent during Do not disturb', not exists (select 1 from pg_temp.claimed c where c.endpoint = ep_s));
  perform pg_temp.ok('and nothing waits for later', not exists (select 1 from public.push_queue q where q.recipient_id = admin2));
  delete from public.push_queue;
  perform pg_temp.login(admin2);
  perform public.set_offline_mode(false);
  perform pg_temp.ok('coming back delivers the notification in the app, once', (select count(*) from public.notifications where message_id = m_p) = 1);
  perform pg_temp.logout();
  perform pg_temp.ok('coming back sends no pushes', not exists (select 1 from public.push_queue));
  m_p := pg_temp.say(mgr, g1, 'just before', array[admin2]);
  perform pg_temp.ok('a mention queues while they are available', exists (select 1 from public.push_queue q where q.recipient_id = admin2));
  perform pg_temp.login(admin2);
  perform public.set_offline_mode(true);
  perform pg_temp.logout();
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('switching Do not disturb on stops a push already waiting', not exists (select 1 from pg_temp.claimed c where c.endpoint = ep_s));
  delete from public.push_queue;
  update public.organization_members set role = 'member' where user_id = admin2;
  perform pg_temp.ok('losing the administrator role releases without any pushes', not exists (select 1 from public.push_queue));
  update public.organization_members set role = 'super_admin' where user_id = admin2;

  -- ── push notifications: checked again just before sending ──
  m_p := pg_temp.say(mgr, g1, 'hello');
  delete from public.group_members where group_id = g1 and user_id = alice;
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('removed from the chat before sending: no push', not exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a));
  perform pg_temp.ok('removed from the chat: nothing left waiting', not exists (select 1 from public.push_queue q where q.recipient_id = alice));
  insert into public.group_members (group_id, user_id) values (g1, alice);
  delete from public.push_queue;
  t_p := gen_random_uuid();
  insert into public.tasks (id, organization_id, title, created_by, assignee_id, group_id) values (t_p, org, 'push-secret-title', mgr, alice, g1);
  perform pg_temp.ok('an assignment queues a push', exists (select 1 from public.push_queue q where q.recipient_id = alice and q.type = 'assignment'));
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('an assignment says so with no title',
    exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a and c.body = 'You have a new task')
    and not exists (select 1 from pg_temp.claimed c where to_jsonb(c)::text ~* 'push.secret'));
  delete from public.push_queue;
  t_p := gen_random_uuid();
  insert into public.tasks (id, organization_id, title, created_by, assignee_id, group_id) values (t_p, org, 'another', mgr, alice, g1);
  delete from public.group_members where group_id = g1 and user_id = alice;
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('lost access to the task before sending: no push', not exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a));
  insert into public.group_members (group_id, user_id) values (g1, alice);
  delete from public.push_queue;
  m_p := pg_temp.say(mgr, g1, 'hello', array[alice]);
  perform pg_temp.set_prefs(alice, '{"mention": false}');
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('turned the type off before sending: no push', not exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a));
  perform pg_temp.set_prefs(alice, '{}');
  delete from public.push_queue;
  m_p := pg_temp.say(mgr, g1, 'hello', array[alice]);
  update public.notifications set read_at = now() where message_id = m_p;
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('already read: no push', not exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a));
  delete from public.push_queue;
  m_p := pg_temp.say(mgr, g1, 'hello');
  update public.push_queue set queued_at = now() - interval '61 minutes';
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('older than an hour: dropped', not exists (select 1 from pg_temp.claimed) and not exists (select 1 from public.push_queue));
  m_p := pg_temp.say(mgr, g1, 'hello');
  update public.push_queue set attempts = 5;
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('five attempts is the limit', not exists (select 1 from pg_temp.claimed) and not exists (select 1 from public.push_queue));
  m_p := pg_temp.say(mgr, g1, 'hello');
  delete from public.messages where id = m_p;
  perform pg_temp.ok('a deleted message takes its pushes with it', not exists (select 1 from public.push_queue));
  m_p := pg_temp.say(mgr, g1, 'hello');
  delete from public.push_subscriptions where endpoint = ep_a;
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('no browser left: dropped', not exists (select 1 from pg_temp.claimed c where c.endpoint = ep_a) and not exists (select 1 from public.push_queue q where q.recipient_id = alice));
  delete from public.push_queue;
  perform pg_temp.login(alice);
  perform public.register_push_subscription(ep_a, k_p, k_a);
  perform pg_temp.logout();
  perform public.notify(admin2, 'task_update', t_personal, null, null);
  perform pg_temp.ok('an administrator who can only view a task is not pushed', not exists (select 1 from public.push_queue));

  -- ── push notifications: wording ──
  for push_type, push_body in
    values ('message', 'New message in a chat'), ('assignment', 'You have a new task'), ('mention', 'You were mentioned in a chat'),
           ('reply', 'Someone replied to you in a chat'), ('due_soon', 'A task is due within 24 hours'), ('overdue', 'A task is overdue'),
           ('approval_requested', 'A task is waiting for your approval'), ('approval_result', 'Your task was approved or sent back'),
           ('task_update', 'A task''s status changed'), ('series_notice', 'There''s an update on a repeating task'),
           ('something_new', 'You have a new notification')
  loop
    perform pg_temp.ok('fixed wording for ' || push_type, public.push_text(push_type) = push_body);
  end loop;

  -- ── push notifications: claiming ──
  perform pg_temp.denied('a wrong secret is refused', format('select * from public.push_claim(%L)', 'nope'));
  perform pg_temp.denied('no secret is refused', 'select * from public.push_claim(null)');
  perform pg_temp.login(alice);
  perform public.register_push_subscription(ep_a2, k_p, k_a);
  perform pg_temp.logout();
  m_p := pg_temp.say(mgr, g1, 'hello');
  select q.id into q_id from public.push_queue q where q.recipient_id = alice;
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('one row per browser', (select count(*) from pg_temp.claimed c where c.queue_id = q_id) = 2);
  perform pg_temp.ok('the attempt is counted', (select q.attempts from public.push_queue q where q.id = q_id) = 1);
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('a claimed row is not claimed twice', not exists (select 1 from pg_temp.claimed));
  update public.push_queue set claimed_at = now() - interval '3 minutes' where id = q_id;
  perform pg_temp.claim(push_secret);
  perform pg_temp.ok('a claim that never finished comes back after 2 minutes', (select count(*) from pg_temp.claimed c where c.queue_id = q_id) = 2);
  perform public.push_settle(array[q_id], array[ep_a2]);
  perform pg_temp.ok('settling removes a browser that has gone', not exists (select 1 from public.push_subscriptions where endpoint = ep_a2));
  perform pg_temp.ok('and keeps the other', exists (select 1 from public.push_subscriptions where endpoint = ep_a));
  perform pg_temp.ok('and clears that row', not exists (select 1 from public.push_queue q where q.id = q_id));
  delete from public.push_queue;

  -- ── push notifications: waking the sender ──
  delete from vault.secrets where name = 'push_function_url';
  perform set_config('daymark.push_woken', '', true);
  select count(*) into push_count from net.http_request_queue where url = wake_url;
  m_p := pg_temp.say(mgr, g1, 'hello', array[alice]);
  perform pg_temp.ok('with push switched off, a message still sends', exists (select 1 from public.messages where id = m_p));
  perform pg_temp.ok('and its push waits', exists (select 1 from public.push_queue));
  perform pg_temp.ok('and nothing is called', (select count(*) from net.http_request_queue where url = wake_url) = push_count);
  perform vault.create_secret(wake_url, 'push_function_url', 'test');
  perform set_config('daymark.push_woken', '', true);
  m_p := pg_temp.say(mgr, g1, 'hello', array[alice]);
  perform pg_temp.ok('switched on, one wake per transaction, however many people',
    (select count(*) from net.http_request_queue where url = wake_url) = push_count + 1);
  perform pg_temp.ok('the wake carries the secret and nothing else',
    exists (select 1 from net.http_request_queue where url = wake_url and headers ->> 'x-push-secret' = push_secret and coalesce(body::text, '{}') !~ 'hello'));
  perform set_config('daymark.push_woken', '', true);
  delete from public.push_queue;
  perform public.push_sweep();
  perform pg_temp.ok('the sweep does nothing when nothing is waiting', (select count(*) from net.http_request_queue where url = wake_url) = push_count + 1);
  m_p := pg_temp.say(mgr, g1, 'hello');
  perform pg_temp.claim(push_secret);
  perform set_config('daymark.push_woken', '', true);
  perform public.push_sweep();
  perform pg_temp.ok('the sweep leaves pushes being sent alone', (select count(*) from net.http_request_queue where url = wake_url) = push_count + 2);
  update public.push_queue set claimed_at = now() - interval '3 minutes';
  perform set_config('daymark.push_woken', '', true);
  perform public.push_sweep();
  perform pg_temp.ok('the sweep picks up what a failed run left', (select count(*) from net.http_request_queue where url = wake_url) = push_count + 3);
  update public.push_queue set queued_at = now() - interval '61 minutes';
  perform public.push_sweep();
  perform pg_temp.ok('the sweep clears anything too old, even with sending off', not exists (select 1 from public.push_queue));
  perform pg_temp.ok('the sweep is scheduled', exists (select 1 from cron.job where jobname = 'daymark-push-sweep'));
  perform pg_temp.ok('old browsers are cleaned up on a schedule', exists (select 1 from cron.job where jobname = 'daymark-push-cleanup'));

  -- ── push notifications: deadlines with the app closed ──
  perform pg_temp.ok('the deadline reminder is scheduled', exists (select 1 from cron.job where jobname = 'daymark-deadlines'));
  delete from public.push_subscriptions where endpoint = ep_m;
  t_p := gen_random_uuid();
  insert into public.tasks (id, organization_id, title, created_by, assignee_id, co_assignees, group_id, due_at)
    values (t_p, org, 'due soon', frank, alice, array[mgr], g1, now() + interval '2 hours');
  delete from public.push_queue;
  perform public.generate_deadline_notifications();
  perform pg_temp.ok('the scheduler reminds the assignee', exists (select 1 from public.notifications where task_id = t_p and recipient_id = alice and type = 'due_soon'));
  perform pg_temp.ok('and the co-assignee', exists (select 1 from public.notifications where task_id = t_p and recipient_id = mgr and type = 'due_soon'));
  perform pg_temp.ok('a reminder queues a push', exists (select 1 from public.push_queue q where q.recipient_id = alice and q.type = 'due_soon'));
  perform pg_temp.ok('someone without push only gets the in-app reminder', not exists (select 1 from public.push_queue q where q.recipient_id = mgr));
  select count(*) into push_count from public.notifications;
  perform public.generate_deadline_notifications();
  perform pg_temp.ok('running it again adds nothing', (select count(*) from public.notifications) = push_count);
  perform pg_temp.login(alice);
  perform public.refresh_deadline_notifications();
  perform pg_temp.logout();
  perform pg_temp.ok('the app''s own check adds nothing after it', (select count(*) from public.notifications where task_id = t_p and type = 'due_soon') = 2);
  t_p := gen_random_uuid();
  insert into public.tasks (id, organization_id, title, created_by, assignee_id, group_id, due_at)
    values (t_p, org, 'late', frank, alice, g1, now() - interval '1 hour');
  perform public.generate_deadline_notifications();
  perform pg_temp.ok('an overdue task is reported as overdue', exists (select 1 from public.notifications where task_id = t_p and recipient_id = alice and type = 'overdue'));
  t_p := gen_random_uuid();
  insert into public.tasks (id, organization_id, title, created_by, assignee_id, group_id, due_at, status)
    values (t_p, org, 'done', frank, alice, g1, now() - interval '1 hour', 'completed');
  perform public.generate_deadline_notifications();
  perform pg_temp.ok('a completed task is skipped', not exists (select 1 from public.notifications where task_id = t_p and type in ('overdue', 'due_soon')));
  perform pg_temp.login(admin2);
  perform public.set_offline_mode(true);
  perform pg_temp.logout();
  t_p := gen_random_uuid();
  delete from public.push_queue;
  insert into public.tasks (id, organization_id, title, created_by, assignee_id, group_id, due_at)
    values (t_p, org, 'while away', frank, admin2, g1, now() + interval '2 hours');
  perform public.generate_deadline_notifications();
  perform pg_temp.ok('a reminder during Do not disturb is held', exists (select 1 from public.notifications where task_id = t_p and recipient_id = admin2 and type = 'due_soon' and held));
  perform pg_temp.ok('and queues no push', not exists (select 1 from public.push_queue q where q.recipient_id = admin2));
  perform pg_temp.login(admin2);
  perform public.set_offline_mode(false);
  perform pg_temp.logout();
  delete from public.push_queue;
  delete from public.push_subscriptions;

  -- ── revocation ──
  perform pg_temp.logout();
  delete from public.group_members where group_id = g1 and user_id = alice;
  perform pg_temp.login(alice);
  perform pg_temp.ok('after removal from G1: messages gone', (select count(*) from public.messages where group_id = g1) = 0);
  perform pg_temp.ok('after removal from G1: group tasks gone (even as assignee)', (select count(*) from public.tasks where group_id = g1) = 0);
  perform pg_temp.ok('after removal from G1: notification rows remain but referenced task is unreadable',
    (select count(*) from public.notifications n join public.tasks t on t.id = n.task_id where n.task_id = t_group) = 0);
  perform pg_temp.ok('personal task still visible', (select count(*) from public.tasks where id = t_personal) = 1);

  perform pg_temp.logout();
  raise notice 'all RLS checks passed';
end $$;

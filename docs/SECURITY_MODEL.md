# Security Model

## Threat boundaries

- **The client is untrusted.** Treat local storage and incoming requests as untrusted. Public configuration includes the Supabase URL, publishable or anon key and optional VAPID public key. Keep server secrets out of the app.
- **Postgres enforces data access** through grants, row level security (RLS), triggers and server functions. The public avatar bucket and temporary file links have separate download rules described below.
- **Trusted server code.** Three Edge Functions use the service role. `invite-member` sends an Auth invite after an RLS-checked insert. `app-lock` manages WebAuthn challenges and credentials. `send-push` reads server-side signing keys, claims and settles queued deliveries, and verifies the caller and subscription for device tests.
- **Superuser-only:** `bootstrap_platform_owner()` and direct writes to `platform_owners`.

## Roles (distinct concepts)

| Concept | Where | Grants by itself |
|---|---|---|
| Platform Owner | `platform_owners` (no client write policy) | Protection: cannot be demoted, deactivated or have grants changed except by the owner |
| Super admin | `organization_members.role = 'super_admin'` | All module + admin permissions. Reading messages in the chat screen requires membership. Workspace backups include all chats. Every **task** in the workspace can be viewed, read-only (see "Administrator view of all tasks") |
| Manager / Member | `organization_members.role` | Baseline only: `home.read`, `notifications.*`, `profile.*`. Manager is a label |
| Job title | `organization_members.job_title` | Nothing |
| Department | `department_members` | Nothing. It's an organizational label and never grants group or module access |
| Group membership | `group_members` | Lets you see that group. You still need e.g. `chat.read` / `tasks.read` to see its content |
| Permission grant | `permission_grants` (optional `group_id` scope) | Exactly that permission, org-wide or inside one group |

The catalog lives in the `permission_grants` CHECK constraint and `public.role_permissions()`. `src/lib/permissions.ts` mirrors it, and a unit test parses the SQL to keep them identical.

## Core rules (SQL helper functions, `SECURITY DEFINER`, `search_path = ''`)

- `current_org_id()` requires active membership. Deactivation blocks organization-scoped queries. People can still read their own membership status. Existing downloads and previously issued links are separate.
- `has_perm(p, group)`: true if the role default includes it, or an org-wide grant exists, or a grant scoped to that group exists.
- `is_group_member(g)`: the caller is in the group **and** active in its org.
- For regular task access, group tasks require group membership and `tasks.read` in that group. Personal tasks require `tasks.read` plus a creator, assignee, co-assignee or reviewer relationship. The administrator read policy also covers private tasks. It grants no extra write rights or series access.

Helpers that take an arbitrary user id (`user_has_perm`, `user_in_group`, `task_visible_to`, `notify`) are revoked from API roles, so nobody can probe other users' access.

## Table policies (summary)

| Table | Read | Write |
|---|---|---|
| profiles | self + colleagues in the org | self only (no authorization fields exist on profiles) |
| organization_members | own row (always) + colleagues | `admin.members.update/deactivate`. Guard trigger: no self role/status change, Platform Owner protected, only super admins grant or remove super admin |
| invitations | `admin.members.invite` | insert/cancel with `admin.members.invite`. Guard: starter permissions must be held by the inviter, starter groups must be manageable by them |
| departments, department_members | org members | `admin.departments.manage` |
| groups | Members of the group or users with `admin.groups.manage` | Creating chats and editing names, descriptions and department labels require an organization administrator. Archiving has separate permission checks. |
| group_members | same as groups | `admin.groups.manage`, or member + `chat.manage_members` for that group |
| permission_grants | own grants or `admin.permissions.manage` | `admin.permissions.manage` **and** the caller holds that permission at that scope (delegation), never for yourself, never on the Platform Owner unless you are the owner |
| messages | Chat members with `chat.read`, subject to Do not disturb. Workspace backups have separate access. | Sending requires `chat.send` in an active chat. The server sets the author and timestamp. Authors can edit for 15 minutes and administrators in the chat can delete through dedicated functions. |
| tasks | Regular task access or administrator oversight | insert: `tasks.create` (+ group membership). Guard trigger: `created_by`/org forced, assigning others needs `tasks.assign` at scope, assignee/reviewer must be able to see the task, converted tasks stay in the message's group, `in_review` and `completed` transitions only via RPC when review applies, assignees without manage rights can change status only |
| task_checklist_items | `can_view_task` including administrator oversight | creator / assignee / `tasks.assign` |
| task_comments | `can_view_task` including administrator oversight | can read task. Author forced |
| task_reviews | `can_view_task` including administrator oversight | **RPC only**, append-only (no update/delete privilege) |
| notifications | recipient (active) | recipient may change `read_at` only. Rows are created by DEFINER triggers/RPCs |
| audit_logs | `admin.audit.read` | Triggers and server functions only |
| push_subscriptions, push_queue | nobody in the app | `register_push_subscription` and `unregister_push_subscription` for your own; triggers and the sender otherwise |

### Workflow RPCs

- `submit_task_for_review(task, reviewer, note)`: caller must be the assignee (or creator if unassigned). The reviewer must hold `approvals.decide` at the task's scope and be able to see it.
- `decide_task_review(task, decision, comment)`: row lock, status must still be `in_review` (no double decisions), caller must be the assigned reviewer with `approvals.decide`. `changes_requested` requires a comment. Approve → `completed`, changes → `in_progress`.
- `refresh_deadline_notifications()`: creates due-soon/overdue reminders for the caller's own tasks, deduplicated per task + due date.
- `list_my_groups()`: `SECURITY INVOKER`, so RLS still applies.
- `admin_list_members()`: DEFINER, checks `admin.members.read` before exposing emails from `auth.users`.

## Leak prevention

- **Notifications store ids, never titles or snippets.** The client resolves text through RLS-checked embeds. If the recipient lost access, the embed is null and the UI shows "An item you no longer have access to was updated".
- **Mentions** are filtered server-side to people in the group, so mentioning an outsider creates no notification.
- **Forbidden and missing look identical:** deep links to inaccessible tasks, groups or messages render the same neutral "You don't have access to this …" page.
- **Search** works within the records the caller can access. Display filters do not grant permissions.
- **Realtime** migrations include `messages`, `notifications`, `organization_members` and `user_availability`. Access checks apply to inserts and updates. Avoid sensitive data in delete events.
- **Revocation:** an open conversation re-checks access every 30 s and on reconnect, and drops cached messages when access is gone. The account (role, grants, status) is re-fetched every 60 s, on focus, and immediately on a realtime change to the user's membership. Sign-out clears the whole query cache.
- User content is rendered as plain `<Text>`, never as HTML.
- The Home dashboard calculates task statistics from visible assignments. Profile photos load from Storage, with initials as a fallback.

## Audit

Triggers and server functions record membership, permission, invitation, group, department and review changes, plus actions such as message deletion, chat export and workspace backup. Audit records can contain personal information. Task views and administrators joining chats themselves are not logged.

## First Super Admin provisioning

- `provision_org_super_admin(user_id, …)` is `SECURITY DEFINER`, executable **only by `service_role`** (and the `postgres` owner). `authenticated` and `anon` get "permission denied" (tested).
- It grants the **Organization Super Admin** role, never the Platform Owner. It refuses to change an existing membership unless explicitly confirmed, refuses users from another org, and writes `super_admin.provision` to the audit log.
- `scripts/provision-super-admin.mjs` reads the service-role key and any initial password from a gitignored `.env.provision` or a hidden prompt, never prints them, and refuses to run if the key also appears in an `EXPO_PUBLIC_` variable.
- Signing in proves identity only. The role comes from `organization_members` (trusted, admin-written), never from `user_metadata`. A freshly authenticated user without a membership has no permissions and sees "Waiting for activation" (tested).

### Forced password change

`password_change_required` stores a sha256 fingerprint of the user's password hash at the time the flag was set. Clients can only read *whether* the flag exists (column-level grant), and can't insert or delete it. `complete_password_change()` clears it only when the current hash differs, i.e. the password really changed. The app blocks every screen until then.

## Profile photos

- Files live in the **public** Storage bucket `avatars` (5 MB limit; JPEG/PNG/WebP enforced by the bucket). Public was a deliberate choice: anyone holding a photo URL can open it. URLs are long, random and versioned, and they're only shown to signed-in colleagues, but treat photos as non-secret.
- Storage policies only let an **active** member write, replace or delete objects under `<their user id>/`, with a safe generated filename. Other folders, `..` and non-image extensions are rejected (tested).
- `profiles.avatar_path` has a CHECK constraint, so a profile can only point to a file in its owner's own folder. Pointing it at someone else's file or an external URL fails (tested).
- The client checks the real file type from its first bytes (never the extension or MIME alone). On web it center-crops and re-encodes to a 512 px JPEG, which also strips metadata.
- Save order: upload a new versioned file → update the profile → delete the old file. If the profile update fails, the new upload is removed and the old photo stays.

## Session handling

- Supabase Auth sessions (implicit flow, so admin-initiated invite links work). **Web:** supabase-js default persistence (localStorage). **Native:** iOS Keychain / Android Keystore via `expo-secure-store`, chunked because sessions exceed SecureStore's ~2 KB value limit (`src/lib/secureStorage.ts`). Tokens are never logged.
- The client config guard (`src/lib/config.ts`) refuses to start if the bundled key is a secret/service-role key.
- Deactivation blocks new organization-scoped reads. A membership event or account refresh updates the screen. The app cannot retract copies already downloaded.
- Password reset never reveals whether an account exists.

## Automated authorization tests

Run `npm run test:db` against a migrated test database. [The SQL suite](../supabase/tests/rls.sql) simulates app roles and token claims inside a transaction that the test runner rolls back.

- **Workspace access.** Check anonymous, pending, deactivated and active users. Verify that department membership alone grants no chat access.
- **Permissions.** Check role changes, delegation, owner protection, invitation permissions and restrictions on internal functions.
- **Chat privacy.** Check authorship, mentions, group removal, file access and the separate administrator backup rules.
- **Tasks.** Check assignment, group changes, approval decisions, review history and administrator read-only access.
- **Scheduling.** Simulate downtime, duplicate runs, failed batches, end limits and rescheduling during recovery.
- **Notifications.** Check recipient visibility, read status and push delivery rules.

## Known limitations

- **Super admins can view every task, including private ones.** Oversight grants read-only access. Viewing a task does not create an audit entry.
- **Changing a password checks the current one in the app only.** See "Changing a password".
- **Super admins can add themselves to any group** (`admin.groups.manage`) and then read it. This is a product decision (2026-10-31): an administrator joining a chat themselves is **not** audited. Adding someone else still is. A chat's member list always shows who is in it.
- Group-scoped `admin.*` grants are not supported; admin permissions are org-wide.
- The app refreshes module permissions every 60 seconds and on focus. RLS checks new queries against current permissions. Previously downloaded data and valid signed links can outlive a permission change.
- Realtime DELETE events for `notifications` carry only notification ids.
- No MFA enforcement in-app; configure MFA policies in Supabase if needed.
- Chat files use private Storage. Anyone holding a valid signed link can download its file until expiry if the object still exists. Daymark requests one-hour links. See [Supabase Storage access rules](https://supabase.com/docs/guides/storage/buckets/fundamentals).
- Check dependency advisories against the current lockfile before release. Historical audit results do not describe the current installation.

## Chat files, chat administration and presence (2026-10-28)

- **Attachments** live in the private `chat-files` bucket under `<chat id>/<random id>/<safe name>`.
  - Normal uploads require permission to send in an active chat. To request a file link, members need chat read access and a referenced file, upload ownership or administrator rights. Authorized backup and restore operations have separate Storage rules.
  - The bucket enforces 10 MB and an allow-list of types (no SVG/HTML/executables).
  - `messages_before_insert` re-checks that the file exists in that chat's folder and was uploaded by the sender, and copies type and size from Storage.
  - Files referenced by messages cannot be removed directly. Unreferenced files can be cleaned up by the uploader or an authorized administrator. Restore operations have their own cleanup rules.
  - Before upload, the sender's device checks that the file's bytes match its type, so a renamed program is refused. This runs on the client, so it stops mistakes and disguised files, not someone calling the Storage API directly. The bucket's type and size rules are the server-side limits; files are only ever served from Storage, with their stored type.
  - JPEG, PNG and WebP are optimized on the sender's device. Re-encoding removes EXIF data, including GPS location, unless the original is kept because it wasn't worth shrinking. Documents and backup restores are stored byte for byte.
- **Web hosting headers** (`vercel.json`): a Content-Security-Policy allowing scripts only from the app's own files and connections only to Supabase, plus `X-Frame-Options: DENY`, `nosniff` and `no-referrer`. The theme script is a separate file so inline scripts can stay forbidden.
- **Chat administration:** `is_org_admin()` = active super admin, or the Platform Owner while an active member.
  - `groups_admin_guard` restricts creating chats and changing a chat's name, description or department label to them.
  - Archiving and membership keep their previous rules.
- **Single-chat export** requires `is_org_admin()` and membership in that chat. It creates a `groups.export` audit entry. The separate workspace backup includes chats outside the administrator’s membership.
- **Presence:** clients call `heartbeat()` / `presence_leave()` for their own row only.
  - `user_presence` is readable only by `is_org_admin()` in the same organization.
  - `admin_active_users()` computes online (< 75 s), away (< 5 min, background) or offline on the server clock, and lists active members only.

## App lock (2026-10-28)

Everyone sets a four-digit PIN after signing in. Tap the padlock at the top of Home or choose Profile → Security → Lock now to hide the workspace immediately. Other open tabs in the same browser profile share lock state.

On enrolled devices, biometric unlock comes first. Manually locking the app waits for an unlock action so face recognition cannot immediately undo the lock. Reopening a locked browser tab can start a single biometric prompt when the tab is visible and focused. Choose **Use PIN instead**, cancel the prompt or let it fail to open the keypad. The fingerprint key on the keypad retries biometrics. Devices without enrollment go straight to PIN entry.

Daymark also locks after 10 minutes without use, after 15 seconds in the background on phones, or when reopened without an unlocked tab. A fresh sign-in allows a two-minute startup grace period. A saved manual lock takes priority during that period. Native devices store the sign-in timestamp for a manual lock, and web uses the shared lock record. Neither record contains the PIN.

**What it is (Level A).** A lock screen whose unlock is checked by the server. It protects an unattended, signed-in screen. It is **not** a second sign-in factor: RLS and the API don't depend on it. Someone with developer tools and access to an unlocked browser profile could still use the stored session directly. Stronger protection would need the database to require a recent unlock on every request (not built).

- **PIN:**
  - Stored only as a bcrypt hash (`pgcrypto`, cost 8) in `app_lock`. No app role can read the table; every PIN check goes through `verify_app_lock_pin()` / `set_app_lock_pin()`.
  - Wrong PINs: 4 free tries, then waits of 30 s, 1, 5, 15 and 30 min. The 10th wrong PIN disables the PIN (`reset_required`).
  - Changing the PIN needs the current PIN, counted like any try, or a sign-in in the last 10 minutes (the JWT `amr` timestamp).
  - "Forgot PIN" disables the PIN and signs out. After signing in with the password, the person creates a new PIN.
  - Repeated digits and 4-digit runs (1111, 1234, 4321) are rejected; the client mirrors this (`isWeakPin`).
- **Web biometrics (WebAuthn):**
  - The `app-lock` Edge Function issues single-use challenges (2 min) and verifies signatures with `@simplewebauthn/server`.
  - Challenges and credentials are writable only with the service role, so a client can't plant a challenge to replay an old unlock.
  - Adding a device requires the PIN. A successful biometric unlock clears wrong-PIN waits, but never a disabled PIN.
  - Only the public key is stored; the fingerprint or face never leaves the device. People can see and remove their own registrations.
- **Phones:**
  - Face ID, Touch ID and fingerprint go through the OS (`expo-local-authentication`) and are checked on the device, not by the server. The PIN is always server-checked.
  - While the app is in the background, a cover hides content from the app switcher.
- **Origin binding:**
  - WebAuthn credentials belong to the web host they were registered on. Biometrics set up on `localhost` won't work on the production domain; people turn them on again there, and the PIN keeps working meanwhile.
  - The function accepts origins listed in the `APP_LOCK_ORIGINS` secret; with no list, only `http://localhost` and `127.0.0.1` are accepted.
- **While locked:**
  - The app stays mounted, so drafts survive, but sits under a full-screen modal. It is `inert` and hidden from screen readers, and keyboard focus is removed.
  - Locking or unlocking applies to every open tab (BroadcastChannel plus a shared timestamp, so paused background tabs catch up).
- **Why not Supabase's built-in WebAuthn MFA:** verifying a factor signs out all of the person's other sessions, and adding a second device needs an already-verified factor. Both are wrong for an everyday lock screen.

## Message editing and deletion (2026-10-31)

`messages` still has no UPDATE or DELETE policy. Both changes go through security-definer functions.

- **`edit_message`:** author only, within 15 minutes by the server clock, still allowed to send in that chat. It overwrites the text and sets `edited_at`; no history is kept. Only people newly @mentioned are notified.
- **`admin_delete_message`:** `is_org_admin()` and member of that chat. It removes the live row. A prior backup can restore it. Replies lose their quote and tasks lose their link (`ON DELETE SET NULL`), and notifications about it go too (`CASCADE`). The audit row records who, whose message and when, never the text.
- **Files.** Deleting a message removes its link to the file. Authorized users may still have cleanup access, and existing signed links may work until expiry if the object remains. Deletion cannot retract downloaded files or earlier backups.

## Several assignees (2026-10-31)

`assignee_id` stays the lead; `co_assignees` have the same rights. `task_row_visible_to` checks ordinary task visibility and is closed to clients. RLS calls `task_row_visible`, which only answers for the person asking, so nobody can probe another person's access. Adding someone still needs `tasks.assign`, and they must have access to the task. The people check runs only when people change, so a later update can't fail because someone has since been deactivated.

## Repeating tasks (2026-10-31)

`task_series` is readable by the people who could see one of its tasks and is written only through functions. Creating one needs `tasks.create` (and `tasks.assign` to include others). Managing one needs to be its creator with `tasks.update_own`, or to hold `tasks.assign`.

`pg_cron` calls `generate_due_task_occurrences` every minute. It selects up to 500 due series. App users cannot run the scheduler. Each selected series processes up to seven pending dates in order and saves the next date for a later run. Original scheduled times, due offsets, local time zones and end limits still apply. Recovered tasks may already be overdue. A row lock and unique index on `(series_id, occurrence_at)` prevent duplicates. An error rolls back the affected series batch for retry.

Rescheduling waits while dates are pending. Explicitly stopping a series cancels pending and future dates. Archived chats still take no new tasks and consume their scheduled dates. The [catch-up migration](../supabase/migrations/20261111000001_task_series_catch_up.sql) starts from each stored next date. It cannot distinguish dates skipped by older code from intentionally deleted tasks and does not recreate past gaps.

If someone on a series can no longer work on it, the others continue and the creator is told once. If nobody is left, the task is created unassigned. A creator losing access doesn't stop the series.

## Do not disturb (offline mode)

Personal, for `is_org_admin()` only, enforced in `set_offline_mode`. Each person controls only their own. While on:

- `messages_select` hides other people's messages created after `offline_since`. Chat files have separate Storage policies.
- `notify` marks every new notification `held`, and `notifications_select` hides held ones.
- `heartbeat` does nothing, so presence shows offline.
- `group_reads` can't move past `offline_since`, so opening a chat doesn't mark hidden messages as read.

Going online releases everything in one transaction, safe to repeat. Losing administrator access or ownership releases it automatically through triggers. Everyone else is unaffected. This is separate from network loss, which behaves as before.

Do not disturb filters the interactive chat view. It does not narrow the scope of a workspace backup.

## Chat backup and restore (2026-10-31)

A [workspace backup](CHAT_BACKUP.md) includes every chat, even private chats the administrator has not joined. Only organization administrators can run it. Backups and restores are audited. The ZIP is signed but unencrypted. Protect it as confidential data. A restore can bring back intentionally deleted messages. This feature does not back up the entire database.

## Administrator view of all tasks (2026-10-31)

A product decision: the workspace owner and administrators can view every task in their own workspace, with its checklist, comments and approval history. It is read-only.

- **Only the SELECT rules widened.** `tasks_select` adds `organization_id = current_org_id() and is_org_admin()`. `checklist_select`, `comments_select` and `reviews_select` use `can_view_task`.
- **Writing is unchanged.** `task_row_visible`, `can_read_task` and `can_edit_task` keep the old rule, so update, delete, comment and checklist policies still need real access to the task. So do `submit_task_for_review` and `decide_task_review`.
- **It reveals tasks, not chats.** A task in a chat the administrator hasn't joined doesn't reveal the chat's messages, and its source-message card stays hidden.
- **Notifications are unchanged.** `notify` still uses `task_row_visible_to`, so nobody is told about tasks they can only view.
- **The app shows it as view-only.** It asks `can_read_task` to choose what to offer, and the database decides either way.

`supabase/tests/rls.sql` covers this: administrators can read but can't edit, delete, comment on or change the checklist of such a task, can't see another workspace's tasks, and managers and members gain nothing.

## Push notifications (2026-11-02)

Optional web push delivers eligible alerts according to subscriptions, permissions and preferences. See [setup section 10](SETUP.md#10-push-notifications-edge-function).

- **Notification content.** Push alerts use generic text. Links can contain record IDs. Opening a link requires the usual access checks. Browser push payloads are encrypted in transit to the browser.
- **Checked twice.** `notify` and the triggers decide what is queued. `push_still_allowed` checks active membership, Do not disturb, preferences, `task_row_visible_to`, chat access and read state again just before sending.
- **Do not disturb.** Held notifications are never queued, and plain-message pushes are dropped while it's on. Turning it off sends no pushes; everything waits in the app.
- **Closed tables.** The app can't read or write `push_subscriptions` or `push_queue` directly. `push_claim` and `push_settle` are for `service_role` only.
- **Delivery targets.** `register_push_subscription` accepts only Google, Mozilla, Apple and Microsoft push services. Delivery rejects redirects. Keep the `net` schema outside the Data API and verify the effective database grants on your project. Managed extensions can retain inherited privileges despite a migration's role-specific revokes.
- **Secrets.** Only the sender needs the VAPID private key, kept in Vault or Edge Function secrets. GET exposes only the public key. Database wakes use a separate Vault secret, never a service-role token. The queue controls recipients and text. The wake secret also protects initial Vault provisioning.
- **Device tests.** The sender validates the caller with Supabase Auth. Only active members can test an endpoint registered to their own account. The test uses fixed text, a 30-second per-subscription cooldown and a service-role-only lookup. It runs on explicit request, independently of automatic notification preferences.
- **Removal.** Sign-out and Switch off remove this browser, Sign out everywhere removes all of yours, and deactivation or removal deletes them by trigger. Signing in on a shared browser moves its subscription to the new person. A push service answering 404 or 410 removes it, and anything unseen for 90 days is removed.

**Known limit:** signing out with no network may leave a subscription in place, so neutral alerts can continue until the next sign-in there, the next 404 or 410, or the 90-day cleanup.

## Changing a password (2026-10-31)

Security → Change password asks for the current password. The app checks it by signing in with a throwaway client, so this device's session isn't touched.

This is a check in the app, not a server rule: someone holding a stolen session could still call Supabase's update endpoint directly. App lock reduces that risk. To enforce it on the server, turn on the Supabase Auth setting that requires the current password, after testing that the recovery and invitation links still work with it on. Those flows have no current password to give, so they don't ask for one.

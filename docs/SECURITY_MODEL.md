# Security Model

## Threat boundaries

- **The client is untrusted.** Anything in the app bundle, local storage or a request body can be forged. The only values exposed to the client are the Supabase URL and the anon/publishable key.
- **Postgres (RLS + triggers + SECURITY DEFINER RPCs) is the security boundary.** Every organization-owned table has RLS enabled. `anon` has no table privileges at all.
- **Trusted server code:** three Edge Functions use the service role. `invite-member` uses it only to send the Auth invite email after an RLS-checked insert made with the caller's own JWT. `app-lock` uses it for WebAuthn challenges and credentials. `send-push` uses it only to call `push_claim` and `push_settle`, and takes no input.
- **Superuser-only:** `bootstrap_platform_owner()` and direct writes to `platform_owners`.

## Roles (distinct concepts)

| Concept | Where | Grants by itself |
|---|---|---|
| Platform Owner | `platform_owners` (no client write policy) | Protection: cannot be demoted, deactivated or have grants changed except by the owner |
| Super admin | `organization_members.role = 'super_admin'` | All module + admin permissions. Reading a group's **messages** still requires membership in that group. Every **task** in the workspace can be viewed, read-only (see "Administrator view of all tasks") |
| Manager / Member | `organization_members.role` | Baseline only: `home.read`, `notifications.*`, `profile.*`. Manager is a label |
| Job title | `organization_members.job_title` | Nothing |
| Department | `department_members` | Nothing. It's an organizational label and never grants group or module access |
| Group membership | `group_members` | Lets you see that group. You still need e.g. `chat.read` / `tasks.read` to see its content |
| Permission grant | `permission_grants` (optional `group_id` scope) | Exactly that permission, org-wide or inside one group |

The catalog lives in the `permission_grants` CHECK constraint and `public.role_permissions()`. `src/lib/permissions.ts` mirrors it, and a unit test parses the SQL to keep them identical.

## Core rules (SQL helper functions, `SECURITY DEFINER`, `search_path = ''`)

- `current_org_id()`: the caller's org, **only if their membership is `active`**. Deactivated and pending users therefore match no org-scoped policy, so access stops on the next request.
- `has_perm(p, group)`: true if the role default includes it, or an org-wide grant exists, or a grant scoped to that group exists.
- `is_group_member(g)`: the caller is in the group **and** active in its org.
- `task_visible_to(uid, …)`: for a **group task**, the user must be a group member with `tasks.read` for that group. For a **personal task**, they need `tasks.read` and must be its creator, assignee or reviewer.

Helpers that take an arbitrary user id (`user_has_perm`, `user_in_group`, `task_visible_to`, `notify`) are revoked from API roles, so nobody can probe other users' access.

## Table policies (summary)

| Table | Read | Write |
|---|---|---|
| profiles | self + colleagues in the org | self only (no authorization fields exist on profiles) |
| organization_members | own row (always) + colleagues | `admin.members.update/deactivate`. Guard trigger: no self role/status change, Platform Owner protected, only super admins grant or remove super admin |
| invitations | `admin.members.invite` | insert/cancel with `admin.members.invite`. Guard: starter permissions must be held by the inviter, starter groups must be manageable by them |
| departments, department_members | org members | `admin.departments.manage` |
| groups | members of that group, or `admin.groups.manage` | `admin.groups.manage` or `chat.manage_groups` (+ membership for edits) |
| group_members | same as groups | `admin.groups.manage`, or member + `chat.manage_members` for that group |
| permission_grants | own grants or `admin.permissions.manage` | `admin.permissions.manage` **and** the caller holds that permission at that scope (delegation), never for yourself, never on the Platform Owner unless you are the owner |
| messages | group member + `chat.read` for the group | group member + `chat.send`, group not archived. `author_id` and `created_at` are forced server-side. Immutable (no update/delete) |
| tasks | `task_visible_to` | insert: `tasks.create` (+ group membership). Guard trigger: `created_by`/org forced, assigning others needs `tasks.assign` at scope, assignee/reviewer must be able to see the task, converted tasks stay in the message's group, `in_review` and `completed` transitions only via RPC when review applies, assignees without manage rights can change status only |
| task_checklist_items | can read task | creator / assignee / `tasks.assign` |
| task_comments | can read task | can read task. Author forced |
| task_reviews | can read task | **RPC only**, append-only (no update/delete privilege) |
| notifications | recipient (active) | recipient may change `read_at` only. Rows are created by DEFINER triggers/RPCs |
| audit_logs | `admin.audit.read` | triggers only (no client write privilege) |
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
- **Search** is server-side (`ilike` through RLS). There's no client-side filtering of broad data.
- **Realtime** publishes only `messages`, `notifications` and `organization_members`. Inserts and updates are RLS-filtered. Tables whose DELETE events would leak keys (`group_members`, `tasks`) are deliberately excluded.
- **Revocation:** an open conversation re-checks access every 30 s and on reconnect, and drops cached messages when access is gone. The account (role, grants, status) is re-fetched every 60 s, on focus, and immediately on a realtime change to the user's membership. Sign-out clears the whole query cache.
- User content is rendered as plain `<Text>`, never as HTML.
- No analytics or third-party trackers. Avatars are initials, not remote images.

## Audit

Triggers write `audit_logs` for: member insert, role/status/job changes, grants and revocations, group and department membership changes, invitations, groups, departments, Platform Owner rows, and review decisions. Metadata contains row snapshots of those tables, which hold no secrets.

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
- Deactivation during a session: the next request returns nothing (RLS). The membership realtime event, or the next 60 s refresh, switches the app to the "access deactivated" screen.
- Password reset never reveals whether an account exists.

## Automated authorization tests

`supabase/tests/rls.sql` (`npm run test:db`) impersonates users exactly as PostgREST does (`set local role authenticated` + `request.jwt.claims`) inside a transaction that is always rolled back. It covers 70+ checks, including:

- unauthenticated access is denied; deactivated and pending users see nothing;
- non-members can't read a group's messages, tasks, checklists, comments or chat-list entry;
- group membership without module grants shows nothing; department membership doesn't grant the department's groups;
- no self role change, no self-grant, no `platform_owners` write, no bootstrap, no internal helper calls;
- author spoofing is overwritten; mentions are filtered;
- no assigning into or moving into inaccessible groups; field-level task rules;
- approvals: wrong reviewer, self-approval, missing comment, double decision, append-only history;
- delegation limits; Platform Owner protection; super admin can't read group messages without membership;
- notifications don't reach outsiders and can't be rewritten;
- invitations: starter access is applied, and only authorized inviters can invite;
- revocation: removing a member hides group messages and tasks immediately, even for the assignee.

## Known limitations

- **Super admins can view every task, including private ones, read-only.** Viewing isn't recorded in the audit log, because reads aren't audited anywhere in Daymark.
- **Changing a password checks the current one in the app only.** See "Changing a password".
- **Super admins can add themselves to any group** (`admin.groups.manage`) and then read it. This is a product decision (2026-10-31): an administrator joining a chat themselves is **not** audited. Adding someone else still is. A chat's member list always shows who is in it.
- Group-scoped `admin.*` grants are not supported; admin permissions are org-wide.
- Permission revocation is noticed within 60 s (or on focus) for module visibility, but the data itself is denied immediately by RLS.
- Realtime DELETE events for `notifications` carry only notification ids.
- No MFA enforcement in-app; configure MFA policies in Supabase if needed.
- No attachments yet, so there are no Storage policies to review.
- The dependency audit reports a `zod` advisory inside `@expo/cli` (build tooling, not shipped in the app). It's waiting on an Expo patch.

## Chat files, chat administration and presence (2026-10-28)

- **Attachments** live in the private `chat-files` bucket under `<chat id>/<random id>/<safe name>`.
  - Storage policies allow uploads only by people who can send in that (non-archived) chat, and reads (signed URLs) only by people who can read it.
  - The bucket enforces 10 MB and an allow-list of types (no SVG/HTML/executables).
  - `messages_before_insert` re-checks that the file exists in that chat's folder and was uploaded by the sender, and copies type and size from Storage.
  - A sent file cannot be deleted; an unsent upload can be removed by its owner, and the composer does so when it closes.
  - Before upload, the sender's device checks that the file's bytes match its type, so a renamed program is refused. This runs on the client, so it stops mistakes and disguised files, not someone calling the Storage API directly. The bucket's type and size rules are the server-side limits; files are only ever served from Storage, with their stored type.
  - JPEG, PNG and WebP are optimized on the sender's device. Re-encoding removes EXIF data, including GPS location, unless the original is kept because it wasn't worth shrinking. Documents and backup restores are stored byte for byte.
- **Web hosting headers** (`vercel.json`): a Content-Security-Policy allowing scripts only from the app's own files and connections only to Supabase, plus `X-Frame-Options: DENY`, `nosniff` and `no-referrer`. The theme script is a separate file so inline scripts can stay forbidden.
- **Chat administration:** `is_org_admin()` = active super admin, or the Platform Owner while an active member.
  - `groups_admin_guard` restricts creating chats and changing a chat's name, description or department label to them.
  - Archiving and membership keep their previous rules.
- **Export:** `export_chat_history()` requires `is_org_admin()` **and** membership of the chat (administrators still never read chats they aren't in), and writes a `groups.export` audit row.
- **Presence:** clients call `heartbeat()` / `presence_leave()` for their own row only.
  - `user_presence` is readable only by `is_org_admin()` in the same organization.
  - `admin_active_users()` computes online (< 75 s), away (< 5 min, background) or offline on the server clock, and lists active members only.

## App lock (2026-10-28)

Everyone must set a 4-digit PIN after signing in. Daymark then locks after 10 minutes without use and when reopened (web: a new tab with no unlocked Daymark tab open; phones: back from the background after 15 s, or a cold start). A sign-in in the last 2 minutes counts as unlocked.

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
- **`admin_delete_message`:** `is_org_admin()` and member of that chat. It removes the row permanently. Replies lose their quote and tasks lose their link (`ON DELETE SET NULL`), and notifications about it go too (`CASCADE`). The audit row records who, whose message and when, never the text.
- **Files:** a chat file is readable only while a message uses it, by its uploader before sending, or by administrators in that chat (who need to see it to remove it). So a deleted message's file is out of reach at once, even if removing it from Storage fails.

## Several assignees (2026-10-31)

`assignee_id` stays the lead; `co_assignees` have the same rights. `task_row_visible_to` is the single visibility check and is closed to clients. RLS calls `task_row_visible`, which only answers for the person asking, so nobody can probe another person's access. Adding someone still needs `tasks.assign`, and they must have access to the task. The people check runs only when people change, so a later update can't fail because someone has since been deactivated.

## Repeating tasks (2026-10-31)

`task_series` is readable by the people who could see one of its tasks and is written only through functions. Creating one needs `tasks.create` (and `tasks.assign` to include others). Managing one needs to be its creator with `tasks.update_own`, or to hold `tasks.assign`.

`generate_due_task_occurrences` runs from `pg_cron` every minute inside the database and can't be called by app users. A unique index on `(series_id, occurrence_at)` makes retries harmless. A run up to 30 minutes late still creates its task; anything older is skipped by decision, and the next one appears on schedule. Times use the series' stored time zone, so 09:00 stays 09:00 through daylight-saving changes.

If someone on a series can no longer work on it, the others continue and the creator is told once. If nobody is left, the task is created unassigned. A creator losing access doesn't stop the series.

## Offline mode (2026-10-31)

Personal, for `is_org_admin()` only, enforced in `set_offline_mode`. Each person controls only their own. While on:

- `messages_select` hides other people's messages created after `offline_since`. The chat list, search, realtime and file access follow automatically because they go through that policy.
- `notify` marks every new notification `held`, and `notifications_select` hides held ones.
- `heartbeat` does nothing, so presence shows offline.
- `group_reads` can't move past `offline_since`, so opening a chat doesn't mark hidden messages as read.

Going online releases everything in one transaction, safe to repeat. Losing administrator access or ownership releases it automatically through triggers. Everyone else is unaffected. This is separate from network loss, which behaves as before.

A backup started while offline still contains everything, because a backup is deliberately complete.

## Chat backup and restore (2026-10-31)

See [CHAT_BACKUP.md](CHAT_BACKUP.md). This deliberately changes the earlier rule that administrators never read chats they aren't in: a backup covers all workspace chats. It is limited to `is_org_admin()`, audited (`chats.backup`, `chats.restore`), and the app's wording says so. Reading messages inside the app still requires membership.

## Administrator view of all tasks (2026-10-31)

A product decision: the workspace owner and administrators can view every task in their own workspace, with its checklist, comments and approval history. It is read-only.

- **Only the SELECT rules widened.** `tasks_select` adds `organization_id = current_org_id() and is_org_admin()`. `checklist_select`, `comments_select` and `reviews_select` use `can_view_task`.
- **Writing is unchanged.** `task_row_visible`, `can_read_task` and `can_edit_task` keep the old rule, so update, delete, comment and checklist policies still need real access to the task. So do `submit_task_for_review` and `decide_task_review`.
- **It reveals tasks, not chats.** A task in a chat the administrator hasn't joined doesn't reveal the chat's messages, and its source-message card stays hidden.
- **Notifications are unchanged.** `notify` still uses `task_row_visible_to`, so nobody is told about tasks they can only view.
- **The app shows it as view-only.** It asks `can_read_task` to choose what to offer, and the database decides either way.

`supabase/tests/rls.sql` covers this: administrators can read but can't edit, delete, comment on or change the checklist of such a task, can't see another workspace's tasks, and managers and members gain nothing.

## Push notifications (2026-11-02)

Web push, for every chat message and every notification. Decisions and rollout are in [PUSH_NOTIFICATIONS_PLAN.md](PUSH_NOTIFICATIONS_PLAN.md).

- **Nothing private leaves the database.** `push_text` gives fixed wording per type, and `push_claim` never selects a title, message, chat name or person's name. Links hold only ids, and the screens they open re-check access. Payloads are also encrypted to the browser (RFC 8291), so push services can't read them.
- **Checked twice.** `notify` and the triggers decide what is queued. `push_still_allowed` checks active membership, Do not disturb, preferences, `task_row_visible_to`, chat access and read state again just before sending.
- **Do not disturb.** Held notifications are never queued, and plain-message pushes are dropped while it's on. Turning it off sends no pushes; everything waits in the app.
- **Closed tables.** The app can't read or write `push_subscriptions` or `push_queue` directly. `push_claim` and `push_settle` are for `service_role` only.
- **No calling arbitrary addresses.** The sender posts to whatever address a browser registered, so `register_push_subscription` accepts only Google, Mozilla, Apple and Microsoft push services. Clients also lose `pg_net` access (`revoke` in the migration, tested).
- **Secrets.** The VAPID private key is held only in Edge Function secrets. The function deploys with JWT verification off and is woken by `push_wake_secret`, a low-value secret in Vault, because `pg_net` keeps request headers in a table until sent. That secret protects only against early wakes: the call takes no input, so nobody can inject text or recipients. The service-role key never passes through `pg_net`.
- **Removal.** Sign-out and Switch off remove this browser, Sign out everywhere removes all of yours, and deactivation or removal deletes them by trigger. Signing in on a shared browser moves its subscription to the new person. A push service answering 404 or 410 removes it, and anything unseen for 90 days is removed.

**Known limit:** signing out with no network may leave a subscription in place, so neutral alerts can continue until the next sign-in there, the next 404 or 410, or the 90-day cleanup.

## Changing a password (2026-10-31)

Security → Change password asks for the current password. The app checks it by signing in with a throwaway client, so this device's session isn't touched.

This is a check in the app, not a server rule: someone holding a stolen session could still call Supabase's update endpoint directly. App lock reduces that risk. To enforce it on the server, turn on the Supabase Auth setting that requires the current password, after testing that the recovery and invitation links still work with it on. Those flows have no current password to give, so they don't ask for one.

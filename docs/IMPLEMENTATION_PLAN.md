# Implementation Plan

## Stack (new repository, so the master prompt's default applies)

- Expo SDK 58 · React Native 0.88 · React Native Web · Expo Router 58 (routes in `src/app`) · TypeScript strict
- Supabase (Auth, Postgres + RLS, Realtime, one Edge Function for invitations)
- TanStack Query for server state. No other state library.
- Styling: React Native `StyleSheet` plus tokens from `src/theme`. No CSS framework.
- Icons: `lucide-react-native`. Fonts: Inter and Plus Jakarta Sans via `@expo-google-fonts`.
- Tests: `jest-expo` and `@testing-library/react-native` for unit/component tests. SQL RLS tests run in a rolled-back transaction (`npm run test:db`).
- Forms: plain controlled inputs plus small validators in `src/lib/validation.ts`. React Hook Form and Zod were skipped because the forms are small and the database constraints are authoritative.

## Phases

| Phase | Scope |
|---|---|
| 1. Foundation | Scaffold, tokens, light/dark/system theme, responsive shell, error boundary, env validation |
| 2. Auth | Supabase client, session provider, sign in, forgot/reset password, accept invitation, pending/deactivated screens, sign out |
| 3. Database | `supabase/migrations/*` with schema, helper functions, RLS, triggers, notifications, audit, owner bootstrap, plus an SQL test matrix |
| 4. Core modules | Home, Tasks (list/create/edit/detail/checklist/comments), Chats (list/thread/send/realtime/convert to task), Calendar agenda, Notifications |
| 5. Workflows | Approvals (submit/approve/request changes), Profile & preferences, Admin (members, invitations, departments, groups, access grants, audit log) |
| 6. Quality | Lint, typecheck, unit tests, DB tests, web export, responsive QA in the browser, docs |

## Data model (see `supabase/migrations`)

`organizations`, `profiles`, `platform_owners`, `organization_members`, `invitations`, `departments`, `department_members`, `groups`, `group_members`, `group_reads`, `permission_grants`, `messages`, `tasks`, `task_checklist_items`, `task_comments`, `task_reviews` (append-only), `notifications`, `audit_logs`.

Deliberately not created:
- A `conversations` table. Groups are the conversations.
- `message_reactions`, `task_attachments`, and a mentions table. Mentions are a validated `uuid[]` on `messages`.
- A department scope on tasks. Departments label groups and people; they never grant access.

## Permission model (summary — full detail in `SECURITY_MODEL.md`)

- Org roles: `super_admin`, `manager`, `member`. `platform_owners` is a separate table that only a database superuser can write.
- Every active member gets a small baseline: `home.read`, `profile.*`, `notifications.*`. `super_admin` additionally gets every module and admin permission. Everything else comes from explicit rows in `permission_grants`, optionally scoped to a group.
- Group content (messages, group tasks, member list) also requires **group membership**, whatever the role.
- `src/lib/permissions.ts` mirrors the catalog for UI visibility only. RLS is the security boundary.

## Test strategy

- Unit: permission catalog and navigation filtering, validators, date bucketing, theme resolution and persistence, token contrast.
- Component: sign-in validation, theme preference control.
- Database: `supabase/tests/rls.sql`. It creates fixture users inside a transaction, impersonates them with `set local role authenticated` and `request.jwt.claims`, asserts allow/deny cases, then rolls back.
- Manual: responsive and accessibility checklist in `docs/TESTING.md`.

## Implementation status (2026-10-31, simplicity pass)

Phases 1 to 6 of [DAYMARK_SIMPLICITY_AUDIT.md](DAYMARK_SIMPLICITY_AUDIT.md) are built, apart from the items held for a later decision. Its last section lists what was done, held and verified.

## Implementation status (2026-10-31)

Offline mode, message editing and deletion, chat backup and restore, several assignees and repeating tasks are built and applied to `original-project`. Behavior is in [SECURITY_MODEL.md](SECURITY_MODEL.md) and [CHAT_BACKUP.md](CHAT_BACKUP.md), and the checks to run are in [TESTING.md](TESTING.md).

- **Verified on the live project in a browser with one administrator account:** the scheduler creating a repeating task on the minute; a series being edited and stopped; going offline and back; editing and deleting a message; a backup with a file; refusal of damaged, non-backup and already-restored files; and a restore (with its file, at its original time, with no notification) followed by an undo.
- **Not yet verified:** the two-person Offline check (a teammate's message hidden, then delivered), a signed-in member being refused in the app rather than in `rls.sql`, and native builds.

## Implementation status (2026-10-27)

### Built

- **Phases 1–5 are implemented** with real Supabase queries. No mock data and no fake actions.
  - Auth: sign in, forgot password, reset password, accept invitation, pending and deactivated screens, sign out (this device or everywhere).
  - Shell: desktop sidebar (collapsible; icon-only on tablet) and mobile bottom tabs, with More, filtered by permissions.
  - Home, Tasks (list, filters, sort, search, paging, create/edit, detail, checklist, comments, delete), Chats (split view at ≥1024 px, history paging, realtime, optimistic send with retry, replies, @mentions, message → task, group info and management), Calendar (week strip + agenda), Approvals, Notifications, Profile / Preferences / Security.
  - Admin: members, invite, member detail and access editor, departments, groups, audit log.
- **Database:** 2 migrations applied to the configured Supabase project. They are idempotent: re-applied twice with no errors.
- **Edge Function:** `invite-member` is written but **not deployed**, because that needs a Supabase access token (see SETUP §6).

### Checks run in this session

| Command | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run lint` | pass (0 problems) |
| `npm run format:check` | pass |
| `npm test` | 57/57 pass (4 suites) |
| `npm run test:db` | 78/78 RLS checks pass on the real project (rolled back) |
| `npm run build:web` | pass (`dist/`) |
| `npm audit --omit=dev` | 3 high, one transitive `zod` advisory in `@expo/cli` (tooling, not shipped). The suggested fix downgrades Expo, so it was not applied |
| Browser (dev server, placeholder env) | Sign-in renders in dark and light themes; empty-submit validation; keyboard focus ring; signed-out deep link `/tasks` → `/sign-in`; 375 px layout |

### Not verified (and why)

- **Signed-in screens in a browser:** the anon/publishable key wasn't provided, so the app couldn't talk to the project. The code compiles and is lint-clean, and the data rules behind it are covered by the RLS suite. A live run of every screen is still owed (TESTING.md checklist).
- **Native iOS/Android:** not run on a device or simulator. Native-only paths (date picker, deep-link session) are untested.
- **Invite emails:** need the function deployed and SMTP / rate limits configured.

### Next concrete steps

1. Put `EXPO_PUBLIC_SUPABASE_URL` and the anon key in `.env`, then `npm run web`.
2. Bootstrap the Platform Owner (SETUP §5) and deploy `invite-member` (SETUP §6).
3. Walk the manual QA checklist in TESTING.md with three test accounts. Fix anything found.
4. Add Playwright end-to-end smoke tests against a staging project (sign-in → create task → submit → approve).
5. Optional features: attachments (private Storage bucket + policies), a month grid on desktop, scheduled deadline reminders via `pg_cron`.

## Follow-up (2026-10-28): install, audit, auth integration, Super Admin

### Issues found

| # | Issue | Root cause |
|---|---|---|
| 1 | Dozens of `npm WARN EBADENGINE` | The machine runs Node 25.9.0. Metro 0.87 / RN 0.88 / Expo 58 declare `^22.13.0 \|\| ^24.3.0 \|\| >=26.0.0`. Checked against the lockfile: 50 packages reject 25.9, **0** reject 24.x or 22.13+ |
| 2 | `npm error Missing script: "dev"` | Expo projects expose `start`/`web`; no `dev` alias existed |
| 3 | 3 "high" audit findings | One advisory (GHSA-mrhx-c7xc-m3w5, `zod <4.6.6`) reported on 3 nodes: `zod` ← `@expo/cli` ← `expo`. A second path came from `eslint-plugin-react-hooks` |
| 4 | No live auth | No `.env` with the project URL + publishable key; native session stored in plain AsyncStorage; no Super Admin provisioning path |

### Fixes

1. Added `.nvmrc` (24), `.node-version` (24.22.1) and `engines` in package.json; docs cover Windows install/switch. Verified `npm install` under Node 24.22.1: **0 EBADENGINE warnings**. No forced installs, no version juggling.
2. Added `npm run dev` → `expo start --web` (a real command). `start`/`web`/`android`/`ios` are unchanged.
3. Scoped override `eslint-plugin-react-hooks → zod 4.6.6`, within that package's declared `^3.25 || ^4` range. The `@expo/cli` path **remains**: it pins `zod ^3.25.76`, no patched 3.x exists, and we're on the newest SDK-58 `@expo/cli` (58.1.15). npm's "fix" downgrades to Expo 54 (a breaking major), so it was rejected. Exposure: CLI-only dev tooling validating local config. It isn't in the app bundle and isn't reachable by users. Action: take the next Expo 58 patch that bumps `@expo/cli`.
4. Auth:
   - `src/lib/config.ts` rejects missing values, bad URLs and **secret/service-role keys** in the client.
   - `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, with `…_ANON_KEY` as a fallback name.
   - Native sessions moved to `expo-secure-store` (chunked, `src/lib/secureStorage.ts`).
   - Forced password-change gate.
   - New migration `20261028000001_super_admin_provisioning.sql`.
   - `scripts/provision-super-admin.mjs`.

### Verification status

| Item | Status |
|---|---|
| Node 24 install / `expo install --check` / `expo-doctor` | Done: 0 EBADENGINE, "Dependencies are up to date", 20/20 checks |
| typecheck / lint / prettier / jest (64) / web export | Pass (under Node 24) |
| Migration applied to `original-project` (twice, idempotent) + 93 RLS checks | Pass |
| `npm run dev` serves the sign-in page; signed-out `/admin/members` → `/sign-in` | Verified (placeholder client config) |
| **Live sign-in against Supabase** | **Not verified.** The publishable key hasn't been provided |
| **Super Admin account** | **Not created.** No Auth user exists for the email yet. Creating it requires the service-role key and the password/invite choice, which belong in the local `.env.provision` (SETUP §6) |

### Setup completed on the live project (2026-10-27, with the owner signed in to the dashboard)

- `.env`: project URL and publishable key filled in (gitignored). The app connects and shows the sign-in page against the real project.
- Auth → Sign In / Providers: **public sign-ups disabled**. Verified via `GET /auth/v1/settings` → `disable_signup: true`.
- Auth → URL Configuration: Site URL `http://localhost:8081`; redirect URLs `http://localhost:8081/account/reset-password`, `http://localhost:8081/account/accept-invitation`, `daymark://account/reset-password`, `daymark://account/accept-invitation`.
- Invitation sent from the dashboard to the Super Admin email. The Auth user was created and the link was opened 21 s later, before the app was running.
- `provision_org_super_admin` run as the database owner. Verified in the database: membership `super_admin` / `active` in organization **Daymark**, not Platform Owner, forced password set **on**, audit row written.
- Node 24.22.1 installed with fnm and set as fnm's default. The shell hook in the PowerShell profile is left for the owner to add.
- **Still pending:** the owner sets a password ("Forgot password?" on the sign-in page) and signs in. Live sign-in hasn't been observed yet. The invite-member Edge Function isn't deployed.

## UI refinement + profile photos (2026-10-27)

See `docs/UI_REDESIGN_AUDIT.md` for the reference analysis and rules.

- **Tokens:** warmer canvas that separates from cards; new semantic roles (`selected`/`onSelected` ink, `info`/`infoSurface`, `disabled`); radii 6/14/20/24/pill; size and motion tokens; tuned dark layers. All text pairs are AA-tested in both themes.
- **Primitives:** pill buttons with a new `ink` variant; round `IconButton` variants (`surface`, `ink`, `primary`); 48 px inputs; pill search; ink-selected segmented controls and chips; large titles on top-level headers with round back buttons on detail pages; sentence-case section titles; sheets with a grab handle; circular `Avatar` with photo, initials and error fallback.
- **Shell:** floating capsule bottom nav (in layout flow, so it never covers content); ink active pill in the sidebar; avatar + bell in the mobile header.
- **Screens:** Home hero + "Today" card; task cards; calendar day tiles; chat bubbles and pill composer; Profile photo section. Everything else inherits the primitives.
- **Behavior fixes made along the way:** duplicated calendar day headers ("Thu, Oct 29 · Thu, Oct 29").
- **Photos:** `20261029000001_profile_photos.sql` (applied); `expo-image-picker` added via `expo install`. Upload/preview/change/remove are on Profile.
- **Verified:** typecheck, lint, prettier, jest 83/83, DB 102/102, web export, expo-doctor 20/20. In the browser (signed-in owner account): Home, Tasks, Chat, Calendar, Profile, Preferences and Members at 375 px light; Home, Profile and Chat at 375 px dark; Home, Chat split view and Tasks at 1366 px dark; Calendar at tablet width.
- **Not verified:** an actual photo upload in the browser (the file dialog can't be automated here; Storage policies and validation are tested at the DB and unit level). Native iOS/Android not run.

## Color themes, glass, motion, charts (2026-10-27)

See the "Themes" section of `docs/UI_REDESIGN_AUDIT.md`.

- **Themes:** registry of color themes (Daymark, YY) × appearance (System/Light/Dark), chosen independently, stored locally and in `profiles.color_theme` / `theme_preference` (migration `20261030000001_color_theme.sql`, applied).
- **Glass:** `Glass` primitive on the floating bottom nav and sheet backdrops only; opaque fallback for native, unsupported browsers and reduced transparency.
- **Motion:** press scale, chart grow-in, sheet slide; all disabled under reduced motion.
- **Data-backed UI:** Home "Your week" card (completion %, 7-day completed chart, open-by-status bar) and checklist progress on task cards. Source: the signed-in user's own RLS-visible tasks only.
- **Verified:** prettier, typecheck, lint, jest 150/150, DB 102/102, web export, expo-doctor 20/20. Browser: YY light + dark and Daymark dark on Home, Tasks (+ filter sheet), Calendar, Profile, Preferences; desktop Home at 1366 px.
- **Not verified:** the frosted (blurred) path visually, because the test browser reports `prefers-reduced-transparency: reduce`, so the fallback rendered; native iOS/Android.

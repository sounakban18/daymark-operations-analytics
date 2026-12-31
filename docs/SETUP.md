# Setup

Use your own Supabase project. Replace every occurrence of `your-project-ref` with its project reference before running the examples.

## 1. Node.js version (required)

Daymark is an **Expo SDK 58** app (React Native 0.88, Metro 0.87). Those packages declare `node: ^22.13.0 || ^24.3.0 || >=26.0.0`, and Supabase JS needs `>=22`. **Node 25 is not supported.** It installs, but prints dozens of `EBADENGINE` warnings and is outside what Expo tests.

Use **Node 24 LTS** (pinned in `.nvmrc` / `.node-version`; `package.json` `engines` allows `^22.13.0 || ^24.3.0`).

Windows options (pick one):

```powershell
# nvm-windows (https://github.com/coreybutler/nvm-windows/releases)
nvm install 24
nvm use 24

# or fnm (reads .node-version automatically)
winget install Schniz.fnm
fnm install
fnm use

# or replace the system install
winget install OpenJS.NodeJS.LTS
```

Check with `node -v`: it must print `v24.x`. Then reinstall so the lockfile and binaries match:

```bash
npm ci
```

## 2. Environment

```bash
cp .env.example .env
```

| Variable | Value | Exposure |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | `https://your-project-ref.supabase.co` | Public (bundled) |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Dashboard → Project Settings → API Keys → **Publishable key** (`sb_publishable_…`), or the legacy **anon** key | Public (bundled) |

`EXPO_PUBLIC_SUPABASE_ANON_KEY` is accepted as a fallback name. Everything prefixed `EXPO_PUBLIC_` ships inside the app. The app **refuses to start** if the key is a secret/service-role key, and shows a setup screen if either value is missing. It never falls back to fake sign-in.

**Server-only values** (never `EXPO_PUBLIC_`, never committed): `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY`, `DATABASE_URL`, `SUPER_ADMIN_INITIAL_PASSWORD`. They're used only by the scripts in `scripts/`.

## 3. Run

| Command | What |
|---|---|
| `npm run dev` | Expo dev server + web → **http://localhost:8081** (the port Expo prints; it uses another if 8081 is taken) |
| `npm start` | Expo dev server with the platform menu (press `w` for web, `a` for Android) |
| `npm run web` / `android` / `ios` | Platform targets (iOS tooling requires macOS) |
| `npm run build:web` | Static SPA in `dist/` (serve with an SPA fallback to `index.html`) |

Native runs need a **development build** (`npx expo run:android`), not Expo Go, because the app uses `expo-secure-store`, `expo-image-picker` and the native date picker.

## 4. Database migrations

Migrations live in `supabase/migrations/` and are idempotent. Apply them in filename order:

| File | Contents |
|---|---|
| `20261027000001_schema.sql` | Tables |
| `20261027000002_security.sql` | Helpers, RLS, triggers, RPCs |
| `20261028000001_super_admin_provisioning.sql` | `provision_org_super_admin`, forced password change |
| `20261029000001_profile_photos.sql` | `profiles.avatar_path`, public `avatars` bucket, Storage policies |
| `20261030000001_color_theme.sql` | `profiles.color_theme` (checked list) |
| `20261031000001_members_admin.sql` | Only administrators change an administrator's status; departments on invitations |
| `20261101000001_more_color_themes.sql` | Allows the Ocean, Forest and Dusk color themes |
| `20261103000001_chat_files_admin_presence.sql` | Private `chat-files` bucket + attachment columns; only owner/administrators create chats, edit chat details, export (audited); presence heartbeat + `admin_active_users()` |
| `20261104000001_app_lock.sql` | App lock: hashed 4-digit PIN with attempt limits; WebAuthn devices and single-use challenges (no direct client access) |
| `20261105000001_message_edit_delete.sql` | Edit your own message for 15 minutes; administrators delete permanently; administrators joining a chat are no longer audited |
| `20261106000001_task_assignees_series.sql` | Several assignees per task; repeating tasks; enables `pg_cron` and schedules the generator every minute |
| `20261107000001_offline_mode.sql` | Personal Offline mode: hides new messages, holds notifications, hides presence |
| `20261108000001_chat_backup.sql` | Signed chat backup and add-only restore; creates the signing key in Vault |
| `20261109000001_admin_task_oversight.sql` | The workspace owner and administrators can view every task, read-only |
| `20261110000001_push_notifications.sql` | Web push: subscriptions, queue and wake; deadline reminders with the app closed. See section 10 to enable delivery |
| [`20261111000001_task_series_catch_up.sql`](../supabase/migrations/20261111000001_task_series_catch_up.sql) | Recover pending repeating tasks after downtime using the existing scheduler |
| [`20261112000001_push_delivery.sql`](../supabase/migrations/20261112000001_push_delivery.sql) | Provision Web Push keys in Vault and restrict test alerts to the caller’s current device |

On a new project, apply every migration listed above. Repeating tasks use `pg_cron`. The chat backup migration creates its signing key in Supabase Vault. Neither needs a new secret or setting.

**Upgrading an existing project.** Apply missing migrations in order. If all earlier migrations are installed, run just the catch-up migration in the SQL Editor. No new cron job or app build is required. A Git push alone does not update a deployed database.

Once the scheduler resumes, each selected series processes up to seven pending dates per minute, oldest first. Deadlines keep their original offsets, so some tasks may appear overdue. Wait for recovery before rescheduling. Stopping a series cancels any remaining dates. The migration leaves dates already skipped by the old scheduler untouched. Review historical gaps manually to avoid recreating deliberately deleted tasks.

Choose one migration method.

- SQL Editor: paste each file in order and run.
- Bundled runner: `DATABASE_URL='postgresql://postgres:<url-encoded password>@db.<ref>.supabase.co:5432/postgres' npm run db:migrate` (export the variable in your shell instead of saving it).
- Supabase CLI: `npx supabase link --project-ref your-project-ref` then `npx supabase db push`.

Verify authorization with `npm run test:db`. It runs the full RLS matrix, including the app-lock checks, in a transaction that is always rolled back.

## 5. Supabase Auth dashboard settings

Authentication → **Sign In / Providers → Email**
- Email provider: enabled, password sign-in enabled.
- **Allow new users to sign up: OFF.** There is no self-registration. Accounts come only from admin invitations or the provisioning script (both use the service role, which bypasses this switch).
- Confirm email: ON (invite links confirm the address).

Authentication → **Policies / Passwords**: minimum length **8** or more (the app enforces 8); enable leaked-password protection if available.

Authentication → **URL Configuration**

| Setting | Development | Production (replace the domain) |
|---|---|---|
| Site URL | `http://localhost:8081` | `https://daymark.example.com` |
| Redirect URLs | `http://localhost:8081/account/reset-password` | `https://daymark.example.com/account/reset-password` |
| | `http://localhost:8081/account/accept-invitation` | `https://daymark.example.com/account/accept-invitation` |
| | `daymark://account/reset-password`, `daymark://account/accept-invitation` (native) | same |

The app requests exactly these paths: forgot password → `/account/reset-password`, invitations → `/account/accept-invitation`.

Authentication → **SMTP**: the built-in sender is heavily rate-limited (a few emails per hour). Configure a custom SMTP provider before inviting a team. **Rate limits**: keep the defaults or tighten them.

## 6. First Organization Super Admin (one time)

This is a trusted, server-side step. It never runs on install or start.

1. Create `.env.provision` from the example (the file is gitignored):
   ```bash
   cp .env.provision.example .env.provision
   ```
   Fill in `SUPABASE_URL=https://your-project-ref.supabase.co`, the **service_role / secret** key (Dashboard → Project Settings → API Keys), `SUPER_ADMIN_EMAIL`, `ORG_NAME` (needed because no organization exists yet), and `INVITE_REDIRECT_URL=http://localhost:8081/account/accept-invitation`.
2. Run it with Node 24.

   **Recommended (invitation, no shared password):**
   ```bash
   npm run provision:super-admin
   ```
   This emails an invitation. The person opens it, lands on `/account/accept-invitation`, and sets their own password.

   **Alternative, with an explicit initial password:**
   ```bash
   npm run provision:super-admin -- --password
   ```
   Leave `SUPER_ADMIN_INITIAL_PASSWORD` empty to be prompted with hidden input. Sign-in then works immediately, but the app blocks everything until the password is changed. The server only clears that block once the stored password hash actually changes.
3. The script:
   - checks whether the Auth user already exists, and asks you to type the email to confirm before touching an existing account;
   - creates or invites the user;
   - calls `provision_org_super_admin`, which creates the organization if none exists, makes the user an **active Organization Super Admin** (not Platform Owner) and writes an audit entry;
   - reads the membership back to verify it.
4. Delete the secrets file and rotate anything that leaked:
   ```bash
   rm .env.provision
   ```
   ```powershell
   Remove-Item .env.provision
   ```
   If a password or key was ever pasted into a chat or ticket, treat it as exposed: change the password after the first sign-in, and rotate the key under API Keys.

**Recovery:** if the Auth user exists but has no membership, for example because the script was interrupted, re-run the script. It's idempotent and detects the existing user. To revoke, set the membership status to `deactivated` in Administration → Members, or delete the user in Authentication → Users.

**Platform Owner (optional, separate):** `select public.bootstrap_platform_owner('<email>', '<org name>');` in the SQL Editor. It's superuser-only, one-time, and not needed for normal administration.

## 7. Invitations for everyone else (Edge Function)

```bash
npx supabase login
npx supabase link --project-ref your-project-ref
npx supabase functions deploy invite-member
```

The function inserts the invitation with the **caller's** JWT, so RLS decides whether they may invite. It then uses the platform-injected service role only to send the Auth invite email. It reads either the legacy `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` or the newer `SUPABASE_PUBLISHABLE_KEYS` / `SUPABASE_SECRET_KEYS` variables. Re-deploy after changing `supabase/functions/invite-member/index.ts`. If it isn't deployed, Invite says so explicitly instead of "Something went wrong".

If an email scanner opens an invitation link before the person does, the link is used up. The person can still set a password with **Forgot password?** on the sign-in page, because the account already exists. The invitation page says this.

## 8. App lock biometrics (Edge Function)

```bash
npx supabase functions deploy app-lock
```

The function verifies WebAuthn unlocks (Windows Hello, Touch ID, Android screen lock). The PIN works without it.

- **Web addresses.** WebAuthn works only on HTTPS or localhost, and each registration is tied to the address it was made on.
  - With no configuration, the function accepts `http://localhost` and `127.0.0.1` on any port.
  - For production, add a secret under Edge Functions → Secrets that lists every address people use:
    ```
    APP_LOCK_ORIGINS=https://daymark.example.com,http://localhost:8081
    ```
  - The list replaces the localhost default, so include localhost if you still develop against this project.
  - If the domain changes later, people turn biometrics on again at the new address. Their PIN keeps working in the meantime.
- **Phones** need a development build, because `expo-local-authentication` is a native module. The Face ID permission text is in `app.json`.

## 9. Deploying the web app (GitHub and Vercel)

Vercel serves the built web app as static files. Everything else stays on Supabase: database, sign-in, files, realtime, scheduled jobs and Edge Functions. The iPhone and Android apps are built separately with EAS when you're ready.

`vercel.json` runs `npm ci`, checks the production client configuration and runs `npm run build:web`. It serves `dist` with a deep-link rewrite, security headers and long caching for hashed files.

**GitHub**

1. Run `git status` and confirm `.env` and `.env.provision` are not listed.
2. Review the staged files for credentials, backups and personal data before publishing the repository.

**Vercel**

1. Import the repository. Leave the framework preset as "Other"; `vercel.json` supplies the rest.
2. Project Settings → Build and Deployment → Node.js Version: **24.x**.
3. Project Settings → Environment Variables, for **Production only**:
   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

   These are compiled into the build, so changing one needs a redeploy. Never add the service-role or secret key, or the database password, to Vercel.
4. Deploy, and note the address Vercel gives you.

Keep Vercel system variables enabled so the build can identify Production via `VERCEL_ENV`. The production check stops the build if either public value is missing or rejected by the client validator. It does not test connectivity. Previews without values can still build and show the setup notice.

**If a deployed site shows “Daymark needs to be configured”**, check the two names above and their Production scope. Local `.env` files are excluded from Git. Save the settings and redeploy the latest production commit without reusing the build cache. Open `/sign-in` in a fresh tab to verify. Previously built deployments keep their original settings.

**Supabase, once you know the address** (see sections 5 and 8)

1. Authentication → URL Configuration: set the Site URL to the address, and add `<address>/account/reset-password` and `<address>/account/accept-invitation` to the Redirect URLs. Keep the localhost entries while you still develop against this project.
2. Edge Functions → Secrets: set `APP_LOCK_ORIGINS` to the address plus any localhost addresses you use. Until then, biometric unlock isn't available there, but the PIN works.
3. Authentication → SMTP: set up an email provider before inviting people. The built-in sender allows only a few emails per hour.
4. Check the project's plan. Free projects pause when inactive, which also stops repeating tasks.

**If you ever use a custom Supabase domain**, add it to `connect-src` and `img-src` in the `Content-Security-Policy` in `vercel.json`, or the app won't be able to reach it.

## 10. Push notifications (Edge Function)

Web push needs an HTTPS address, so section 9 comes first. **Choose the final address before telling people to turn this on:** browser permission belongs to a web address, and moving later means everyone turns push on again. Background and decisions are in [PUSH_NOTIFICATIONS_PLAN.md](PUSH_NOTIFICATIONS_PLAN.md).

1. Apply both push migrations from section 4. They install the notification queue, schedules, sender helpers and subscription checks.
2. Deploy the two files in `supabase/functions/send-push`. The sender authenticates database requests with the wake secret and checks user tokens itself for device tests.

   ```bash
   npx supabase functions deploy send-push --project-ref your-project-ref --no-verify-jwt
   ```

3. For a new installation, replace the contact URL and project reference below and run this once in Supabase SQL Editor. The contact URL must identify a way to reach the operator of your installation. The first authenticated wake generates a signing pair inside the sender and stores it in Supabase Vault.

   ```sql
   select vault.create_secret('https://example.com/contact', 'push_vapid_subject', 'Web Push contact');
   select vault.create_secret('https://your-project-ref.supabase.co/functions/v1/send-push', 'push_function_url', 'Wake Daymark push');
   select public.push_wake();
   ```

4. Check that `GET /functions/v1/send-push` on the Supabase host returns only a `publicKey`. Daymark retrieves it when the user signs in. Leave `EXPO_PUBLIC_VAPID_PUBLIC_KEY` unset in Vercel for automatic discovery. A build-time override must match the sender.
5. Open Daymark in Chrome on Android. Go to **Profile → Notifications**, enable **Push notifications on this device**, then tap **Send test notification**. Wait 30 seconds between tests. The confirmation means the push provider accepted the request. Check the phone for the banner and test a regular event from a second account with Daymark closed.

Existing installations can keep all three Edge Function secrets (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`). A complete set overrides Vault. Partial configuration stops delivery. To create a replacement set, use `npm run push:keys -- you@example.com`, upload with `npx supabase secrets set --env-file .env.push` for your project, then remove the local secret file.

**To pause automatic alerts**, remove the wake URL. Messages keep working. Queued pushes expire after an hour. The manual device test still works.

```sql
delete from vault.secrets where name = 'push_function_url';
```

**To check on it,** this should return 0. Anything else means the function is failing, so look at its logs:

```sql
select count(*) from public.push_queue where queued_at < now() - interval '10 minutes';
```

After rotating keys, remove or update any build-time override. Browsers resubscribe when Daymark reopens.

**iPhones and iPads** get push only from Daymark added to the Home Screen (Share → Add to Home Screen, iOS 16.4 or later) and opened from there. Preferences says so.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `npm error Missing script: "dev"` | Pull the latest `package.json`; `npm run dev` now runs `expo start --web` |
| Many `EBADENGINE` warnings | You're on Node 25. Switch to Node 24 (§1) and run `npm ci` |
| "Daymark needs to be configured" | `.env` is missing or uses a secret key. Fix it and restart the dev server |
| "Waiting for activation" after sign-in | The account authenticated but has no active membership. Expected for uninvited users; an admin must activate them |
| Reset/invite link says "not valid" | The link expired or was used, or its URL is missing from Redirect URLs (§5) |
| `ENETUNREACH` running db scripts | The direct DB host is IPv6-only; use the Session pooler string from Dashboard → Connect |
| `node: .env.provision: not found` | Create it from `.env.provision.example` (§6) |
| No push switch in Preferences | Use a supported browser with HTTPS. On iPhone, launch Daymark from the Home Screen (§10) |
| Push is on but nothing arrives | Send a test in Profile → Notifications. If accepted, check Chrome’s Android notifications, banner settings and Do Not Disturb. If only automatic pushes fail, check the wake URL, schedules, preferences and sender logs (§10) |

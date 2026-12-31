// One-time, server-side provisioning of the first Organization Super Admin.
// NOT part of the app bundle, never run on install/start.
//
//   node --env-file=.env.provision scripts/provision-super-admin.mjs [--password] [--yes]
//
// Default mode: sends a Supabase invitation email; the person sets their own
// password via /account/accept-invitation (nothing secret passes through here).
// --password: sets an initial password (from SUPER_ADMIN_INITIAL_PASSWORD or a
// hidden prompt) and forces a password change at first sign-in.
//
// Secrets are read from environment variables only and are never printed.
import { createClient } from '@supabase/supabase-js';
import { createInterface } from 'node:readline';

const args = new Set(process.argv.slice(2));
const usePassword = args.has('--password');
const assumeYes = args.has('--yes');

const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};

// ── validate environment ──
const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
const email = (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
const orgName = (process.env.ORG_NAME || '').trim();
const redirectTo = process.env.INVITE_REDIRECT_URL || '';

if (!/^https:\/\/[^\s/]+$/.test(url)) fail('SUPABASE_URL must be https://<project-ref>.supabase.co');
if (!serviceKey) fail('SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) is required');
if (Object.entries(process.env).some(([k, v]) => k.startsWith('EXPO_PUBLIC_') && v === serviceKey)) {
  fail('The service-role key is also set in an EXPO_PUBLIC_ variable. Remove it from client config and rotate it.');
}
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('SUPER_ADMIN_EMAIL is missing or invalid');
if (!usePassword && !/^https?:\/\/.+\/account\/accept-invitation$/.test(redirectTo)) {
  fail('INVITE_REDIRECT_URL must point to <app origin>/account/accept-invitation and be listed in Supabase Auth → Redirect URLs');
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Mute echo: print the prompt once, swallow everything typed afterwards.
      rl._writeToOutput = (s) => {
        if (s.includes(question)) process.stdout.write(question);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function confirm(message) {
  if (assumeYes) return;
  const answer = await ask(`${message}\nType the email address to continue: `);
  if (answer.trim().toLowerCase() !== email) fail('Not confirmed. Nothing was changed.');
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function findUser() {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) fail(`Could not list users: ${error.message}`);
    const hit = data.users.find((u) => (u.email || '').toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 1000) return null;
  }
  return null;
}

async function main() {
  console.log(`Project: ${url}`);
  console.log(`Account: ${email}`);
  console.log(`Mode:    ${usePassword ? 'initial password + forced change' : 'invitation email'}\n`);

  let user = await findUser();
  let requireChange = false;

  if (user) {
    console.log(`• Auth user already exists (created ${user.created_at}, ${user.last_sign_in_at ? 'has signed in' : 'never signed in'}).`);
    await confirm('This will grant the existing account the Organization Super Admin role.');
    if (usePassword) {
      await confirm('--password will REPLACE the existing password for this account.');
      const password = await readPassword();
      const { error } = await admin.auth.admin.updateUserById(user.id, { password });
      if (error) fail(`Could not set password: ${error.message}`);
      requireChange = true;
      console.log('• Password replaced (not shown). A change will be required at next sign-in.');
    }
  } else if (usePassword) {
    const password = await readPassword();
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) fail(`Could not create user: ${error.message}`);
    user = data.user;
    requireChange = true;
    console.log('• Auth user created with an initial password (not shown).');
  } else {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
    if (error) fail(`Could not send invitation: ${error.message}`);
    user = data.user;
    console.log('• Invitation email sent. The person sets their own password from the link.');
  }

  // Trusted DB operation (service_role only). Membership/role come from here,
  // never from user_metadata.
  const call = (allowExisting) =>
    admin.rpc('provision_org_super_admin', {
      p_user_id: user.id,
      p_org_name: orgName || null,
      p_require_password_change: requireChange,
      p_allow_existing: allowExisting,
    });
  let { data: result, error } = await call(false);
  if (error && /already has a .* membership/.test(error.message)) {
    await confirm(`Existing membership found (${error.message}).`);
    ({ data: result, error } = await call(true));
  }
  if (error) fail(`Provisioning failed: ${error.message}`);

  // Verify from the database what the app will load after sign-in.
  const { data: m, error: vErr } = await admin
    .from('organization_members')
    .select('role, status, organization_id, organizations(name)')
    .eq('user_id', user.id)
    .single();
  if (vErr || m.role !== 'super_admin' || m.status !== 'active') fail('Verification failed: membership is not an active super_admin.');
  console.log(`\n✓ ${email} is an active Super Admin of "${m.organizations?.name}" (${m.organization_id}).`);
  console.log(
    `  Platform Owner: ${result.is_platform_owner ? 'yes' : 'no'}${result.created_organization ? ' · organization created' : ''}`,
  );
  if (!usePassword) console.log('  Pending: the person must open the invitation email and set a password before signing in.');
  console.log('\nNow delete the local secrets file: .env.provision');
}

async function readPassword() {
  let password = process.env.SUPER_ADMIN_INITIAL_PASSWORD;
  if (!password) password = await ask('Initial password (input hidden): ', { hidden: true });
  if (!password || password.length < 8) fail('Initial password must be at least 8 characters.');
  return password;
}

main().catch((e) => fail(e instanceof Error ? e.message : 'Unexpected error'));

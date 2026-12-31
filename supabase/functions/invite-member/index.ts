// Edge Function: invite a member by email.
// Authorization is NOT re-implemented here: the invitation row is inserted with
// the caller's own JWT, so RLS + invitations_guard decide whether the caller
// may invite, which role, and which starter access. Only after that succeeds is
// the service role used, solely to send the Supabase Auth invite email.
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are injected by
// the Supabase runtime; nothing secret ships to the client.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// Projects on the new API keys get SUPABASE_PUBLISHABLE_KEYS / SUPABASE_SECRET_KEYS
// (JSON maps); older ones get SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY.
function key(legacy: string, modern: string): string | undefined {
  const direct = Deno.env.get(legacy);
  if (direct) return direct;
  try {
    const map = JSON.parse(Deno.env.get(modern) ?? '{}') as Record<string, string>;
    return map.default ?? Object.values(map)[0];
  } catch {
    return undefined;
  }
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ROLES = ['member', 'manager', 'super_admin'];
const UUID = /^[0-9a-f-]{36}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json(401, { error: 'Not signed in' });

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = key('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
  const serviceKey = key('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  if (!url || !anonKey || !serviceKey) {
    console.error('invite-member: missing runtime configuration', { url: !!url, anonKey: !!anonKey, serviceKey: !!serviceKey });
    return json(500, { error: 'The invitation service is misconfigured. An administrator needs to check its settings.' });
  }
  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) return json(401, { error: 'Not signed in' });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Invalid request' });
  }
  const email = String(body.email ?? '')
    .trim()
    .toLowerCase();
  const role = String(body.role ?? 'member');
  const jobTitle = body.job_title ? String(body.job_title).slice(0, 80) : null;
  const permissions = Array.isArray(body.initial_permissions) ? body.initial_permissions.map(String) : [];
  const groupIds = Array.isArray(body.initial_group_ids) ? body.initial_group_ids.map(String).filter((g) => UUID.test(g)) : [];
  const departmentIds = Array.isArray(body.initial_department_ids)
    ? body.initial_department_ids.map(String).filter((d) => UUID.test(d))
    : [];
  const redirectTo = typeof body.redirect_to === 'string' ? body.redirect_to : undefined;
  if (!EMAIL.test(email)) return json(400, { error: 'Enter a valid email address.' });
  if (!ROLES.includes(role)) return json(400, { error: 'Unknown role.' });

  const { data: invitation, error: insertError } = await caller
    .from('invitations')
    .insert({
      email,
      role,
      job_title: jobTitle,
      initial_permissions: permissions,
      initial_group_ids: groupIds,
      initial_department_ids: departmentIds,
    })
    .select('id')
    .single();
  if (insertError) {
    console.error('invite-member: insert rejected', insertError.code, insertError.message);
    const status = /row-level security|permission|not allowed|only/i.test(insertError.message)
      ? 403
      : insertError.code === '23505'
        ? 409
        : 400;
    const message = insertError.code === '23505' ? 'There is already a pending invitation for this email.' : insertError.message;
    return json(status, { error: message });
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
  if (inviteError) {
    console.error('invite-member: auth invite failed', inviteError.status, inviteError.message);
    // Roll back so the pending invitation doesn't block a retry.
    await admin.from('invitations').delete().eq('id', invitation.id);
    const exists = /already/i.test(inviteError.message);
    const limited = inviteError.status === 429 || /rate limit/i.test(inviteError.message);
    return json(exists ? 409 : limited ? 429 : 502, {
      error: exists
        ? 'This email already has an account. Find the person in Members and activate them instead.'
        : limited
          ? 'Too many emails were sent recently. Supabase limits invitation emails per hour; try again later.'
          : 'The invitation email could not be sent. Try again later.',
    });
  }
  return json(200, { invitation_id: invitation.id });
});

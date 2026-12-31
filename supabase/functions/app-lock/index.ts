// Edge Function: WebAuthn (Windows Hello, Touch ID, Face ID, fingerprint) for the app lock.
// The device keeps the biometric; we only store each device's public key and
// verify signed, single-use challenges here, so a recorded unlock can't be replayed.
//
// Credentials are bound to the web host they were registered on (the RP ID).
// Allowed origins come from APP_LOCK_ORIGINS (comma-separated, e.g.
// "https://daymark.example.com,http://localhost:8081"); when unset, only
// http://localhost / 127.0.0.1 on any port is accepted (development).
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from 'npm:@simplewebauthn/server@14.0.3';
import { isoBase64URL } from 'npm:@simplewebauthn/server@14.0.3/helpers';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// Same key fallback as invite-member (legacy vs. new API keys).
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

function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  const list = (Deno.env.get('APP_LOCK_ORIGINS') ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  if (list.length) return list.includes(origin) ? origin : null;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? origin : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json(401, { error: 'Not signed in' });
  const origin = allowedOrigin(req.headers.get('Origin'));
  if (!origin) {
    console.warn('app-lock: origin not allowed', req.headers.get('Origin'));
    return json(403, { error: 'Biometric unlock is not set up for this web address yet. Use your PIN.', reason: 'origin' });
  }
  const rpID = new URL(origin).hostname;

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = key('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
  const serviceKey = key('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  if (!url || !anonKey || !serviceKey) {
    console.error('app-lock: missing runtime configuration');
    return json(500, { error: 'The app-lock service is misconfigured.' });
  }
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: userData, error: userError } = await caller.auth.getUser();
  const user = userData?.user;
  if (userError || !user) return json(401, { error: 'Not signed in' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Invalid request' });
  }

  // Single use: the UPDATE only matches an unused, unexpired challenge of this user and kind.
  const consume = async (kind: string) => {
    const { data } = await admin
      .from('app_lock_challenges')
      .update({ used_at: new Date().toISOString() })
      .eq('id', String(body.challengeId ?? ''))
      .eq('user_id', user.id)
      .eq('kind', kind)
      .eq('rp_id', rpID)
      .is('used_at', null)
      .gt('expires_at', new Date().toISOString())
      .select('challenge')
      .maybeSingle();
    return data?.challenge as string | undefined;
  };
  const issue = async (kind: string, challenge: string) => {
    await admin.from('app_lock_challenges').delete().eq('user_id', user.id).lt('expires_at', new Date().toISOString());
    const { data, error } = await admin
      .from('app_lock_challenges')
      .insert({ user_id: user.id, kind, challenge, rp_id: rpID })
      .select('id')
      .single();
    if (error) throw error;
    return data.id as string;
  };

  try {
    switch (body.action) {
      case 'register-options': {
        // Adding a device needs the PIN (checked and counted by the database).
        const { data: check, error } = await caller.rpc('verify_app_lock_pin', { p_pin: String(body.pin ?? '') });
        if (error) throw error;
        if (!check?.ok) return json(403, { error: 'PIN check failed', ...check });
        const { data: existing } = await admin
          .from('app_lock_credentials')
          .select('credential_id, transports')
          .eq('user_id', user.id)
          .eq('rp_id', rpID);
        const options = await generateRegistrationOptions({
          rpName: 'Daymark',
          rpID,
          userName: user.email ?? user.id,
          userID: new TextEncoder().encode(user.id),
          attestationType: 'none',
          excludeCredentials: (existing ?? []).map((c) => ({ id: c.credential_id, transports: c.transports })),
          authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'discouraged', userVerification: 'required' },
        });
        return json(200, { options, challengeId: await issue('register', options.challenge) });
      }
      case 'register-verify': {
        const challenge = await consume('register');
        if (!challenge) return json(400, { error: 'This request expired. Try again.', reason: 'challenge' });
        const v = await verifyRegistrationResponse({
          response: body.response as never,
          expectedChallenge: challenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
        });
        if (!v.verified) return json(400, { error: 'This device could not be verified.' });
        const c = v.registrationInfo.credential;
        const label = String(body.label ?? 'This device').slice(0, 80) || 'This device';
        const { data, error } = await admin
          .from('app_lock_credentials')
          .insert({
            user_id: user.id,
            credential_id: c.id,
            public_key: isoBase64URL.fromBuffer(c.publicKey),
            counter: c.counter,
            transports: c.transports ?? [],
            rp_id: rpID,
            label,
          })
          .select('id, credential_id')
          .single();
        if (error) throw error;
        return json(200, { ok: true, id: data.id, credentialId: data.credential_id });
      }
      case 'unlock-options': {
        const { data: lock } = await admin.from('app_lock').select('reset_required').eq('user_id', user.id).maybeSingle();
        if (lock?.reset_required) return json(403, { error: 'Sign in again to unlock.', reason: 'reset_required' });
        const { data: creds } = await admin
          .from('app_lock_credentials')
          .select('credential_id, transports')
          .eq('user_id', user.id)
          .eq('rp_id', rpID);
        if (!creds?.length) return json(404, { error: 'No biometric unlock is set up here.', reason: 'no_credentials' });
        const options = await generateAuthenticationOptions({
          rpID,
          userVerification: 'required',
          allowCredentials: creds.map((c) => ({ id: c.credential_id, transports: c.transports })),
        });
        return json(200, { options, challengeId: await issue('unlock', options.challenge) });
      }
      case 'unlock-verify': {
        const response = body.response as { id?: string } | undefined;
        const challenge = await consume('unlock');
        if (!challenge) return json(400, { error: 'This unlock request expired or was already used. Try again.', reason: 'challenge' });
        const { data: cred } = await admin
          .from('app_lock_credentials')
          .select('id, credential_id, public_key, counter, transports')
          .eq('user_id', user.id)
          .eq('rp_id', rpID)
          .eq('credential_id', String(response?.id ?? ''))
          .maybeSingle();
        if (!cred) return json(404, { error: 'This device is no longer set up for biometric unlock.', reason: 'no_credentials' });
        const v = await verifyAuthenticationResponse({
          response: response as never,
          expectedChallenge: challenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          credential: {
            id: cred.credential_id,
            publicKey: isoBase64URL.toBuffer(cred.public_key),
            counter: Number(cred.counter),
            transports: cred.transports,
          },
          requireUserVerification: true,
        });
        if (!v.verified) return json(401, { error: 'Biometric check failed. Use your PIN.' });
        await admin
          .from('app_lock_credentials')
          .update({ counter: v.authenticationInfo.newCounter, last_used_at: new Date().toISOString() })
          .eq('id', cred.id);
        // The owner proved themselves: clear wrong-PIN waits (never a forced reset).
        await admin.from('app_lock').update({ failed_attempts: 0, locked_until: null }).eq('user_id', user.id).eq('reset_required', false);
        return json(200, { ok: true });
      }
      default:
        return json(400, { error: 'Unknown action' });
    }
  } catch (e) {
    console.error('app-lock:', body.action, e instanceof Error ? e.message : e);
    return json(400, { error: 'Biometric check failed. Use your PIN.' });
  }
});

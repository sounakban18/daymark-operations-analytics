// Edge Function: delivers queued push notifications.
// The queue requires the database wake secret. GET returns only the public
// key. POST /test independently verifies the user's Supabase access token.
// Deploy with gateway JWT verification off for the database webhook.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { newSigningKeys, sendWebPush, type VapidKeys } from './webpush.ts';

type Claimed = { queue_id: string; endpoint: string; p256dh: string; auth: string; body: string; url: string; tag: string };

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// Projects on the new API keys get SUPABASE_SECRET_KEYS (a JSON map); older ones get SUPABASE_SERVICE_ROLE_KEY.
function serviceKey(): string | undefined {
  const direct = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (direct) return direct;
  try {
    const map = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    return map.default ?? Object.values(map)[0];
  } catch {
    return undefined;
  }
}

async function deliver(row: Claimed, vapid: VapidKeys): Promise<number> {
  const payload = JSON.stringify({ title: 'Daymark', body: row.body, url: row.url, tag: row.tag });
  try {
    return await sendWebPush(row.endpoint, row, payload, vapid);
  } catch (e) {
    console.error('send-push: delivery failed', (e as Error).name);
    return 0;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST' && req.method !== 'GET') return json(405, { error: 'Method not allowed' });
  const test = new URL(req.url).pathname.endsWith('/test');
  const wake = req.headers.get('x-push-secret');
  if (req.method === 'POST' && !test && !wake) return json(401, { error: 'Not allowed' });

  const url = Deno.env.get('SUPABASE_URL');
  const key = serviceKey();
  if (!url || !key) return json(503, { error: 'Not configured' });
  const admin = createClient(url, key, { auth: { persistSession: false } });
  let vapid: VapidKeys | null = {
    publicKey: Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
    privateKey: Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
    subject: Deno.env.get('VAPID_SUBJECT') ?? '',
  };
  if (!vapid.publicKey && !vapid.privateKey && !vapid.subject) {
    const stored = await admin.rpc('push_vapid_keys');
    if (stored.error) return json(503, { error: 'Push configuration unavailable' });
    vapid = stored.data;
    if (!vapid && req.method === 'POST' && !test && wake) {
      const init = await admin.rpc('push_vapid_keys', { p_candidate: await newSigningKeys(), p_secret: wake });
      if (init.error?.code === '42501') return json(401, { error: 'Not allowed' });
      vapid = init.data;
    }
  }
  if (!vapid?.publicKey || !vapid.privateKey || !vapid.subject) return json(503, { error: 'Not configured' });
  if (req.method === 'GET') return json(200, { publicKey: vapid.publicKey });

  if (test) {
    const token = req.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return json(401, { error: 'Not signed in' });
    const { data: caller, error: authError } = await admin.auth.getUser(token);
    if (authError || !caller.user) return json(401, { error: 'Not signed in' });
    const endpoint = (await req.json().catch(() => null))?.endpoint;
    if (typeof endpoint !== 'string' || !endpoint || endpoint.length > 1000) return json(400, { error: 'Invalid device' });
    const { data, error } = await admin.rpc('push_test_subscription', { p_user: caller.user.id, p_endpoint: endpoint });
    if (error) return json(500, { error: 'Device check failed' });
    if (!data?.length) return json(429, { error: 'Check this device or retry in 30 seconds' });
    const status = await deliver({ ...data[0], body: 'Your test notification arrived.', url: '/notifications', tag: 'daymark-test' }, vapid);
    return status >= 200 && status < 300 ? json(200, { accepted: true }) : json(502, { error: 'Delivery failed' });
  }

  let delivered = 0;
  for (let round = 0; round < 10; round++) {
    const { data, error } = await admin.rpc('push_claim', { p_secret: wake, p_limit: 100 });
    if (error) {
      if (error.code === '42501') return json(401, { error: 'Not allowed' });
      console.error('send-push: claim failed', error.code, error.message);
      return json(500, { error: 'Claim failed' });
    }
    const rows = (data ?? []) as Claimed[];
    if (!rows.length) break;

    const statuses = await Promise.all(rows.map((row) => deliver(row, vapid)));
    const ok = (s: number) => s >= 200 && s < 300;
    // 404 and 410 mean that browser is gone for good.
    const gone = rows.filter((_, i) => statuses[i] === 404 || statuses[i] === 410).map((r) => r.endpoint);
    // A push service that's overloaded or unreachable may recover, so that row is tried again
    // unless another browser already got it: a repeat on one is worse than a miss on the other.
    const retry = (s: number) => s === 0 || s === 429 || s >= 500;
    const byQueue = new Map<string, number[]>();
    rows.forEach((r, i) => byQueue.set(r.queue_id, [...(byQueue.get(r.queue_id) ?? []), statuses[i]]));
    const done = [...byQueue].filter(([, s]) => s.some(ok) || !s.some(retry)).map(([id]) => id);

    delivered += statuses.filter(ok).length;
    // 401 and 403 mean the app's keys are wrong or changed: an owner setup problem.
    const rejected = statuses.filter((s) => !ok(s) && !retry(s) && s !== 404 && s !== 410);
    if (rejected.length) console.error('send-push: rejected by the push service', [...new Set(rejected)]);

    const settled = await admin.rpc('push_settle', { p_done: done, p_gone: gone });
    if (settled.error) console.error('send-push: settle failed', settled.error.code, settled.error.message);
  }
  return json(200, { delivered });
});

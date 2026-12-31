// Edge Function: delivers queued push notifications.
// It takes no input. The database wakes it with a secret header (push_wake), and a
// forged call could only make it look at the queue early. All decisions are made by
// push_claim, which checks access, preferences and Do not disturb and returns fixed
// text; this function only encrypts and delivers. Deploy with JWT verification off.
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected by the Supabase runtime;
// VAPID_PRIVATE_KEY is set by hand. Nothing secret ships to the client.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { sendWebPush, type VapidKeys } from './webpush.ts';

type Claimed = { queue_id: string; endpoint: string; p256dh: string; auth: string; body: string; url: string; tag: string };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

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
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const url = Deno.env.get('SUPABASE_URL');
  const key = serviceKey();
  const vapid: VapidKeys = {
    publicKey: Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
    privateKey: Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
    subject: Deno.env.get('VAPID_SUBJECT') ?? '',
  };
  if (!url || !key || !vapid.publicKey || !vapid.privateKey || !vapid.subject) {
    console.error('send-push: missing configuration', {
      url: !!url,
      key: !!key,
      publicKey: !!vapid.publicKey,
      privateKey: !!vapid.privateKey,
      subject: !!vapid.subject,
    });
    return json(500, { error: 'Not configured' });
  }
  const admin = createClient(url, key, { auth: { persistSession: false } });

  let delivered = 0;
  for (let round = 0; round < 10; round++) {
    const { data, error } = await admin.rpc('push_claim', { p_secret: req.headers.get('x-push-secret') ?? '', p_limit: 100 });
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

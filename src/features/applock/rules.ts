// App-lock rules shared by the UI and mirrored in SQL
// (supabase/migrations/20261104000001_app_lock.sql). The server is the authority
// for the PIN; these only decide what to show and when to lock.

/** Lock after this long without touches, clicks, scrolls or keys. */
export const IDLE_MS = 10 * 60_000;
/** Phones: coming back after this long in the background locks the app.
 *  The grace keeps file pickers, share sheets and the biometric prompt itself from locking. */
export const RESUME_GRACE_MS = 15_000;
/** A sign-in this recent counts as proof of identity: start unlocked. */
export const FRESH_SIGN_IN_MS = 2 * 60_000;

/** Mirrors public.pin_is_weak(). */
export function isWeakPin(pin: string): boolean {
  return /^(\d)\1{3}$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin);
}

/** null when the PIN can be used, otherwise why not. */
export function pinProblem(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return 'Enter 4 digits.';
  if (isWeakPin(pin)) return 'That PIN is too easy to guess. Avoid repeated or consecutive digits.';
  return null;
}

export function isIdle(lastActive: number, now: number): boolean {
  return now - lastActive >= IDLE_MS;
}

/** Newest sign-in time (ms) from a Supabase access token's `amr` claim; 0 if unknown. */
export function signInTime(accessToken: string | undefined): number {
  try {
    const part = accessToken?.split('.')[1];
    if (!part) return 0;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as { amr?: { timestamp?: number }[] };
    return Math.max(0, ...(claims.amr ?? []).map((a) => Number(a.timestamp) * 1000 || 0));
  } catch {
    return 0;
  }
}

export type PinResult = {
  ok: boolean;
  reason?: 'wrong' | 'wait' | 'reset_required' | 'no_pin';
  remaining?: number;
  locked_until?: string | null;
};

/** What to tell the person after a refused PIN. */
export function pinMessage(r: PinResult, now = Date.now()): string {
  if (r.reason === 'reset_required') return 'Too many wrong PINs. Sign in with your password to set a new PIN.';
  const wait = r.locked_until ? Math.max(1, Math.ceil((Date.parse(r.locked_until) - now) / 1000)) : 0;
  const waitText = wait >= 60 ? `${Math.ceil(wait / 60)} min` : `${wait} s`;
  if (r.reason === 'wait') return `Too many wrong PINs. Try again in ${waitText}.`;
  if (r.reason === 'no_pin') return 'No PIN is set up yet.';
  const left = r.remaining ?? 0;
  if (wait) return `Wrong PIN. Try again in ${waitText}. ${left} ${left === 1 ? 'try' : 'tries'} left before you must sign in again.`;
  return 'Wrong PIN. Try again.';
}

// base64url <-> bytes for the WebAuthn JSON format.
export function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

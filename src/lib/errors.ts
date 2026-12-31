// Centralized mapping from Supabase/Postgres/Auth errors to user-facing text.
// Guard triggers raise readable messages with errcode 42501/22023/P0002; those
// are shown as-is. Anything else gets a generic message (details go to console).

type MaybeError = { message?: string; code?: string; status?: number; name?: string } | null | undefined;

const FRIENDLY_CODES = new Set(['42501', '22023', 'P0002']);

/** An error whose message was written for people; errorMessage() shows it as-is. */
export class UserFacingError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'UserFacingError';
  }
}

export function errorMessage(
  err: unknown,
  fallback = 'Something went wrong. Please try again. If it keeps happening, tell your administrator.',
): string {
  const e = err as MaybeError;
  if (!e) return fallback;
  if (err instanceof UserFacingError) return err.message;
  const msg = e.message ?? '';
  if (/Failed to fetch|Network request failed|NetworkError/i.test(msg)) {
    return 'You appear to be offline. Check your connection and try again.';
  }
  if (e.code && FRIENDLY_CODES.has(e.code) && msg && !/row-level security|permission denied/i.test(msg)) return msg;
  if (/row-level security|permission denied/i.test(msg) || e.code === '42501') {
    return "You don't have permission to do that. Ask your administrator if you need it.";
  }
  if (e.code === '23505') return 'That already exists.';
  if (e.code === '23514') return 'Some values are not allowed. Check the form and try again.';
  if (e.name === 'AuthApiError' || e.name === 'AuthError') {
    if (/invalid login credentials/i.test(msg)) return 'Email or password is incorrect.';
    if (/email not confirmed/i.test(msg)) return 'Your email address has not been confirmed yet.';
    if (/email rate limit/i.test(msg) || e.code === 'over_email_send_rate_limit')
      return 'Email limit reached. The project can only send a few emails per hour; try again later or ask an administrator.';
    if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Wait a minute and try again.';
    if (/expired|invalid.*(token|link)|otp/i.test(msg)) return 'This link is invalid or has expired. Request a new one.';
    if (/password/i.test(msg)) return msg;
  }
  if (__DEV__) console.warn('[daymark] unmapped error', err);
  return fallback;
}

type Result = { data: unknown; error: unknown };
/** Success-branch data type (keeps `null` for maybeSingle, drops it otherwise). */
type Ok<R extends Result> = Extract<R, { error: null }>['data'];

/** Throw Supabase `{ error }` results so TanStack Query sees them. */
export function unwrap<R extends Result>(res: R): Ok<R> {
  if (res.error) throw res.error;
  return res.data as Ok<R>;
}

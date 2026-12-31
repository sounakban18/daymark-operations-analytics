// Client-side validation for fast feedback. The database re-validates
// everything (CHECK constraints, triggers, RLS).

export type Errors<K extends string> = Partial<Record<K, string>>;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function validateEmail(email: string): string | undefined {
  const v = email.trim();
  if (!v) return 'Enter your email address.';
  if (!EMAIL.test(v)) return 'Enter a valid email address.';
  return undefined;
}

// Supabase Auth's default minimum is 6; the project should be set to 8+
// (docs/SETUP.md). We enforce 8 client-side and let Auth enforce its policy.
export const PASSWORD_MIN = 8;

export function validateNewPassword(password: string, confirm: string): Errors<'password' | 'confirm'> {
  const e: Errors<'password' | 'confirm'> = {};
  if (password.length < PASSWORD_MIN) e.password = `Use at least ${PASSWORD_MIN} characters.`;
  if (confirm !== password) e.confirm = 'Passwords do not match.';
  return e;
}

export function validateSignIn(email: string, password: string): Errors<'email' | 'password'> {
  const e: Errors<'email' | 'password'> = {};
  const em = validateEmail(email);
  if (em) e.email = em;
  if (!password) e.password = 'Enter your password.';
  return e;
}

export function validateTitle(title: string, max = 200): string | undefined {
  const v = title.trim();
  if (!v) return 'A title is required.';
  if (v.length > max) return `Keep it under ${max} characters.`;
  return undefined;
}

export function validateMessage(body: string): string | undefined {
  const v = body.trim();
  if (!v) return 'Message is empty.';
  if (v.length > 4000) return 'Messages are limited to 4000 characters.';
  return undefined;
}

export function hasErrors(e: Record<string, string | undefined>): boolean {
  return Object.values(e).some(Boolean);
}

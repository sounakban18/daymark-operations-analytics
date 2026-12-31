// Validates the public Supabase client configuration. Pure (no imports) so it
// can be unit-tested. Rejects anything that looks like a server-only secret:
// such a key would bypass RLS for every user of the bundled app.

export type ClientConfig = { url: string; key: string } | { error: string };

function jwtRole(key: string): string | null {
  const payload = key.split('.')[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(globalThis.atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof json.role === 'string' ? json.role : null;
  } catch {
    return null;
  }
}

export function validateClientConfig(url: string | undefined, key: string | undefined): ClientConfig {
  if (!url || !key) {
    return {
      error:
        'Supabase is not configured. Copy .env.example to .env, set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, then restart the dev server.',
    };
  }
  if (!/^https:\/\/[^\s/]+\/?$/.test(url)) return { error: 'EXPO_PUBLIC_SUPABASE_URL must look like https://<project-ref>.supabase.co' };
  if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role') {
    return {
      error:
        'The configured Supabase key is a SECRET/service-role key. Never ship it in the app: replace it with the publishable (sb_publishable_…) or anon key, and rotate the secret key in the Supabase dashboard.',
    };
  }
  if (!key.startsWith('sb_publishable_') && jwtRole(key) !== 'anon') {
    return { error: 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be the publishable (sb_publishable_…) or legacy anon key.' };
  }
  return { url: url.replace(/\/$/, ''), key };
}

import { validateClientConfig } from '../src/lib/config.ts';

// Preview deployments may intentionally have no database. Production must
// have the same public configuration that Expo will inline in the client.
if (process.env.VERCEL_ENV === 'production') {
  const config = validateClientConfig(
    process.env.EXPO_PUBLIC_SUPABASE_URL,
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  );
  if ('error' in config) {
    console.error(
      'Daymark cannot build for production. In Vercel Settings > Environment Variables, check EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY for Production, then redeploy. Use only the public client key.',
    );
    process.exitCode = 1;
  }
}

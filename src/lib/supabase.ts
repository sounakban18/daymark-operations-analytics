import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import type { Database } from '@/types/database';

import { validateClientConfig } from './config';
import { secureStorage } from './secureStorage';

// Only the project URL and the publishable/anon key reach the client. They are
// public by design; authorization is enforced by RLS. EXPO_PUBLIC_* values are
// inlined at build time, so each must be referenced literally here.
const config = validateClientConfig(
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
);

export const configError: string | null = 'error' in config ? config.error : null;
/** Public project URL + publishable key (already shipped in the client bundle). */
export const clientEndpoint: { url: string; key: string } | null = 'error' in config ? null : config;

export type DB = SupabaseClient<Database>;

const isServer = Platform.OS === 'web' && typeof window === 'undefined';

export const supabase: DB | null =
  'error' in config
    ? null
    : createClient<Database>(config.url, config.key, {
        auth: {
          // Web: supabase-js default (localStorage). Native: Keychain/Keystore via SecureStore.
          storage: Platform.OS === 'web' ? undefined : secureStorage,
          persistSession: !isServer,
          autoRefreshToken: !isServer,
          // Recovery and invitation links land on web with tokens in the URL.
          detectSessionInUrl: Platform.OS === 'web',
        },
      });

/** Use inside signed-in screens; the app never renders those without a client. */
export function db(): DB {
  if (!supabase) throw new Error(configError ?? 'Supabase not configured');
  return supabase;
}

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { unwrap } from '@/lib/errors';
import { db } from '@/lib/supabase';
import type { Json, TablesUpdate } from '@/types/database';

/** Only self-editable profile fields. Authorization data lives elsewhere. */
type ProfilePatch = Pick<TablesUpdate<'profiles'>, 'display_name' | 'theme_preference' | 'color_theme' | 'notification_prefs'>;

export function useUpdateProfile(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: ProfilePatch) => unwrap(await db().from('profiles').update(patch).eq('id', userId).select('id').single()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['account'] }),
  });
}

export type NotificationPrefs = Record<string, boolean>;

export function readPrefs(v: Json | undefined): NotificationPrefs {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).filter(([, b]) => typeof b === 'boolean')) as NotificationPrefs;
}

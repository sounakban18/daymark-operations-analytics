import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { formatRelative } from '@/lib/dates';
import { unwrap } from '@/lib/errors';
import { clientEndpoint, db } from '@/lib/supabase';

// Presence = heartbeat. While Daymark is open and visible we call heartbeat()
// every 30 s; the server marks someone online for 75 s after a beat (two missed
// beats of slack), "away" while the app is in the background, and offline when
// they sign out, close the tab, or stop beating. Times use the server clock.

export const HEARTBEAT_MS = 30_000;
export type PresenceStatus = 'online' | 'away' | 'offline';

export function usePresenceHeartbeat(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const client = db();
    const where = Platform.OS === 'web' ? 'web' : Platform.OS;
    let timer: ReturnType<typeof setInterval> | undefined;
    let token: string | undefined;

    const beat = (state: 'active' | 'away') => {
      void client.auth.getSession().then(({ data }) => (token = data.session?.access_token));
      return client.rpc('heartbeat', { p_state: state, p_client: where }).then(({ error }) => {
        if (error) console.warn('[daymark] presence heartbeat failed', error.message);
      });
    };
    const resume = () => {
      if (timer) clearInterval(timer);
      void beat('active');
      timer = setInterval(() => void beat('active'), HEARTBEAT_MS);
    };
    const pause = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
      void beat('away');
    };

    if (Platform.OS === 'web') {
      const onVisibility = () => (document.visibilityState === 'visible' ? resume() : pause());
      // Closing the tab: tell the server right away (keepalive survives the unload).
      const onPageHide = () => {
        if (!clientEndpoint || !token) return;
        void fetch(`${clientEndpoint.url}/rest/v1/rpc/presence_leave`, {
          method: 'POST',
          keepalive: true,
          headers: { apikey: clientEndpoint.key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: '{}',
        }).catch(() => undefined);
      };
      onVisibility();
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', onPageHide);
      return () => {
        if (timer) clearInterval(timer);
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', onPageHide);
      };
    }
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? resume() : pause()));
    if (AppState.currentState === 'active') resume();
    return () => {
      if (timer) clearInterval(timer);
      sub.remove();
    };
  }, [enabled]);
}

/** Called before signing out so administrators see "offline" immediately. */
export async function leavePresence() {
  const { error } = await db().rpc('presence_leave');
  if (error) console.warn('[daymark] presence leave failed', error.message);
}

export type ActiveUser = {
  user_id: string;
  display_name: string;
  email: string;
  avatar_path: string | null;
  role: string;
  job_title: string | null;
  is_platform_owner: boolean;
  status: PresenceStatus;
  last_seen_at: string | null;
  client: string | null;
};

/** Owner / administrators only: the RPC refuses everyone else. Refreshes every 15 s. */
export function useActiveUsers(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'active-users'],
    enabled,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: async () => unwrap(await db().rpc('admin_active_users')) as ActiveUser[],
  });
}

const CLIENT: Record<string, string> = { web: 'web', ios: 'iPhone/iPad', android: 'Android' };

/** "Online now", "Away · on web", "Last seen 5m ago", "Never opened Daymark". */
export function presenceLabel(u: Pick<ActiveUser, 'status' | 'last_seen_at' | 'client'>, now = new Date()): string {
  const where = u.client ? (CLIENT[u.client] ?? u.client) : null;
  if (u.status === 'online') return where ? `Online now · ${where}` : 'Online now';
  if (u.status === 'away') return where ? `Away · ${where} in the background` : 'Away';
  if (!u.last_seen_at) return 'Not seen yet';
  const rel = formatRelative(u.last_seen_at, now);
  return rel === 'now' ? 'Offline · just now' : `Offline · last seen ${/^\d+m$/.test(rel) ? `${rel} ago` : rel}`;
}

export function countByStatus(list: Pick<ActiveUser, 'status'>[]) {
  return {
    online: list.filter((u) => u.status === 'online').length,
    away: list.filter((u) => u.status === 'away').length,
    offline: list.filter((u) => u.status === 'offline').length,
  };
}

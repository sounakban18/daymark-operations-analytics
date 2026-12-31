import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { forgetThisDevice } from '@/features/notifications/push';
import { unwrap } from '@/lib/errors';
import {
  can as canWith,
  effectivePermissions,
  visibleNav,
  type EffectivePermissions,
  type NavKey,
  type OrgRole,
  type Permission,
} from '@/lib/permissions';
import { supabase, type DB } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';
import { isColorThemeId, isThemePreference } from '@/theme/tokens';
import type { Tables } from '@/types/database';

export type Profile = Tables<'profiles'>;
export type Membership = Tables<'organization_members'>;

export type Account = {
  userId: string;
  email: string;
  profile: Profile | null;
  membership: Membership | null;
  orgName: string | null;
  isPlatformOwner: boolean;
  perms: EffectivePermissions;
  nav: NavKey[];
  departments: string[];
  /** Set by trusted provisioning when someone else chose the initial password. */
  mustChangePassword: boolean;
};

async function fetchAccount(client: DB, userId: string, email: string): Promise<Account> {
  // Each read is RLS-scoped to the caller. A deactivated user can still read
  // their own membership row (to show the right screen) but nothing else.
  const [profile, membership, grants, owner, pwFlag] = await Promise.all([
    client.from('profiles').select('*').eq('id', userId).maybeSingle().then(unwrap),
    client.from('organization_members').select('*').eq('user_id', userId).maybeSingle().then(unwrap),
    client.from('permission_grants').select('permission, group_id').eq('user_id', userId).then(unwrap),
    client.from('platform_owners').select('user_id').eq('user_id', userId).maybeSingle().then(unwrap),
    client.from('password_change_required').select('user_id').eq('user_id', userId).maybeSingle().then(unwrap),
  ]);
  const active = membership?.status === 'active';
  let orgName: string | null = null;
  let departments: string[] = [];
  if (active) {
    const [org, depts] = await Promise.all([
      client.from('organizations').select('name').eq('id', membership.organization_id).maybeSingle().then(unwrap),
      client.from('department_members').select('departments(name)').eq('user_id', userId).then(unwrap),
    ]);
    orgName = org?.name ?? null;
    departments = depts.map((d) => d.departments?.name).filter((n): n is string => !!n);
  }
  const perms = active ? effectivePermissions(membership.role as OrgRole, grants ?? []) : new Map();
  return {
    userId,
    email,
    profile,
    membership,
    orgName,
    isPlatformOwner: !!owner,
    perms,
    nav: active ? visibleNav(perms) : [],
    departments,
    mustChangePassword: !!pwFlag,
  };
}

type AuthState = {
  configured: boolean;
  initializing: boolean;
  session: Session | null;
  /** True while the user arrived through a password-recovery link. */
  recovery: boolean;
  account: Account | undefined;
  accountError: unknown;
  accountLoading: boolean;
  refetchAccount: () => void;
  can: (p: Permission, groupId?: string | null, orgWide?: boolean) => boolean;
  signOut: () => Promise<void>;
  clearRecovery: () => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { setPreference, preference, setColorTheme, colorTheme } = useTheme();
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(!!supabase);
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    client.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch((e: unknown) => console.warn('Session restore failed', e))
      .finally(() => setInitializing(false));
    const { data } = client.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (event === 'SIGNED_OUT') {
        // Never let cached private data outlive the session.
        qc.clear();
        setRecovery(false);
      }
    });
    // Native: refresh tokens only while foregrounded (Supabase guidance).
    const sub =
      Platform.OS === 'web'
        ? null
        : AppState.addEventListener('change', (st) => (st === 'active' ? client.auth.startAutoRefresh() : client.auth.stopAutoRefresh()));
    return () => {
      data.subscription.unsubscribe();
      sub?.remove();
    };
  }, [qc]);

  const userId = session?.user.id;
  const accountQuery = useQuery({
    queryKey: ['account', userId],
    enabled: !!supabase && !!userId,
    queryFn: () => fetchAccount(supabase!, userId!, session?.user.email ?? ''),
    // Re-check grants/status regularly so revocations take effect in-session.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const account = accountQuery.data;

  // Database preference is authoritative after sign-in.
  const appliedRemote = useRef<string | null>(null);
  useEffect(() => {
    const remote = account?.profile?.theme_preference;
    const remoteTheme = account?.profile?.color_theme;
    if (account && isThemePreference(remote) && appliedRemote.current !== account.userId) {
      appliedRemote.current = account.userId;
      if (remote !== preference) setPreference(remote);
      if (isColorThemeId(remoteTheme) && remoteTheme !== colorTheme) setColorTheme(remoteTheme);
    }
  }, [account, preference, setPreference, colorTheme, setColorTheme]);

  // Membership changes (deactivation, role change) arrive via realtime.
  useEffect(() => {
    if (!supabase || !userId) return;
    const client = supabase;
    const channel = client
      .channel(`membership:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'organization_members', filter: `user_id=eq.${userId}` }, () => {
        qc.invalidateQueries();
      })
      .subscribe();
    return () => {
      client.removeChannel(channel);
    };
  }, [userId, qc]);

  // Deadline reminders (deduplicated server-side) once per active session.
  const remindedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!supabase || !account || account.membership?.status !== 'active' || remindedFor.current === account.userId) return;
    remindedFor.current = account.userId;
    supabase.rpc('refresh_deadline_notifications').then(({ error }) => {
      if (error) console.warn('Deadline reminders failed', error.message);
      else qc.invalidateQueries({ queryKey: ['notifications'] });
    });
  }, [account, qc]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    // Show as offline straight away (best effort; a missed heartbeat would do it within 75 s).
    await supabase.rpc('presence_leave').then(({ error }) => error && console.warn('[daymark] presence leave failed', error.message));
    // While the session still works: nothing more should alert this browser.
    await forgetThisDevice();
    const { error } = await supabase.auth.signOut();
    qc.clear();
    appliedRemote.current = null;
    remindedFor.current = null;
    if (error) throw error;
  }, [qc]);

  const value = useMemo<AuthState>(
    () => ({
      configured: !!supabase,
      initializing,
      session,
      recovery,
      account,
      accountError: accountQuery.error,
      accountLoading: accountQuery.isLoading,
      refetchAccount: () => void accountQuery.refetch(),
      can: (p, groupId, orgWide) => (account ? canWith(account.perms, p, groupId, orgWide) : false),
      signOut,
      clearRecovery: () => setRecovery(false),
    }),
    [initializing, session, recovery, account, accountQuery, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** For signed-in screens rendered only when an active account exists. */
export function useAccount(): Account {
  const { account } = useAuth();
  if (!account) throw new Error('useAccount used without an account');
  return account;
}

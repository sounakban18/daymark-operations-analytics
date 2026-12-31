import { useRouter } from 'expo-router';
import { Lock } from 'lucide-react-native';
import type { ReactNode } from 'react';

import type { Permission } from '@/lib/permissions';
import { useAuth } from '@/providers/AuthProvider';

import { EmptyState, Screen } from './ui';

/** Neutral page for forbidden or missing items. Never reveals which it is. */
export function NoAccess({ what = 'item' }: { what?: string }) {
  const router = useRouter();
  return (
    <Screen>
      <EmptyState
        icon={Lock}
        title={`You don't have access to this ${what}`}
        body="It may not exist, or you may not have permission to see it."
        action={{ label: 'Go home', onPress: () => router.replace('/home') }}
      />
    </Screen>
  );
}

/** UI convenience only: RLS enforces the same rule on every query. */
export function RequirePermission({ perm, children }: { perm: Permission | Permission[]; children: ReactNode }) {
  const { can } = useAuth();
  const ok = (Array.isArray(perm) ? perm : [perm]).every((p) => can(p));
  return ok ? <>{children}</> : <NoAccess what="page" />;
}

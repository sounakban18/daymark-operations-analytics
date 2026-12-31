import { Activity } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { NoAccess } from '@/components/Guard';
import { Avatar, Card, EmptyState, ErrorState, LoadingState, PageHeader, Screen, SectionTitle, Txt } from '@/components/ui';
import { RoleBadge } from '@/features/admin/components';
import { isOrgAdmin } from '@/features/admin/members';
import { countByStatus, presenceLabel, useActiveUsers, type ActiveUser, type PresenceStatus } from '@/features/presence/presence';
import type { OrgRole } from '@/lib/permissions';
import { useAccount } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

const SECTIONS: { status: PresenceStatus; title: string }[] = [
  { status: 'online', title: 'Online now' },
  { status: 'away', title: 'Away' },
  { status: 'offline', title: 'Offline' },
];

function Dot({ status }: { status: PresenceStatus }) {
  const { colors } = useTheme();
  const bg = status === 'online' ? colors.success : status === 'away' ? colors.warning : colors.disabled;
  return <View style={[styles.dot, { backgroundColor: bg, borderColor: colors.surface }]} />;
}

function Row({ u, last }: { u: ActiveUser; last: boolean }) {
  const { colors } = useTheme();
  const name = u.display_name || u.email;
  return (
    <View
      style={[styles.row, !last && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle }]}
      accessible
      accessibilityLabel={`${name}, ${presenceLabel(u)}`}
    >
      <View>
        <Avatar name={name} path={u.avatar_path} size={40} />
        <Dot status={u.status} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt variant="label" numberOfLines={1} style={{ fontSize: 14 }}>
          {name}
        </Txt>
        <Txt variant="caption" tone="subtle" numberOfLines={1}>
          {[u.job_title, u.email].filter(Boolean).join(' · ')}
        </Txt>
        <Txt variant="caption" tone={u.status === 'online' ? 'success' : 'muted'} numberOfLines={1}>
          {presenceLabel(u)}
        </Txt>
      </View>
      <RoleBadge role={u.role as OrgRole} owner={u.is_platform_owner} />
    </View>
  );
}

function ActiveUsersScreen() {
  const q = useActiveUsers(true);
  const list = q.data ?? [];
  const n = countByStatus(list);
  return (
    <Screen
      maxWidth={760}
      onRefresh={() => q.refetch()}
      refreshing={q.isRefetching}
      header={
        <PageHeader
          title="Online now"
          subtitle={q.data ? `${n.online} online · ${n.away} away · ${n.offline} offline` : 'Who is using Daymark right now'}
          back="/admin"
        />
      }
    >
      {q.isLoading ? (
        <LoadingState label="Checking who is online" />
      ) : q.error ? (
        <ErrorState error={q.error} title="Couldn't load who is online" onRetry={() => q.refetch()} />
      ) : !list.length ? (
        <EmptyState icon={Activity} title="No active members" />
      ) : (
        SECTIONS.map((s) => {
          const items = list.filter((u) => u.status === s.status);
          if (!items.length) return null;
          return (
            <View key={s.status}>
              <SectionTitle title={`${s.title} · ${items.length}`} />
              <Card list>
                {items.map((u, i) => (
                  <Row key={u.user_id} u={u} last={i === items.length - 1} />
                ))}
              </Card>
            </View>
          );
        })
      )}
      <Txt variant="caption" tone="subtle">
        Updates every 15 seconds. “Online” means Daymark is open and in use; “Away” means it’s open in the background. Only the workspace
        owner and administrators can see this page.
      </Txt>
    </Screen>
  );
}

export default function ActiveUsersRoute() {
  const account = useAccount();
  // UI gate; admin_active_users() refuses everyone else on the server.
  if (!isOrgAdmin(account)) return <NoAccess what="page" />;
  return <ActiveUsersScreen />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  dot: { position: 'absolute', right: -1, bottom: -1, width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
});

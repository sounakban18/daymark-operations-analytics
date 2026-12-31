import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlarmClock,
  AtSign,
  Bell,
  CheckCheck,
  CornerUpLeft,
  Repeat,
  Stamp,
  TriangleAlert,
  UserPlus,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RequirePermission } from '@/components/Guard';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Pressy,
  Screen,
  SectionTitle,
  Segmented,
  Txt,
} from '@/components/ui';
import { DoNotDisturbNotice } from '@/features/availability/availability';
import {
  describeNotification,
  fetchNotification,
  notificationHref,
  useNotificationMutations,
  useNotifications,
  type NotificationItem,
} from '@/features/notifications/api';
import { formatRelative, recencyGroup } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

const ICONS: Record<string, LucideIcon> = {
  assignment: UserPlus,
  mention: AtSign,
  reply: CornerUpLeft,
  due_soon: AlarmClock,
  overdue: TriangleAlert,
  approval_requested: Stamp,
  approval_result: Stamp,
  task_update: Bell,
  series_notice: Repeat,
};

const GROUPS = ['Today', 'Yesterday', 'Earlier'] as const;

function NotificationsScreen() {
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const q = useNotifications(tab === 'unread');
  const m = useNotificationMutations();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const items = q.data?.pages.flat() ?? [];

  const open = (n: NotificationItem) => {
    if (!n.read_at) m.setRead.mutate({ id: n.id, read: true });
    const href = notificationHref(n);
    if (href) router.push(href);
  };

  // A tapped push arrives as ?open=<id>: the same as tapping the row. If it's gone or
  // out of reach, this list is the answer.
  const { open: openId } = useLocalSearchParams<{ open?: string }>();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!openId || handled.current === openId) return;
    handled.current = openId;
    router.setParams({ open: undefined });
    fetchNotification(openId)
      .then((n) => n && open(n))
      .catch((e: unknown) => setError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per tapped alert
  }, [openId]);

  return (
    <Screen
      onRefresh={() => q.refetch()}
      refreshing={q.isRefetching && !q.isFetchingNextPage}
      header={
        <>
          <PageHeader
            title="Notifications"
            back
            actions={
              <Button
                label="Mark all read"
                icon={CheckCheck}
                variant="ghost"
                size="sm"
                loading={m.markAll.isPending}
                onPress={() => {
                  setError(null);
                  m.markAll.mutateAsync().catch((e: unknown) => setError(errorMessage(e)));
                }}
              />
            }
          />
          <View style={{ paddingBottom: space.md }}>
            <Segmented
              label="Notification filter"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'all', label: 'All' },
                { value: 'unread', label: 'Unread' },
              ]}
            />
          </View>
        </>
      }
    >
      <DoNotDisturbNotice />
      {error ? <Banner message={error} /> : null}
      {q.isLoading ? (
        <LoadingState />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !items.length ? (
        <EmptyState
          icon={Bell}
          title={tab === 'unread' ? 'No unread notifications' : 'No notifications yet'}
          body="Mentions, assignments, deadlines and approval requests show up here."
        />
      ) : (
        <View>
          {GROUPS.map((group) => {
            const inGroup = items.filter((n) => recencyGroup(n.created_at) === group);
            if (!inGroup.length) return null;
            return (
              <View key={group}>
                <SectionTitle title={group} />
                <Card list>
                  {inGroup.map((n, i) => (
                    <NotificationRow
                      key={n.id}
                      n={n}
                      first={i === 0}
                      onOpen={() => open(n)}
                      onToggle={() => m.setRead.mutate({ id: n.id, read: !n.read_at })}
                    />
                  ))}
                </Card>
              </View>
            );
          })}
          {q.hasNextPage ? (
            <Button
              label="Load more"
              variant="secondary"
              onPress={() => q.fetchNextPage()}
              loading={q.isFetchingNextPage}
              style={{ marginTop: space.lg }}
            />
          ) : null}
        </View>
      )}
    </Screen>
  );
}

function NotificationRow({
  n,
  first,
  onOpen,
  onToggle,
}: {
  n: NotificationItem;
  first: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const { colors } = useTheme();
  const { title, body } = describeNotification(n);
  const Icon = ICONS[n.type] ?? Bell;
  const unread = !n.read_at;
  const urgent = n.type === 'overdue';
  return (
    <View style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSubtle }]}>
      <Pressy
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${unread ? 'Unread. ' : ''}${title}${body ? `. ${body}` : ''}`}
        style={({ hovered }) => [styles.main, hovered && { backgroundColor: colors.surfaceMuted }]}
      >
        <View
          style={[styles.icon, { backgroundColor: urgent ? colors.dangerSurface : unread ? colors.secondarySurface : colors.surfaceMuted }]}
        >
          <Icon size={18} color={urgent ? colors.danger : unread ? colors.secondary : colors.textSubtle} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Txt variant={unread ? 'label' : 'body'} style={unread ? { fontSize: 15 } : undefined}>
            {title}
          </Txt>
          {body ? (
            <Txt variant="bodySmall" tone="muted" numberOfLines={2}>
              {body}
            </Txt>
          ) : null}
          <Txt variant="caption" tone="subtle">
            {formatRelative(n.created_at)}
            {unread ? ' · Unread' : ''}
          </Txt>
        </View>
      </Pressy>
      <Button label={unread ? 'Mark read' : 'Mark unread'} variant="ghost" size="sm" onPress={onToggle} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs },
  main: {
    flex: 1,
    flexDirection: 'row',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.sm,
    borderRadius: radius.control,
  },
  icon: { width: 36, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});

export default function NotificationsRoute() {
  return (
    <RequirePermission perm="notifications.read">
      <NotificationsScreen />
    </RequirePermission>
  );
}

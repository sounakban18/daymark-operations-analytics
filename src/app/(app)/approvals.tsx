import { useRouter } from 'expo-router';
import { Stamp } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { TopActions } from '@/components/AppShell';
import { RequirePermission } from '@/components/Guard';
import { Badge, EmptyState, ErrorState, ListRow, LoadingState, PageHeader, Screen, Segmented, Txt } from '@/components/ui';
import { useReviewed, useReviewQueue } from '@/features/approvals/api';
import { ReviewCard } from '@/features/approvals/ReviewCard';
import { formatRelative } from '@/lib/dates';
import { useAccount } from '@/providers/AuthProvider';
import { space } from '@/theme/tokens';

function ApprovalsScreen() {
  const account = useAccount();
  const [tab, setTab] = useState<'queue' | 'reviewed'>('queue');
  const queue = useReviewQueue(account.userId);
  const reviewed = useReviewed(account.userId);
  const router = useRouter();

  return (
    <Screen
      onRefresh={() => (tab === 'queue' ? queue.refetch() : reviewed.refetch())}
      refreshing={queue.isRefetching || reviewed.isRefetching}
      header={
        <>
          <PageHeader title="Approvals" subtitle="Work sent to you for approval" actions={<TopActions />} />
          <View style={{ paddingBottom: space.md }}>
            <Segmented
              label="Approval views"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'queue', label: 'Waiting for my approval', count: queue.data?.length },
                { value: 'reviewed', label: 'History' },
              ]}
            />
          </View>
        </>
      }
    >
      {tab === 'queue' ? (
        queue.isLoading ? (
          <LoadingState />
        ) : queue.error ? (
          <ErrorState error={queue.error} onRetry={() => queue.refetch()} />
        ) : !queue.data?.length ? (
          <EmptyState icon={Stamp} title="Nothing waiting for you" body="When someone asks you to approve their work, it appears here." />
        ) : (
          queue.data.map((t) => (
            <ReviewCard key={t.id} task={t} onOpen={() => router.push({ pathname: '/tasks/[taskId]', params: { taskId: t.id } })} />
          ))
        )
      ) : reviewed.isLoading ? (
        <LoadingState />
      ) : reviewed.error ? (
        <ErrorState error={reviewed.error} onRetry={() => reviewed.refetch()} />
      ) : !reviewed.data?.length ? (
        <EmptyState title="No decisions yet" body="Work you've approved or sent back will be listed here." />
      ) : (
        <View>
          {reviewed.data.map((r) => (
            <ListRow
              key={r.id}
              title={r.task?.title ?? 'A task you no longer have access to'}
              subtitle={r.comment ?? undefined}
              meta={
                <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: 4 }}>
                  <Badge
                    label={r.action === 'approved' ? 'Approved' : 'Sent back'}
                    tone={r.action === 'approved' ? 'success' : 'warning'}
                  />
                  <Txt variant="caption" tone="subtle">
                    {formatRelative(r.created_at)}
                  </Txt>
                </View>
              }
              onPress={r.task ? () => router.push({ pathname: '/tasks/[taskId]', params: { taskId: r.task_id } }) : undefined}
              chevron={!!r.task}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

export default function ApprovalsRoute() {
  return (
    <RequirePermission perm="approvals.read">
      <ApprovalsScreen />
    </RequirePermission>
  );
}

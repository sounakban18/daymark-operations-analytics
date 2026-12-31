import { Check } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Card, Pressy, Txt, useToast } from '@/components/ui';
import { useDecideReview } from '@/features/tasks/api';
import { DueLabel, PriorityBadge } from '@/features/tasks/components';
import { formatRelative } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { useAuth } from '@/providers/AuthProvider';
import { space } from '@/theme/tokens';

import { RequestChangesSheet } from './RequestChangesSheet';

export type ReviewItem = {
  id: string;
  title: string;
  priority: string;
  due_at: string | null;
  updated_at: string;
  group_id: string | null;
  assignee: { display_name: string } | null;
  grp: { name: string } | null;
};

/** One task waiting for approval. The same card wherever the list appears. */
export function ReviewCard({ task, onOpen }: { task: ReviewItem; onOpen: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const decide = useDecideReview(task.id);
  const [changesOpen, setChangesOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const canDecide = can('approvals.decide', task.group_id, task.group_id === null);
  return (
    <Card style={{ marginBottom: space.sm }}>
      <Pressy onPress={onOpen} accessibilityRole="link" accessibilityLabel={`Open ${task.title}`} style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <PriorityBadge priority={task.priority} />
          <DueLabel dueAt={task.due_at} completed={false} />
        </View>
        <Txt variant="heading">{task.title}</Txt>
        <Txt variant="bodySmall" tone="subtle">
          From {task.assignee?.display_name ?? 'someone'}
          {task.grp?.name ? ` · ${task.grp.name}` : ''} · asked {formatRelative(task.updated_at)}
        </Txt>
      </Pressy>
      {error ? <Banner message={error} /> : null}
      {canDecide ? (
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <Button
            label="Approve"
            icon={Check}
            loading={decide.isPending}
            onPress={() => {
              setError(null);
              decide
                .mutateAsync({ decision: 'approved', comment: '' })
                .then(() => toast('Approved'))
                .catch((e: unknown) => setError(errorMessage(e)));
            }}
            style={{ flex: 1, minWidth: 140 }}
          />
          <Button
            label="Send back"
            variant="secondary"
            disabled={decide.isPending}
            onPress={() => setChangesOpen(true)}
            style={{ flex: 1, minWidth: 140 }}
          />
        </View>
      ) : (
        <Txt variant="caption" tone="subtle">
          Open the task to approve it or send it back.
        </Txt>
      )}
      <RequestChangesSheet
        visible={changesOpen}
        onClose={() => setChangesOpen(false)}
        comment={comment}
        setComment={setComment}
        onSubmit={async () => {
          await decide.mutateAsync({ decision: 'changes_requested', comment });
          setComment('');
          toast('Sent back with your comment');
        }}
      />
    </Card>
  );
}

import { useQuery } from '@tanstack/react-query';

import { unwrap } from '@/lib/errors';
import { db } from '@/lib/supabase';

export function useReviewQueue(userId: string, enabled = true) {
  return useQuery({
    queryKey: ['approvals', 'queue', userId],
    enabled,
    queryFn: async () =>
      unwrap(
        await db()
          .from('tasks')
          .select(
            'id, title, priority, due_at, updated_at, group_id, assignee:profiles!tasks_assignee_id_fkey(display_name, avatar_path), grp:groups(name)',
          )
          .eq('reviewer_id', userId)
          .eq('status', 'in_review')
          .order('due_at', { ascending: true, nullsFirst: false }),
      ),
  });
}

export function useReviewed(userId: string) {
  return useQuery({
    queryKey: ['approvals', 'reviewed', userId],
    queryFn: async () =>
      unwrap(
        await db()
          .from('task_reviews')
          .select('id, action, comment, created_at, task_id, task:tasks(title)')
          .eq('actor_id', userId)
          .in('action', ['approved', 'changes_requested'])
          .order('created_at', { ascending: false })
          .limit(50),
      ),
  });
}

/** People allowed to review a task: holders of approvals.decide who can see it. */
export function useReviewerCandidates(groupId: string | null) {
  return useQuery({
    queryKey: ['reviewers', groupId ?? 'org'],
    queryFn: async () => {
      // Candidates come from the readable directory; the server re-checks the
      // reviewer's permission inside submit_task_for_review.
      const base = groupId
        ? unwrap(
            await db()
              .from('group_members')
              .select('user_id, profile:profiles!group_members_user_id_fkey(display_name, avatar_path)')
              .eq('group_id', groupId),
          )
        : unwrap(
            await db()
              .from('organization_members')
              .select('user_id, profile:profiles!organization_members_user_id_fkey(display_name, avatar_path)')
              .eq('status', 'active'),
          );
      return base
        .map((r) => ({ id: r.user_id, name: r.profile?.display_name || 'Unnamed', avatar: r.profile?.avatar_path ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  });
}

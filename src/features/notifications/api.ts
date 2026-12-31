import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryData } from '@supabase/supabase-js';
import type { Href } from 'expo-router';
import { useEffect } from 'react';

import { unwrap } from '@/lib/errors';
import { db, type DB } from '@/lib/supabase';

// Notification rows hold only references. Titles/snippets come from embeds
// that go through RLS: if the recipient lost access, the embed is null and the
// UI shows neutral text instead of leaking the protected item.
const SELECT =
  'id, type, read_at, created_at, task_id, group_id, message_id, actor:profiles!notifications_actor_id_fkey(display_name, avatar_path), task:tasks(title), grp:groups(name), message:messages(body)';
const q = (c: DB) => c.from('notifications').select(SELECT);
export type NotificationItem = QueryData<ReturnType<typeof q>>[number];

export type NotificationType =
  | 'assignment'
  | 'mention'
  | 'reply'
  | 'due_soon'
  | 'overdue'
  | 'approval_requested'
  | 'approval_result'
  | 'task_update'
  | 'series_notice'
  | 'admin';

export const NOTIFICATION_TYPES: { type: NotificationType; label: string }[] = [
  { type: 'assignment', label: 'Assigned to me' },
  { type: 'mention', label: 'Mentions' },
  { type: 'reply', label: 'Replies to my messages' },
  { type: 'due_soon', label: 'Due soon' },
  { type: 'overdue', label: 'Overdue' },
  { type: 'approval_requested', label: 'Approval requests' },
  { type: 'approval_result', label: 'Approval decisions' },
  { type: 'task_update', label: 'Status changes on my tasks' },
  { type: 'series_notice', label: 'Repeating tasks' },
];

const PAGE = 30;

export function useNotifications(unreadOnly: boolean) {
  return useInfiniteQuery({
    queryKey: ['notifications', 'list', unreadOnly],
    initialPageParam: 0,
    getNextPageParam: (last: NotificationItem[], all) => (last.length === PAGE ? all.length * PAGE : undefined),
    queryFn: async ({ pageParam }) => {
      let query = q(db())
        .order('created_at', { ascending: false })
        .range(pageParam, pageParam + PAGE - 1);
      if (unreadOnly) query = query.is('read_at', null);
      return unwrap(await query);
    },
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A tapped push carries only an id. Something RLS hides, or not an id at all, comes back empty. */
export async function fetchNotification(id: string): Promise<NotificationItem | null> {
  if (!UUID.test(id)) return null;
  return unwrap(await q(db()).eq('id', id).maybeSingle());
}

/** Where a notification leads. Target screens re-check access and show a neutral page if it's gone. */
export function notificationHref(n: Pick<NotificationItem, 'task_id' | 'group_id' | 'message_id'>): Href | null {
  if (n.task_id) return { pathname: '/tasks/[taskId]', params: { taskId: n.task_id } };
  if (n.group_id) {
    return { pathname: '/chats/[groupId]', params: { groupId: n.group_id, ...(n.message_id ? { message: n.message_id } : null) } };
  }
  return null;
}

export function useUnreadCount(enabled: boolean) {
  return useQuery({
    queryKey: ['notifications', 'unread'],
    enabled,
    queryFn: async () => {
      const { count, error } = await db().from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export function useNotificationMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  return {
    setRead: useMutation({
      mutationFn: async ({ id, read }: { id: string; read: boolean }) =>
        unwrap(
          await db()
            .from('notifications')
            .update({ read_at: read ? new Date().toISOString() : null })
            .eq('id', id),
        ),
      onSuccess: done,
    }),
    markAll: useMutation({
      mutationFn: async () => unwrap(await db().from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)),
      onSuccess: done,
    }),
  };
}

/** One realtime channel per session for the caller's own inbox + chat activity. */
export function useInboxStream(userId: string) {
  const qc = useQueryClient();
  useEffect(() => {
    const client = db();
    const channel = client
      .channel(`inbox:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, () => {
        qc.invalidateQueries({ queryKey: ['notifications'] });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => {
        // RLS means we only hear about groups we can read; refresh unread badges.
        qc.invalidateQueries({ queryKey: ['groups', 'list'] });
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, () => {
        qc.invalidateQueries({ queryKey: ['groups', 'list'] });
        qc.invalidateQueries({ queryKey: ['notifications'] });
      })
      .subscribe();
    return () => {
      client.removeChannel(channel);
    };
  }, [userId, qc]);
}

export function describeNotification(n: NotificationItem): { title: string; body?: string } {
  const who = n.actor?.display_name || 'Someone';
  const task = n.task?.title;
  const group = n.grp?.name;
  // No access to the referenced item → neutral wording, no title/snippet.
  if (n.task_id && !task) return { title: 'An item you no longer have access to was updated' };
  if (n.group_id && !group && (n.type === 'mention' || n.type === 'reply'))
    return { title: 'Activity in a chat you no longer have access to' };
  switch (n.type) {
    case 'assignment':
      // No actor: the scheduler created it from a repeating task.
      return { title: n.actor ? `${who} assigned you a task` : 'A repeating task is ready', body: task };
    case 'mention':
      return { title: `${who} mentioned you in ${group}`, body: n.message?.body };
    case 'reply':
      return { title: `${who} replied to you in ${group}`, body: n.message?.body };
    case 'due_soon':
      return { title: 'Due within 24 hours', body: task };
    case 'overdue':
      return { title: 'Overdue', body: task };
    case 'approval_requested':
      return { title: `${who} asked you to approve`, body: task };
    case 'approval_result':
      return { title: `${who} approved or sent back your task`, body: task };
    case 'task_update':
      return { title: `${who} changed a task's status`, body: task };
    case 'series_notice':
      return { title: 'Someone on a repeating task is no longer available. The others carry on.', body: task };
    default:
      return { title: 'Administrative update' };
  }
}

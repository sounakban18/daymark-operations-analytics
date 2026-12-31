import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { QueryData } from '@supabase/supabase-js';
import { useEffect } from 'react';

import { uuid4 } from '@/lib/a11y';
import { unwrap } from '@/lib/errors';
import { db, type DB } from '@/lib/supabase';

export type GroupSummary = {
  id: string;
  name: string;
  description: string | null;
  department_name: string | null;
  last_message_at: string | null;
  last_message_body: string | null;
  last_message_author: string | null;
  unread_count: number;
  has_mention: boolean;
};

export function useGroups(enabled = true) {
  return useQuery({
    queryKey: ['groups', 'list'],
    enabled,
    // One RPC (security invoker → RLS applies) instead of N queries per group.
    queryFn: async () => unwrap(await db().rpc('list_my_groups')) as GroupSummary[],
  });
}

const groupQuery = (c: DB, id: string) =>
  c.from('groups').select('id, name, description, archived_at, department_id, department:departments(name)').eq('id', id).maybeSingle();
export type GroupDetail = NonNullable<QueryData<ReturnType<typeof groupQuery>>>;

/** Also acts as the access check: null = not found or no access (indistinguishable by design). */
export function useGroup(id: string, poll = false) {
  return useQuery({
    queryKey: ['groups', 'detail', id],
    queryFn: async () => unwrap(await groupQuery(db(), id)),
    // While a conversation is open, re-check access so revocation closes it.
    refetchInterval: poll ? 30_000 : false,
  });
}

const MSG_SELECT =
  'id, body, created_at, edited_at, author_id, reply_to_id, mentions, client_id, attachment_path, attachment_name, attachment_type, attachment_size, author:profiles!messages_author_id_fkey(display_name, avatar_path)';
const msgQuery = (c: DB) => c.from('messages').select(MSG_SELECT);
export type Message = QueryData<ReturnType<typeof msgQuery>>[number] & { pending?: 'sending' | 'failed' };

const PAGE = 40;
type Pages = InfiniteData<Message[], string | null>;

export function useMessages(groupId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['messages', groupId],
    enabled,
    initialPageParam: null as string | null,
    // Cursor pagination on created_at (newest page first).
    getNextPageParam: (last: Message[]) => (last.length === PAGE ? last[last.length - 1].created_at : undefined),
    queryFn: async ({ pageParam }) => {
      let q = msgQuery(db())
        .eq('group_id', groupId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(PAGE);
      if (pageParam) q = q.lt('created_at', pageParam);
      return unwrap(await q);
    },
  });
}

/** Removes a message; replies to it lose their quote, as they do in the database. */
function removeMessage(data: Pages | undefined, id: string): Pages | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((p) => p.filter((m) => m.id !== id).map((m) => (m.reply_to_id === id ? { ...m, reply_to_id: null } : m))),
  };
}

function upsertMessage(data: Pages | undefined, msg: Message): Pages | undefined {
  if (!data) return data;
  // Dedupe by id and by client_id (our own optimistic copy).
  let replaced = false;
  const pages = data.pages.map((p) =>
    p.map((m) => {
      if (m.id === msg.id || (msg.client_id && m.client_id === msg.client_id)) {
        replaced = true;
        return msg;
      }
      return m;
    }),
  );
  if (!replaced) pages[0] = [msg, ...(pages[0] ?? [])];
  return { ...data, pages };
}

/** Realtime: scoped to one group; RLS filters what we receive. Cleaned up on unmount. */
export function useMessageStream(groupId: string, enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const client = db();
    const refresh = async (payload: { new: unknown }) => {
      const id = (payload.new as { id: string }).id;
      // Re-read through the API so the author embed is present and RLS applies.
      const { data } = await msgQuery(client).eq('id', id).maybeSingle();
      if (data) qc.setQueryData<Pages>(['messages', groupId], (d) => upsertMessage(d, data));
      qc.invalidateQueries({ queryKey: ['groups', 'list'] });
    };
    const channel = client
      .channel(`messages:${groupId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `group_id=eq.${groupId}` }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `group_id=eq.${groupId}` }, refresh)
      // Delete events carry only the id and can't be filtered by chat; ids from other chats simply match nothing here.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (payload) => {
        const id = (payload.old as { id?: string }).id;
        if (id) qc.setQueryData<Pages>(['messages', groupId], (d) => removeMessage(d, id));
        qc.invalidateQueries({ queryKey: ['groups', 'list'] });
      })
      .subscribe((status) => {
        // After a reconnect, refetch to fill any gap.
        if (status === 'SUBSCRIBED') qc.invalidateQueries({ queryKey: ['messages', groupId] });
      });
    return () => {
      client.removeChannel(channel);
    };
  }, [groupId, enabled, qc]);
}

export type SendInput = {
  body: string;
  replyToId: string | null;
  mentions: string[];
  clientId?: string;
  authorName: string;
  authorAvatar?: string | null;
  authorId: string;
  /** Already uploaded to chat-files; the database re-checks owner, chat, type and size. */
  attachment?: { path: string; name: string; type: string; size: number } | null;
};

export function useSendMessage(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SendInput & { clientId: string }) => {
      const res = await db()
        .from('messages')
        .insert({
          group_id: groupId,
          body: input.body.trim(),
          reply_to_id: input.replyToId,
          mentions: input.mentions,
          client_id: input.clientId,
          attachment_path: input.attachment?.path ?? null,
          attachment_name: input.attachment?.name ?? null,
        })
        .select(MSG_SELECT)
        .single();
      // Unique (author, client_id): a retry after a lost response is not a duplicate.
      if (res.error?.code === '23505') {
        return unwrap(await msgQuery(db()).eq('client_id', input.clientId).eq('author_id', input.authorId).single());
      }
      return unwrap(res);
    },
    onMutate: (input) => {
      const optimistic: Message = {
        id: `local-${input.clientId}`,
        client_id: input.clientId,
        body: input.body.trim(),
        created_at: new Date().toISOString(),
        edited_at: null,
        author_id: input.authorId,
        reply_to_id: input.replyToId,
        mentions: input.mentions,
        attachment_path: input.attachment?.path ?? null,
        attachment_name: input.attachment?.name ?? null,
        attachment_type: input.attachment?.type ?? null,
        attachment_size: input.attachment?.size ?? null,
        author: { display_name: input.authorName, avatar_path: input.authorAvatar ?? null },
        pending: 'sending',
      };
      qc.setQueryData<Pages>(['messages', groupId], (d) => upsertMessage(d, optimistic));
    },
    onSuccess: (msg) => {
      qc.setQueryData<Pages>(['messages', groupId], (d) => upsertMessage(d, msg));
      qc.invalidateQueries({ queryKey: ['groups', 'list'] });
    },
    onError: (_e, input) => {
      // Keep the text visible and mark it failed so the user can retry.
      qc.setQueryData<Pages>(['messages', groupId], (d) =>
        d
          ? { ...d, pages: d.pages.map((p) => p.map((m) => (m.client_id === input.clientId ? { ...m, pending: 'failed' as const } : m))) }
          : d,
      );
    },
  });
}

/** Saves an edit (own message, within 15 minutes; the server re-checks both). */
export function useEditMessage(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body, mentions }: { id: string; body: string; mentions: string[] }) => {
      unwrap(await db().rpc('edit_message', { p_message_id: id, p_body: body, p_mentions: mentions }));
      return unwrap(await msgQuery(db()).eq('id', id).single());
    },
    onSuccess: (msg) => {
      qc.setQueryData<Pages>(['messages', groupId], (d) => upsertMessage(d, msg));
      qc.invalidateQueries({ queryKey: ['groups', 'list'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

/** Permanently deletes a message (owner/administrators in this chat; the server re-checks) and its file. */
export function useDeleteMessage(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const path = unwrap(await db().rpc('admin_delete_message', { p_message_id: id }));
      // ponytail: best effort. If this fails the file stays in Storage, unreadable to members because no message uses it.
      if (path) {
        const { error } = await db().storage.from('chat-files').remove([path]);
        if (error) console.warn('[daymark] could not remove the file of a deleted message', error.message);
      }
      return id;
    },
    onSuccess: (id) => {
      qc.setQueryData<Pages>(['messages', groupId], (d) => removeMessage(d, id));
      qc.invalidateQueries({ queryKey: ['groups', 'list'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export const newClientId = uuid4;

export function useMarkRead(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      unwrap(await db().from('group_reads').upsert({ group_id: groupId, user_id: userId, last_read_at: new Date().toISOString() })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['groups', 'list'] }),
  });
}

/** When I last read this chat, as it was when I opened it, for the "New messages" line. Never refreshed while open. */
export function useLastReadAtOpen(groupId: string, userId: string) {
  return useQuery({
    queryKey: ['groups', 'last-read', groupId],
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async () => {
      const row = unwrap(await db().from('group_reads').select('last_read_at').eq('group_id', groupId).eq('user_id', userId).maybeSingle());
      return row?.last_read_at ?? null;
    },
  });
}

/** Tasks created from messages in this group (only those the caller can see). */
export function useLinkedTasks(groupId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['tasks', 'linked', groupId],
    enabled,
    queryFn: async () =>
      unwrap(
        await db()
          .from('tasks')
          .select('id, title, status, source_message_id')
          .eq('group_id', groupId)
          .not('source_message_id', 'is', null),
      ),
  });
}

export function useGroupMembers(groupId: string) {
  return useQuery({
    queryKey: ['groups', 'members', groupId],
    queryFn: async () => {
      const rows = unwrap(
        await db()
          .from('group_members')
          .select('user_id, created_at, profile:profiles!group_members_user_id_fkey(display_name, avatar_path)')
          .eq('group_id', groupId),
      );
      return rows
        .map((r) => ({
          id: r.user_id,
          name: r.profile?.display_name || 'Unnamed',
          avatar: r.profile?.avatar_path ?? null,
          since: r.created_at,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  });
}

/** A single message (for converting to a task). RLS returns null without access. */
export function useMessage(id: string | undefined) {
  return useQuery({
    queryKey: ['message', id],
    enabled: !!id,
    queryFn: async () =>
      unwrap(
        await db()
          .from('messages')
          .select('id, body, group_id, created_at, author:profiles!messages_author_id_fkey(display_name, avatar_path)')
          .eq('id', id!)
          .maybeSingle(),
      ),
  });
}

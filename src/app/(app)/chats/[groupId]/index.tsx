import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AlertCircle, CheckSquare, CornerUpLeft, Info, ListPlus, MoreHorizontal, Pencil, RotateCw, Trash2 } from 'lucide-react-native';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { NoAccess } from '@/components/Guard';
import {
  Avatar,
  Badge,
  Banner,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  ListRow,
  LoadingState,
  PageHeader,
  Pressy,
  Sheet,
  Txt,
  useLayout,
  useToast,
  Canvas,
} from '@/components/ui';
import {
  newClientId,
  useGroup,
  useDeleteMessage,
  useEditMessage,
  useGroupMembers,
  useLastReadAtOpen,
  useLinkedTasks,
  useMarkRead,
  useMessages,
  useMessageStream,
  useSendMessage,
  type Message,
} from '@/features/chat/api';
import type { Attachment } from '@/features/chat/attachments';
import { DoNotDisturbNotice } from '@/features/availability/availability';
import { Composer } from '@/features/chat/Composer';
import { MessageAttachment } from '@/features/chat/MessageAttachment';
import { canEditMessage, isFirstUnread } from '@/features/chat/messageRules';
import { isOrgAdmin } from '@/features/admin/members';
import { formatDay, formatTime, isSameDay } from '@/lib/dates';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { curve, radius, space } from '@/theme/tokens';

export default function ConversationRoute() {
  const { groupId, message } = useLocalSearchParams<{ groupId: string; message?: string }>();
  const qc = useQueryClient();
  const group = useGroup(groupId, true);
  const lostAccess = group.isSuccess && !group.data;
  useEffect(() => {
    // Revoked or forbidden: drop any cached messages for this group.
    if (lostAccess) qc.removeQueries({ queryKey: ['messages', groupId] });
  }, [lostAccess, groupId, qc]);
  if (group.isLoading) return <LoadingState />;
  if (group.error) return <ErrorState error={group.error} onRetry={() => group.refetch()} />;
  if (!group.data) return <NoAccess what="chat" />;
  return (
    <Conversation
      key={groupId}
      groupId={groupId}
      target={message}
      name={group.data.name}
      department={group.data.department?.name ?? null}
      archived={!!group.data.archived_at}
    />
  );
}

type Linked = { id: string; title: string; status: string; source_message_id: string | null };

function Conversation({
  groupId,
  target,
  name,
  department,
  archived,
}: {
  groupId: string;
  /** Opened from a search result, task or notification: show this message. */
  target?: string;
  name: string;
  department: string | null;
  archived: boolean;
}) {
  const account = useAccount();
  const { can } = useAuth();
  const router = useRouter();
  const { width } = useLayout();
  const { colors } = useTheme();
  const canRead = can('chat.read', groupId);
  const canSend = can('chat.send', groupId) && !archived;
  const canCreateTask = can('tasks.create', groupId);
  const messages = useMessages(groupId, canRead);
  useMessageStream(groupId, canRead);
  const members = useGroupMembers(groupId);
  const linked = useLinkedTasks(groupId, can('tasks.read', groupId));
  const send = useSendMessage(groupId);
  const markRead = useMarkRead(groupId);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [actionsFor, setActionsFor] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [deleting, setDeleting] = useState<Message | null>(null);
  const editMessage = useEditMessage(groupId);
  const deleteMessage = useDeleteMessage(groupId);
  const toast = useToast();
  const lastRead = useLastReadAtOpen(groupId, account.userId);
  const listRef = useRef<FlatList<Message>>(null);
  const scrolledTo = useRef<string | null>(null);
  const [fadedFor, setFadedFor] = useState<string | null>(null);

  const list = useMemo(() => messages.data?.pages.flat() ?? [], [messages.data]);
  const byId = useMemo(() => new Map(list.map((m) => [m.id, m])), [list]);
  const tasksByMessage = useMemo(() => {
    const map = new Map<string, Linked[]>();
    for (const t of (linked.data ?? []) as Linked[])
      if (t.source_message_id) map.set(t.source_message_id, [...(map.get(t.source_message_id) ?? []), t]);
    return map;
  }, [linked.data]);

  const newest = list[0]?.id;
  useEffect(() => {
    // Waits for lastRead so the "New messages" line uses the value from before this visit.
    if (newest && !newest.startsWith('local-') && lastRead.isFetched) markRead.mutate(account.userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mark read when the newest message changes
  }, [newest, account.userId, lastRead.isFetched]);

  // ponytail: pages back one at a time. Load around the message if chats grow past tens of thousands.
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isLoading: messagesLoading } = messages;
  const targetIndex = target ? list.findIndex((m) => m.id === target) : -1;
  const jumpFailed = !!target && targetIndex < 0 && !messagesLoading && !hasNextPage;
  const highlight = target && targetIndex >= 0 && fadedFor !== target ? target : null;
  useEffect(() => {
    if (target && targetIndex < 0 && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [target, targetIndex, hasNextPage, isFetchingNextPage, fetchNextPage]);
  useEffect(() => {
    if (!target || targetIndex < 0 || scrolledTo.current === target) return;
    scrolledTo.current = target;
    listRef.current?.scrollToIndex({ index: targetIndex, animated: true, viewPosition: 0.5 });
  }, [target, targetIndex]);
  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => setFadedFor(highlight), 3000);
    return () => clearTimeout(t);
  }, [highlight]);

  const doSend = (body: string, mentions: string[], attachment: Attachment | null, clientId = newClientId()) =>
    send.mutate({
      body,
      mentions,
      attachment,
      replyToId: replyTo?.id ?? null,
      clientId,
      authorId: account.userId,
      authorName: account.profile?.display_name ?? 'You',
      authorAvatar: account.profile?.avatar_path,
    });

  const memberOptions = (members.data ?? []).filter((m) => m.id !== account.userId);
  const openDetails = () => router.push({ pathname: '/chats/[groupId]/info', params: { groupId } });
  const canAddPeople = isOrgAdmin(account) || can('chat.manage_members', groupId);

  return (
    <Canvas main>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }} keyboardVerticalOffset={0}>
        <View>
          <PageHeader
            title={name}
            subtitle={
              [
                department,
                members.data ? (members.data.length === 1 ? '1 member' : `${members.data.length} members`) : null,
                archived ? 'Archived' : null,
              ]
                .filter(Boolean)
                .join(' · ') || undefined
            }
            back={width < 1024 ? '/chats' : undefined}
            actions={<IconButton icon={Info} label="Chat details" onPress={openDetails} />}
          />
        </View>
        {!canRead ? (
          <EmptyState title="You can't read messages in this chat" body="Ask an administrator for chat access." />
        ) : messages.isLoading ? (
          <LoadingState />
        ) : messages.error ? (
          <ErrorState error={messages.error} onRetry={() => messages.refetch()} />
        ) : (
          <FlatList
            ref={listRef}
            inverted
            data={list}
            extraData={highlight}
            onScrollToIndexFailed={(info) => {
              // Not measured yet: get close, then try again.
              listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
              setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.5 }), 120);
            }}
            keyExtractor={(m) => m.client_id ?? m.id}
            contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.md }}
            onEndReached={() => messages.hasNextPage && !messages.isFetchingNextPage && messages.fetchNextPage()}
            onEndReachedThreshold={0.3}
            ListFooterComponent={
              messages.isFetchingNextPage ? <ActivityIndicator style={{ margin: space.md }} color={colors.textSubtle} /> : undefined
            }
            ListEmptyComponent={
              <View style={{ transform: [{ scaleY: -1 }] }}>
                <EmptyState
                  title="No messages yet"
                  body={canSend ? 'Send the first message.' : undefined}
                  action={members.data?.length === 1 && canAddPeople ? { label: 'Add people', onPress: openDetails } : undefined}
                />
              </View>
            }
            renderItem={({ item, index }) => {
              const older = list[index + 1];
              const showDay = !older || !isSameDay(new Date(older.created_at), new Date(item.created_at));
              const grouped =
                !!older &&
                !showDay &&
                older.author_id === item.author_id &&
                new Date(item.created_at).getTime() - new Date(older.created_at).getTime() < 5 * 60_000;
              return (
                <>
                  <MessageItem
                    m={item}
                    grouped={grouped && !item.reply_to_id}
                    mine={item.author_id === account.userId}
                    mentionsMe={item.mentions.includes(account.userId)}
                    replied={item.reply_to_id ? (byId.get(item.reply_to_id) ?? null) : undefined}
                    tasks={tasksByMessage.get(item.id) ?? []}
                    highlighted={highlight === item.id}
                    onActions={() => setActionsFor(item)}
                    onRetry={() =>
                      send.mutate({
                        body: item.body,
                        mentions: item.mentions,
                        replyToId: item.reply_to_id,
                        clientId: item.client_id!,
                        attachment:
                          item.attachment_path && item.attachment_name
                            ? {
                                path: item.attachment_path,
                                name: item.attachment_name,
                                type: item.attachment_type ?? '',
                                size: item.attachment_size ?? 0,
                              }
                            : null,
                        authorId: account.userId,
                        authorName: account.profile?.display_name ?? 'You',
                        authorAvatar: account.profile?.avatar_path,
                      })
                    }
                    onOpenTask={(id) => router.push({ pathname: '/tasks/[taskId]', params: { taskId: id } })}
                  />
                  {isFirstUnread(item, older, lastRead.data, account.userId) ? <DayDivider label="New messages" /> : null}
                  {showDay ? <DayDivider label={formatDay(new Date(item.created_at))} /> : null}
                </>
              );
            }}
          />
        )}
        {jumpFailed ? <Banner tone="info" message="That message isn't available. It may have been deleted." /> : null}
        {archived ? <Banner tone="warning" message="This chat is archived. You can read it but not post." /> : null}
        <DoNotDisturbNotice />
        {canRead ? (
          <Composer
            groupName={name}
            groupId={groupId}
            members={memberOptions}
            disabled={!canSend}
            replyTo={replyTo ? { id: replyTo.id, author: replyTo.author?.display_name ?? 'Unknown', body: replyTo.body } : null}
            onCancelReply={() => setReplyTo(null)}
            onSend={(body, mentions, attachment) => {
              doSend(body, mentions, attachment);
              setReplyTo(null);
            }}
            editing={
              editing ? { id: editing.id, body: editing.body, mentions: editing.mentions, hasFile: !!editing.attachment_path } : null
            }
            onCancelEdit={() => setEditing(null)}
            onSaveEdit={async (body, mentions) => {
              await editMessage.mutateAsync({ id: editing!.id, body, mentions });
              setEditing(null);
            }}
          />
        ) : null}

        <Sheet visible={!!actionsFor} onClose={() => setActionsFor(null)} title="Message actions">
          {actionsFor ? (
            <View>
              <Txt tone="muted" numberOfLines={3} style={{ marginBottom: space.sm }}>
                {actionsFor.author?.display_name}: {actionsFor.body}
              </Txt>
              {canSend && !actionsFor.pending ? (
                <ListRow
                  icon={CornerUpLeft}
                  title="Reply"
                  onPress={() => {
                    setReplyTo(actionsFor);
                    setActionsFor(null);
                  }}
                />
              ) : null}
              {canCreateTask && !actionsFor.pending ? (
                <ListRow
                  icon={ListPlus}
                  title="Make a task from this message"
                  subtitle="Turns this message into a task"
                  onPress={() => {
                    const id = actionsFor.id;
                    setActionsFor(null);
                    router.push({ pathname: '/tasks/create', params: { messageId: id } });
                  }}
                />
              ) : null}
              {canEditMessage(actionsFor, account.userId) && canSend ? (
                <ListRow
                  icon={Pencil}
                  title="Edit message"
                  subtitle="You can edit for 15 minutes after sending"
                  onPress={() => {
                    setEditing(actionsFor);
                    setReplyTo(null);
                    setActionsFor(null);
                  }}
                />
              ) : null}
              {isOrgAdmin(account) && !actionsFor.pending ? (
                <ListRow
                  destructive
                  icon={Trash2}
                  title="Delete message"
                  subtitle="Removes it for everyone"
                  onPress={() => {
                    setDeleting(actionsFor);
                    setActionsFor(null);
                  }}
                />
              ) : null}
              {(tasksByMessage.get(actionsFor.id) ?? []).map((t) => (
                <ListRow
                  key={t.id}
                  icon={CheckSquare}
                  title={`Open task: ${t.title}`}
                  onPress={() => {
                    setActionsFor(null);
                    router.push({ pathname: '/tasks/[taskId]', params: { taskId: t.id } });
                  }}
                />
              ))}
              {!canSend && !canCreateTask && !isOrgAdmin(account) ? (
                <Txt tone="subtle">No actions are available to you for this message.</Txt>
              ) : null}
            </View>
          ) : null}
        </Sheet>
        <ConfirmDialog
          visible={!!deleting}
          title="Delete this message?"
          body="It will be removed for everyone, along with any file attached to it. Replies lose their quote and tasks made from it lose their link. This can't be undone."
          confirmLabel="Delete message"
          destructive
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await deleteMessage.mutateAsync(deleting!.id);
            toast('Message deleted');
          }}
        />
      </KeyboardAvoidingView>
    </Canvas>
  );
}

function DayDivider({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginVertical: space.md }}>
      <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.borderSubtle }} />
      <Txt variant="caption" tone="subtle">
        {label}
      </Txt>
      <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.borderSubtle }} />
    </View>
  );
}

type ItemProps = {
  m: Message;
  grouped: boolean;
  mine: boolean;
  mentionsMe: boolean;
  replied: Message | null | undefined;
  tasks: Linked[];
  highlighted: boolean;
  onActions: () => void;
  onRetry: () => void;
  onOpenTask: (id: string) => void;
};

const MessageItem = memo(function MessageItem({
  m,
  grouped,
  mine,
  mentionsMe,
  replied,
  tasks,
  highlighted,
  onActions,
  onRetry,
  onOpenTask,
}: ItemProps) {
  const { colors } = useTheme();
  // The "…" stays reachable by keyboard and screen reader; it only shows when you're on the message.
  const [tapped, setTapped] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const author = m.author?.display_name ?? 'Unknown';
  // iMessage over the wallpaper: outgoing tint bubble on the right; incoming glass bubble on the left with avatar.
  const bubble = mine
    ? { bg: colors.selected, fg: colors.onSelected, border: colors.selected }
    : { bg: colors.card, fg: colors.text, border: mentionsMe ? colors.primary : colors.glassBorder };
  return (
    <View
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      style={[
        styles.row,
        { marginTop: grouped ? 3 : space.md, flexDirection: mine ? 'row-reverse' : 'row' },
        // Works on either bubble color: the band sits behind the whole message.
        highlighted && { backgroundColor: colors.primarySurface, borderRadius: radius.control },
      ]}
    >
      {!mine ? (
        <View style={{ width: 32 }}>{!grouped ? <Avatar name={author} path={m.author?.avatar_path} size={32} /> : null}</View>
      ) : null}
      <View style={[styles.col, { alignItems: mine ? 'flex-end' : 'flex-start' }]}>
        {!grouped ? (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm, paddingHorizontal: 4 }}>
            <Txt variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>
              {mine ? 'You' : author}
            </Txt>
            <Txt variant="caption" tone="subtle" numeric>
              {formatTime(m.created_at)}
            </Txt>
            {mentionsMe ? <Badge label="Mentions you" tone="primary" /> : null}
          </View>
        ) : null}
        <Pressy
          onPress={() => setTapped((t) => !t)}
          onLongPress={onActions}
          delayLongPress={350}
          accessibilityLabel={`${mine ? 'You' : author}, ${formatTime(m.created_at)}: ${m.body}${m.attachment_name ? ` (file: ${m.attachment_name})` : ''}${m.edited_at ? ', edited' : ''}`}
          accessibilityHint="Tap to show the actions button, or long press for message actions"
          focusRadius={radius.surface}
          style={[
            styles.bubble,
            mine ? styles.bubbleMine : styles.bubbleTheirs,
            {
              backgroundColor: bubble.bg,
              borderColor: bubble.border,
              opacity: m.pending === 'sending' ? 0.7 : 1,
            },
          ]}
        >
          {replied !== undefined ? (
            <View style={[styles.quote, { borderLeftColor: mine ? colors.onSelected : colors.border }]}>
              <Txt variant="caption" numberOfLines={2} style={{ color: bubble.fg, opacity: 0.75 }}>
                {replied ? `${replied.author?.display_name ?? 'Unknown'}: ${replied.body}` : 'Reply to an earlier message'}
              </Txt>
            </View>
          ) : null}
          {m.attachment_path ? (
            <MessageAttachment
              path={m.attachment_path}
              name={m.attachment_name}
              type={m.attachment_type}
              size={m.attachment_size}
              mine={mine}
              pending={!!m.pending}
            />
          ) : null}
          {/* Plain text only: user content is never rendered as HTML. */}
          {m.body ? (
            <Txt selectable style={{ color: bubble.fg }}>
              {m.body}
            </Txt>
          ) : null}
          {m.edited_at ? (
            <Txt variant="caption" style={{ color: bubble.fg, opacity: 0.7, alignSelf: 'flex-end', fontSize: 11, lineHeight: 13 }}>
              Edited
            </Txt>
          ) : null}
        </Pressy>
        {tasks.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: mine ? 'flex-end' : 'flex-start' }}>
            {tasks.map((t) => (
              <Pressy
                key={t.id}
                onPress={() => onOpenTask(t.id)}
                accessibilityRole="link"
                accessibilityLabel={`Linked task: ${t.title}`}
                focusRadius={999}
              >
                <Badge label={`Task: ${t.title}`} tone="info" icon={CheckSquare} />
              </Pressy>
            ))}
          </View>
        ) : null}
        {m.pending === 'failed' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <AlertCircle size={14} color={colors.danger} />
            <Txt variant="caption" tone="danger">
              Not sent
            </Txt>
            <Button label="Retry" icon={RotateCw} variant="ghost" size="sm" onPress={onRetry} />
          </View>
        ) : m.pending === 'sending' ? (
          <Txt variant="caption" tone="subtle">
            Sending…
          </Txt>
        ) : null}
      </View>
      {!m.pending ? (
        <View
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{ alignSelf: 'center', opacity: tapped || hovered || focused ? 1 : 0 }}
        >
          <IconButton icon={MoreHorizontal} label={`Actions for message from ${mine ? 'you' : author}`} onPress={onActions} />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { alignItems: 'flex-end', gap: space.sm },
  col: { flexShrink: 1, maxWidth: '78%', gap: 4 },
  bubble: { borderWidth: 1, paddingHorizontal: space.md + 2, paddingVertical: space.sm, gap: 4, maxWidth: '100%', ...curve },
  bubbleMine: { borderRadius: 20, borderBottomRightRadius: 6 },
  bubbleTheirs: { borderRadius: 20, borderBottomLeftRadius: 6 },
  quote: { borderLeftWidth: 2, paddingLeft: space.sm, marginBottom: 2 },
});

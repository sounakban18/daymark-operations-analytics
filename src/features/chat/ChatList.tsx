import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter } from 'expo-router';
import { AtSign, MessagesSquare, Plus } from 'lucide-react-native';
import { useContext, useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { TopActions } from '@/components/AppShell';
import { Avatar, Button, EmptyState, ErrorState, ListRow, LoadingState, PageHeader, SearchField, SectionTitle, Txt } from '@/components/ui';
import { isOrgAdmin } from '@/features/admin/members';
import { DoNotDisturbNotice } from '@/features/availability/availability';
import { BottomInsetContext } from '@/components/ui/Layout';
import { formatRelative } from '@/lib/dates';
import { unwrap } from '@/lib/errors';
import { db } from '@/lib/supabase';
import { useAccount } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { useGroups, type GroupSummary } from './api';
import { NewChatSheet } from './NewChatSheet';

function useMessageSearch(term: string) {
  const [debounced, setDebounced] = useState(term);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 300);
    return () => clearTimeout(t);
  }, [term]);
  return useQuery({
    queryKey: ['messages', 'search', debounced],
    enabled: debounced.length >= 2,
    // Server-side search; RLS limits results to groups the caller can read.
    queryFn: async () =>
      unwrap(
        await db()
          .from('messages')
          .select('id, body, created_at, group_id, grp:groups(name), author:profiles!messages_author_id_fkey(display_name, avatar_path)')
          .ilike('body', `%${debounced.replace(/[%_\\]/g, (m) => `\\${m}`)}%`)
          .order('created_at', { ascending: false })
          .limit(20),
      ),
  });
}

export function ChatList({ pane = false }: { pane?: boolean }) {
  const account = useAccount();
  const { colors } = useTheme();
  const bottomInset = useContext(BottomInsetContext);
  const router = useRouter();
  const pathname = usePathname();
  const q = useGroups();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const results = useMessageSearch(search);
  const term = search.trim().toLowerCase();
  const groups = (q.data ?? []).filter((g) => !term || g.name.toLowerCase().includes(term));
  // Creating chats: workspace owner / administrators only (groups_admin_guard enforces it).
  const canCreate = isOrgAdmin(account);

  const open = (id: string) => router.push({ pathname: '/chats/[groupId]', params: { groupId: id } });

  const renderGroup = ({ item: g }: { item: GroupSummary }) => (
    <ListRow
      leading={<Avatar name={g.name} size={48} />}
      title={g.name}
      emphasize={g.unread_count > 0}
      subtitle={
        g.last_message_body ? `${g.last_message_author ?? 'Someone'}: ${g.last_message_body}` : (g.department_name ?? 'No messages yet')
      }
      selected={pathname === `/chats/${g.id}`}
      onPress={() => open(g.id)}
      accessibilityLabel={`${g.name}${g.unread_count ? `, ${g.unread_count} unread` : ''}${g.has_mention ? ', mentions you' : ''}`}
      trailing={
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Txt variant="caption" tone="subtle" numeric>
            {g.last_message_at ? formatRelative(g.last_message_at) : ''}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {g.has_mention ? <AtSign size={14} color={colors.primary} accessibilityLabel="Mentions you" /> : null}
            {g.unread_count > 0 ? (
              <View style={[styles.unread, { backgroundColor: colors.primary }]}>
                <Txt variant="caption" tone="onPrimary" numeric style={{ fontSize: 12, fontWeight: '700' }}>
                  {g.unread_count > 99 ? '99+' : g.unread_count}
                </Txt>
              </View>
            ) : null}
          </View>
        </View>
      }
    />
  );

  return (
    <View style={{ flex: 1, paddingHorizontal: pane ? space.md : 0 }}>
      <PageHeader
        large
        title="Chats"
        actions={
          <>
            {canCreate ? <Button label="New chat" icon={Plus} size="sm" variant="secondary" onPress={() => setCreateOpen(true)} /> : null}
            {!pane ? <TopActions /> : null}
          </>
        }
      />
      <View style={{ paddingBottom: space.sm, gap: space.sm }}>
        <DoNotDisturbNotice />
        <SearchField value={search} onChangeText={setSearch} placeholder="Search chats and messages" label="Search chats" />
      </View>
      {q.isLoading ? (
        <LoadingState />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <FlatList
          data={groups}
          keyExtractor={(g) => g.id}
          renderItem={renderGroup}
          contentContainerStyle={{ paddingBottom: bottomInset + space.lg }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            term ? (
              <Txt tone="subtle" style={{ padding: space.md }}>
                No chats match “{search.trim()}”.
              </Txt>
            ) : (
              <EmptyState icon={MessagesSquare} title="No chats yet" body="You'll see a chat here once an administrator adds you to it." />
            )
          }
          ListFooterComponent={
            term.length >= 2 ? (
              <View style={{ paddingTop: space.md }}>
                <SectionTitle title="Messages" />
                {results.isLoading ? <LoadingState /> : null}
                {(results.data ?? []).map((m) => (
                  <ListRow
                    key={m.id}
                    title={m.body}
                    subtitle={`${m.author?.display_name ?? 'Someone'} in ${m.grp?.name ?? 'a chat'} · ${formatRelative(m.created_at)}`}
                    onPress={() => router.push({ pathname: '/chats/[groupId]', params: { groupId: m.group_id, message: m.id } })}
                  />
                ))}
                {results.data && !results.data.length ? (
                  <Txt tone="subtle" style={{ padding: space.md }}>
                    No messages match “{search.trim()}”.
                  </Txt>
                ) : null}
              </View>
            ) : undefined
          }
        />
      )}
      <NewChatSheet visible={createOpen} onClose={() => setCreateOpen(false)} onCreated={(id) => open(id)} />
    </View>
  );
}

const styles = StyleSheet.create({
  unread: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center' },
});

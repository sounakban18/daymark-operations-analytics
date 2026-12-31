import { useRouter } from 'expo-router';
import { Hash, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { RequirePermission } from '@/components/Guard';
import { Badge, Button, EmptyState, ErrorState, ListRow, LoadingState, PageHeader, Screen, Txt } from '@/components/ui';
import { useAllGroups } from '@/features/admin/api';
import { isOrgAdmin } from '@/features/admin/members';
import { CHATS_PRIVACY } from '@/features/admin/wording';
import { NewChatSheet } from '@/features/chat/NewChatSheet';
import { useAccount } from '@/providers/AuthProvider';

function GroupsScreen() {
  // Creating chats: workspace owner / administrators only (groups_admin_guard enforces it).
  const canCreate = isOrgAdmin(useAccount());
  const q = useAllGroups();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <Screen
      header={
        <PageHeader
          title="Manage chats"
          subtitle={CHATS_PRIVACY}
          back="/admin"
          actions={canCreate ? <Button label="New chat" icon={Plus} size="sm" onPress={() => setOpen(true)} /> : undefined}
        />
      }
    >
      {q.isLoading ? (
        <LoadingState />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <EmptyState
          icon={Hash}
          title="No chats yet"
          action={canCreate ? { label: 'Create a chat', onPress: () => setOpen(true) } : undefined}
        />
      ) : (
        <View>
          {q.data.map((g) => (
            <ListRow
              key={g.id}
              icon={Hash}
              title={g.name}
              subtitle={[g.department?.name, g.description].filter(Boolean).join(' · ') || undefined}
              trailing={
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Txt variant="caption" tone="subtle" numeric>
                    {g.group_members[0]?.count === 1 ? '1 member' : `${g.group_members[0]?.count ?? 0} members`}
                  </Txt>
                  {g.archived_at ? <Badge label="Archived" /> : null}
                </View>
              }
              onPress={() => router.push({ pathname: '/admin/groups/[groupId]', params: { groupId: g.id } })}
              chevron
            />
          ))}
        </View>
      )}
      <NewChatSheet
        visible={open}
        onClose={() => setOpen(false)}
        onCreated={(id) => router.push({ pathname: '/admin/groups/[groupId]', params: { groupId: id } })}
      />
    </Screen>
  );
}

export default function GroupsRoute() {
  return (
    <RequirePermission perm="admin.groups.manage">
      <GroupsScreen />
    </RequirePermission>
  );
}

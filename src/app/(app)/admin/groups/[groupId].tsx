import { useLocalSearchParams } from 'expo-router';

import { NoAccess, RequirePermission } from '@/components/Guard';
import { ErrorState, LoadingState, PageHeader, Screen } from '@/components/ui';
import { useGroup } from '@/features/chat/api';
import { GroupSettings } from '@/features/chat/GroupSettings';

function AdminGroup() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const group = useGroup(groupId);
  if (group.isLoading) return <LoadingState />;
  if (group.error) return <ErrorState error={group.error} onRetry={() => group.refetch()} />;
  if (!group.data) return <NoAccess what="chat" />;
  return (
    <Screen maxWidth={640} header={<PageHeader title="Chat details" back="/admin/groups" />}>
      <GroupSettings groupId={groupId} />
    </Screen>
  );
}

export default function AdminGroupRoute() {
  return (
    <RequirePermission perm="admin.groups.manage">
      <AdminGroup />
    </RequirePermission>
  );
}

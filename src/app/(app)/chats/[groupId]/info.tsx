import { useLocalSearchParams } from 'expo-router';

import { NoAccess } from '@/components/Guard';
import { ErrorState, LoadingState, PageHeader, Screen } from '@/components/ui';
import { useGroup } from '@/features/chat/api';
import { GroupSettings } from '@/features/chat/GroupSettings';

export default function GroupInfo() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const group = useGroup(groupId);
  if (group.isLoading) return <LoadingState />;
  if (group.error) return <ErrorState error={group.error} onRetry={() => group.refetch()} />;
  if (!group.data) return <NoAccess what="chat" />;
  return (
    <Screen maxWidth={640} header={<PageHeader title="Chat details" back={`/chats/${groupId}`} />}>
      <GroupSettings groupId={groupId} />
    </Screen>
  );
}

import { MessagesSquare } from 'lucide-react-native';
import { View } from 'react-native';

import { Canvas, EmptyState, useLayout } from '@/components/ui';
import { ChatList } from '@/features/chat/ChatList';
import { space } from '@/theme/tokens';

export default function ChatsIndex() {
  const { width, gutter } = useLayout();
  // On wide screens the list lives in the layout's left pane.
  if (width >= 1024) {
    return (
      <Canvas style={{ justifyContent: 'center' }}>
        <EmptyState icon={MessagesSquare} title="Pick a chat" body="Choose a chat on the left to read and reply." />
      </Canvas>
    );
  }
  return (
    <Canvas>
      <View style={{ flex: 1, paddingHorizontal: gutter - space.md }}>
        <ChatList />
      </View>
    </Canvas>
  );
}

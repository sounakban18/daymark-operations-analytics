import { useRouter } from 'expo-router';
import { Compass } from 'lucide-react-native';

import { EmptyState, Screen } from '@/components/ui';

export default function NotFound() {
  const router = useRouter();
  return (
    <Screen>
      <EmptyState
        icon={Compass}
        title="Page not found"
        body="This page doesn't exist or has moved."
        action={{ label: 'Go home', onPress: () => router.replace('/') }}
      />
    </Screen>
  );
}

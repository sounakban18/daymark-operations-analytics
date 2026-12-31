import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Card, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { space } from '@/theme/tokens';

import { usePushSwitch } from './push';

/** Home, once: browsers only let a site ask after someone presses something. */
export function PushCard() {
  const { canAsk, pending, turnOn, dismiss } = usePushSwitch();
  const [error, setError] = useState<string | null>(null);
  if (!canAsk && !error) return null;
  return (
    <Card style={{ gap: space.sm }}>
      <Txt variant="heading">Get notified on this device</Txt>
      <Txt variant="bodySmall" tone="subtle">
        Daymark can alert you about new messages, tasks and approvals when the app is closed. Alerts never show the message or task itself.
      </Txt>
      {error ? <Banner message={error} /> : null}
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        <Button
          label="Turn on"
          size="sm"
          loading={pending}
          onPress={() => {
            setError(null);
            turnOn().catch((e: unknown) => setError(errorMessage(e)));
          }}
        />
        <Button
          label="Not now"
          variant="ghost"
          size="sm"
          onPress={() => {
            setError(null);
            dismiss();
          }}
        />
      </View>
    </Card>
  );
}

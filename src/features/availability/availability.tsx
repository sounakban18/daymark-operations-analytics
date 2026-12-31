import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellOff } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { Banner, Button, Card, ConfirmDialog, Toggle, Txt, useToast } from '@/components/ui';
import { isOrgAdmin } from '@/features/admin/members';
import { formatDue } from '@/lib/dates';
import { errorMessage, unwrap } from '@/lib/errors';
import { db } from '@/lib/supabase';
import { useAccount } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

// "Do not disturb" for the owner and administrators (offline mode in the database).
// The state lives on the server, so it survives refreshes and follows you across
// tabs and devices; the database decides what's hidden and held. This file only
// shows it and switches it.

export type Availability = { offline_since: string | null; held_notifications: number; held_messages: number };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "3 notifications and 1 message". Empty when nothing is waiting. */
export function waitingText(a: { notifications: number; messages: number }): string {
  const parts = [a.notifications ? plural(a.notifications, 'notification') : '', a.messages ? plural(a.messages, 'message') : ''].filter(
    Boolean,
  );
  return parts.join(' and ');
}

export function useAvailability(enabled: boolean) {
  return useQuery({
    queryKey: ['availability'],
    enabled,
    queryFn: async () => unwrap(await db().rpc('my_availability')) as unknown as Availability,
    // Counts of what's waiting stay fresh without subscribing to everything.
    refetchInterval: (q) => (q.state.data?.offline_since ? 30_000 : false),
    refetchOnWindowFocus: true,
  });
}

/** Other tabs and devices follow straight away. */
export function useAvailabilityStream(userId: string | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    const client = db();
    const channel = client
      .channel(`availability:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_availability', filter: `user_id=eq.${userId}` }, () => {
        void qc.invalidateQueries({ queryKey: ['availability'] });
        void qc.invalidateQueries({ queryKey: ['messages'] });
        void qc.invalidateQueries({ queryKey: ['groups', 'list'] });
        void qc.invalidateQueries({ queryKey: ['notifications'] });
      })
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [userId, qc]);
}

function useSetOffline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (offline: boolean) =>
      unwrap(await db().rpc('set_offline_mode', { p_offline: offline })) as unknown as { notifications: number; messages: number },
    onSuccess: (_r, offline) => {
      void qc.invalidateQueries({ queryKey: ['availability'] });
      void qc.invalidateQueries({ queryKey: ['messages'] });
      void qc.invalidateQueries({ queryKey: ['groups', 'list'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'active-users'] });
      // Turned off: show as online now rather than at the next heartbeat.
      if (!offline) void db().rpc('heartbeat', { p_state: 'active', p_client: Platform.OS });
    },
  });
}

/** Turning it off delivers everything; on failure nothing is lost and it stays on. */
function useTurnOff() {
  const set = useSetOffline();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const turnOff = async () => {
    setError(null);
    try {
      const delivered = waitingText(await set.mutateAsync(false));
      toast(delivered ? `Do not disturb is off. ${delivered} delivered.` : 'Do not disturb is off.');
    } catch (e) {
      setError(`${errorMessage(e)} Do not disturb is still on and nothing was lost.`);
    }
  };
  return { turnOff, error, pending: set.isPending };
}

/** My account: the switch itself. Only administrators see it; the server enforces that too. */
export function DoNotDisturbControl() {
  const account = useAccount();
  const toast = useToast();
  const allowed = isOrgAdmin(account);
  const q = useAvailability(allowed);
  const set = useSetOffline();
  const { turnOff, error, pending } = useTurnOff();
  const [confirm, setConfirm] = useState(false);
  if (!allowed || !q.data) return null;
  const on = !!q.data.offline_since;
  const waiting = waitingText({ notifications: q.data.held_notifications, messages: q.data.held_messages });

  return (
    <Card style={{ gap: space.sm }}>
      <View style={styles.row}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="heading">Do not disturb</Txt>
          <Txt variant="bodySmall" tone="subtle">
            {on
              ? `On since ${formatDue(q.data.offline_since as string)}. ${waiting ? `Waiting for you: ${waiting}.` : 'Nothing is waiting yet.'}`
              : 'Pause new messages and notifications without affecting your team.'}
          </Txt>
        </View>
        <Toggle
          label="Do not disturb"
          value={on}
          disabled={pending || set.isPending}
          onValueChange={(next) => {
            if (next) setConfirm(true);
            else void turnOff();
          }}
        />
      </View>
      {error ? <Banner message={error} /> : null}
      <ConfirmDialog
        visible={confirm}
        title="Turn on Do not disturb?"
        body="You'll show as offline. New messages from others stay hidden from you and all your notifications wait until you turn this off, on all your devices. The rest of the team keeps chatting as normal. You can still send messages."
        confirmLabel="Turn on"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          await set.mutateAsync(true);
          toast('Do not disturb is on');
        }}
      />
    </Card>
  );
}

/** Home, chats and notifications: says why new things aren't appearing, with the way out. */
export function DoNotDisturbNotice() {
  const account = useAccount();
  const { colors } = useTheme();
  const q = useAvailability(isOrgAdmin(account));
  const { turnOff, error, pending } = useTurnOff();
  if (!q.data?.offline_since) return null;
  const waiting = waitingText({ notifications: q.data.held_notifications, messages: q.data.held_messages });
  return (
    <Card style={{ gap: space.sm }}>
      <View style={styles.row}>
        <BellOff size={18} color={colors.textMuted} strokeWidth={2.2} />
        <Txt variant="bodySmall" style={{ flex: 1, minWidth: 0 }}>
          Do not disturb is on. {waiting ? `Waiting for you: ${waiting}.` : 'New messages and notifications will wait for you.'}
        </Txt>
        <Button label="Turn off" size="sm" variant="secondary" loading={pending} onPress={() => void turnOff()} />
      </View>
      {error ? <Banner message={error} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});

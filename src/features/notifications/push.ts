// Phones: push arrives with the phone app, which needs expo-notifications and a new
// build (docs/PUSH_NOTIFICATIONS_PLAN.md). Until then the switch stays hidden. The
// web version is push.web.ts; both export the same names.

export type PushState = 'unsupported' | 'install' | 'off' | 'on' | 'blocked';

export function usePush(_userId: string): void {}

export function usePushSwitch() {
  const noop = async () => undefined;
  return { state: 'unsupported' as PushState, pending: false, canAsk: false, turnOn: noop, turnOff: noop, dismiss: () => undefined };
}

export async function forgetThisDevice(): Promise<void> {}

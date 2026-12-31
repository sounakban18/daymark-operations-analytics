import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import Home from '@/app/(app)/home';
import type { Account } from '@/providers/AuthProvider';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { verifyPin } from '../api';
import { AppLockGate } from '../AppLock';
import { unlockWithBiometric } from '../biometric';
import { toBase64Url } from '../rules';

const mockAccount: Account = {
  userId: 'home-lock-user',
  email: 'member@example.test',
  profile: null,
  membership: null,
  orgName: null,
  isPlatformOwner: false,
  perms: new Map(),
  nav: ['home'],
  departments: [],
  mustChangePassword: false,
};
const mockSession = { access_token: '' };

jest.mock('expo-router', () => ({ useRouter: jest.fn(), useFocusEffect: jest.fn() }));
jest.mock('@/providers/AuthProvider', () => ({
  useAccount: () => mockAccount,
  useAuth: () => ({ session: mockSession, can: () => false }),
}));
jest.mock('@/features/availability/availability', () => ({ DoNotDisturbNotice: () => null }));
jest.mock('@/features/notifications/PushCard', () => ({ PushCard: () => null }));
jest.mock('@/features/notifications/api', () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock('../api', () => ({
  useLockStatus: () => ({ data: { has_pin: true, reset_required: false } }),
  useInvalidateLock: jest.fn(),
  verifyPin: jest.fn(),
}));
jest.mock('../biometric', () => ({
  biometricLabel: () => 'Face ID',
  deviceIdHere: () => 'enrolled',
  unlockWithBiometric: jest.fn(async () => 'cancelled'),
}));

function openHome() {
  return render(
    <ThemeProvider>
      <AppLockGate account={mockAccount}>
        <Home />
      </AppLockGate>
    </ThemeProvider>,
  );
}

async function pressLock() {
  await fireEvent.press(await screen.findByLabelText('Lock Daymark'));
  expect(screen.getByText('Daymark is locked')).toBeTruthy();
  expect(screen.getByLabelText('0 of 4 digits entered')).toBeTruthy();
  expect(screen.queryByLabelText('Lock Daymark')).toBeNull();
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  const claims = { amr: [{ timestamp: Math.floor(Date.now() / 1000) }] };
  mockSession.access_token = `x.${toBase64Url(new TextEncoder().encode(JSON.stringify(claims)))}.y`;
});

it('locks Home immediately, stays locked after a wrong PIN and returns on a verified PIN', async () => {
  jest.mocked(verifyPin).mockResolvedValueOnce({ ok: false, reason: 'wrong' }).mockResolvedValueOnce({ ok: true });
  await openHome();
  await pressLock();
  expect(unlockWithBiometric).not.toHaveBeenCalled();
  for (const digit of '1357') await fireEvent.press(screen.getByLabelText(digit));
  expect(await screen.findByText('Wrong PIN. Try again.')).toBeTruthy();
  expect(screen.queryByLabelText('Lock Daymark')).toBeNull();
  for (const digit of '2580') await fireEvent.press(screen.getByLabelText(digit));
  expect(await screen.findByLabelText('Lock Daymark')).toBeTruthy();
  expect(verifyPin).toHaveBeenLastCalledWith('2580');
  expect(screen.queryByText('Daymark is locked')).toBeNull();
});

it('keeps a manual lock across a restart during the fresh sign-in window', async () => {
  const app = await openHome();
  await pressLock();
  await app.unmount();
  await openHome();
  expect(await screen.findByText('Daymark is locked')).toBeTruthy();
  expect(unlockWithBiometric).not.toHaveBeenCalled();
});

it('still offers the native biometric prompt on an automatic lock', async () => {
  mockSession.access_token = '';
  await openHome();
  await waitFor(() => expect(unlockWithBiometric).toHaveBeenCalledTimes(1));
});

it('keeps the browser locked on refresh, even immediately after signing in', async () => {
  const storage = () => {
    const store = new Map<string, string>();
    return {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    };
  };
  const events = { addEventListener: jest.fn(), removeEventListener: jest.fn() };
  const localStorage = storage();
  const globals = {
    window: { ...events, localStorage },
    document: {
      ...events,
      documentElement: { style: {}, setAttribute: jest.fn(), removeAttribute: jest.fn() },
      body: { style: {} },
    },
    localStorage,
    sessionStorage: storage(),
    BroadcastChannel: undefined,
  };
  const original = Object.getOwnPropertyDescriptors(globalThis);
  const platform = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    Object.assign(globalThis, globals);
    const app = await openHome();
    await pressLock();
    await app.unmount();
    const refreshed = await openHome();
    expect(await screen.findByText('Daymark is locked')).toBeTruthy();
    expect(screen.queryByLabelText('Lock Daymark')).toBeNull();
    await refreshed.unmount();
  } finally {
    platform.restore();
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

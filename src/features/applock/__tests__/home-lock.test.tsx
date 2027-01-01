import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import Home from '@/app/(app)/home';
import type { Account } from '@/providers/AuthProvider';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { verifyPin } from '../api';
import { AppLockGate } from '../AppLock';
import { deviceIdHere, unlockWithBiometric } from '../biometric';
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
  deviceIdHere: jest.fn(() => 'enrolled'),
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
  expect(screen.queryByLabelText('Lock Daymark')).toBeNull();
}

beforeEach(async () => {
  jest.clearAllMocks();
  jest.mocked(deviceIdHere).mockReturnValue('enrolled');
  await AsyncStorage.clear();
  const claims = { amr: [{ timestamp: Math.floor(Date.now() / 1000) }] };
  mockSession.access_token = `x.${toBase64Url(new TextEncoder().encode(JSON.stringify(claims)))}.y`;
});

it('leads with biometrics after a manual lock and waits for the user to start it', async () => {
  jest.mocked(unlockWithBiometric).mockResolvedValueOnce('ok');
  await openHome();
  await pressLock();
  expect(screen.queryByLabelText('0 of 4 digits entered')).toBeNull();
  expect(unlockWithBiometric).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('Unlock with Face ID'));
  expect(await screen.findByLabelText('Lock Daymark')).toBeTruthy();
  expect(verifyPin).not.toHaveBeenCalled();
});

it('offers the PIN directly when the device has no biometric enrollment', async () => {
  jest.mocked(deviceIdHere).mockReturnValue(null);
  await openHome();
  await pressLock();
  expect(screen.getByLabelText('0 of 4 digits entered')).toBeTruthy();
  expect(screen.queryByLabelText('Unlock with Face ID')).toBeNull();
  expect(screen.queryByLabelText('Use PIN instead')).toBeNull();
});

it('falls back on cancellation and supports a biometric retry from the keypad', async () => {
  await openHome();
  await pressLock();
  await fireEvent.press(screen.getByLabelText('Unlock with Face ID'));
  expect(await screen.findByLabelText('0 of 4 digits entered')).toBeTruthy();
  jest.mocked(unlockWithBiometric).mockResolvedValueOnce('ok');
  await fireEvent.press(screen.getByLabelText('Unlock with Face ID'));
  expect(await screen.findByLabelText('Lock Daymark')).toBeTruthy();
  expect(unlockWithBiometric).toHaveBeenCalledTimes(2);
});

it('falls back to the PIN if the biometric service is unavailable', async () => {
  jest.mocked(unlockWithBiometric).mockRejectedValueOnce(new Error('Failed to fetch'));
  await openHome();
  await pressLock();
  await fireEvent.press(screen.getByLabelText('Unlock with Face ID'));
  expect(await screen.findByLabelText('0 of 4 digits entered')).toBeTruthy();
  expect(screen.queryByLabelText('Lock Daymark')).toBeNull();
});

it('ignores a late biometric success after the user chooses PIN', async () => {
  let resolve!: (result: 'ok') => void;
  jest.mocked(unlockWithBiometric).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  await openHome();
  await pressLock();
  await fireEvent.press(screen.getByLabelText('Unlock with Face ID'));
  await fireEvent.press(screen.getByLabelText('Use PIN instead'));
  expect(jest.mocked(unlockWithBiometric).mock.calls[0][0]?.aborted).toBe(true);
  await act(async () => resolve('ok'));
  expect(screen.getByLabelText('0 of 4 digits entered')).toBeTruthy();
  expect(screen.queryByLabelText('Lock Daymark')).toBeNull();
});

it('stays locked after a wrong fallback PIN and leads with biometrics again on the next lock', async () => {
  jest.mocked(verifyPin).mockResolvedValueOnce({ ok: false, reason: 'wrong' }).mockResolvedValueOnce({ ok: true });
  await openHome();
  await pressLock();
  expect(unlockWithBiometric).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('Use PIN instead'));
  for (const digit of '1357') await fireEvent.press(screen.getByLabelText(digit));
  expect(await screen.findByText('Wrong PIN. Try again.')).toBeTruthy();
  expect(screen.queryByLabelText('Lock Daymark')).toBeNull();
  for (const digit of '2580') await fireEvent.press(screen.getByLabelText(digit));
  expect(await screen.findByLabelText('Lock Daymark')).toBeTruthy();
  expect(verifyPin).toHaveBeenLastCalledWith('2580');
  expect(screen.queryByText('Daymark is locked')).toBeNull();
  await pressLock();
  expect(screen.getByLabelText('Use PIN instead')).toBeTruthy();
  expect(screen.queryByLabelText('0 of 4 digits entered')).toBeNull();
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
  expect(await screen.findByLabelText('0 of 4 digits entered')).toBeTruthy();
});

it.each(['visible', 'hidden'])('keeps a %s browser tab locked on refresh and prompts once in the foreground', async (visibility) => {
  const storage = () => {
    const store = new Map<string, string>();
    return {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    };
  };
  const handlers = new Set<() => void>();
  const events = {
    addEventListener: (name: string, handler: () => void) => {
      if (name === 'visibilitychange') handlers.add(handler);
    },
    removeEventListener: (name: string, handler: () => void) => {
      if (name === 'visibilitychange') handlers.delete(handler);
    },
  };
  const localStorage = storage();
  const globals = {
    window: { ...events, localStorage },
    document: {
      ...events,
      visibilityState: 'visible',
      hasFocus: () => true,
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
    expect(unlockWithBiometric).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Use PIN instead')).toBeTruthy();
    await app.unmount();
    globals.document.visibilityState = visibility;
    const refreshed = await openHome();
    expect(await screen.findByText('Daymark is locked')).toBeTruthy();
    if (visibility === 'hidden') {
      expect(unlockWithBiometric).not.toHaveBeenCalled();
      globals.document.visibilityState = 'visible';
      await act(async () => handlers.forEach((fn) => fn()));
    }
    await waitFor(() => expect(unlockWithBiometric).toHaveBeenCalledTimes(1));
    expect(await screen.findByLabelText('0 of 4 digits entered')).toBeTruthy();
    await act(async () => handlers.forEach((fn) => fn()));
    expect(unlockWithBiometric).toHaveBeenCalledTimes(1);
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

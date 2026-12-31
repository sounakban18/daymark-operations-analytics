import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import Preferences from '@/app/(app)/profile/preferences';
import NotificationsRoute from '@/app/(app)/notifications';
import { fetchNotification, notificationHref } from '@/features/notifications/api';
import { PushCard } from '@/features/notifications/PushCard';
import type { PushState } from '@/features/notifications/push';
import { ThemeProvider } from '@/theme/ThemeProvider';

const mockSwitch = {
  state: 'off' as PushState,
  pending: false,
  canAsk: false,
  turnOn: jest.fn(async () => undefined),
  turnOff: jest.fn(async () => undefined),
  testPush: jest.fn(async () => undefined),
  dismiss: jest.fn(),
};
jest.mock('@/features/notifications/push', () => ({ usePushSwitch: () => mockSwitch }));

const mockRouter = { push: jest.fn(), setParams: jest.fn(), back: jest.fn(), canGoBack: () => false };
let mockParams: Record<string, string | undefined> = {};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: jest.fn(),
  Link: ({ children }: { children: unknown }) => children,
}));

const mockAccount = { userId: 'u1', profile: { notification_prefs: {} }, perms: {} };
jest.mock('@/providers/AuthProvider', () => ({
  useAccount: () => mockAccount,
  useAuth: () => ({ can: () => true, account: mockAccount }),
}));
const mockUpdate = { mutateAsync: jest.fn(async () => undefined), isPending: false };
jest.mock('@/features/profile/api', () => ({ ...jest.requireActual('@/features/profile/api'), useUpdateProfile: () => mockUpdate }));
jest.mock('@/features/availability/availability', () => ({ DoNotDisturbNotice: () => null }));
jest.mock('@/components/Guard', () => ({ RequirePermission: ({ children }: { children: unknown }) => children }));

const mockMarkRead = jest.fn();
const mockFetch = jest.fn();
jest.mock('@/features/notifications/api', () => {
  const actual = jest.requireActual('@/features/notifications/api');
  return {
    ...actual,
    fetchNotification: (id: string) => mockFetch(id) ?? actual.fetchNotification(id),
    useNotifications: () => ({ data: { pages: [[]] }, isLoading: false, error: null, isRefetching: false, refetch: jest.fn() }),
    useNotificationMutations: () => ({ setRead: { mutate: mockMarkRead }, markAll: { mutateAsync: jest.fn(), isPending: false } }),
  };
});

const SWITCH = 'Push notifications on this device';
const wrap = (el: ReactElement) => render(<ThemeProvider>{el}</ThemeProvider>);

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockSwitch, { state: 'off', pending: false, canAsk: false });
  mockParams = { section: 'notifications' };
  mockAccount.profile.notification_prefs = {};
  mockFetch.mockReturnValue(undefined);
});

describe('Preferences', () => {
  it('offers an actual test push on a registered device', async () => {
    mockSwitch.state = 'on';
    await wrap(<Preferences />);
    await fireEvent.press(await screen.findByLabelText('Send test notification'));
    expect(mockSwitch.testPush).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Test sent/)).toBeTruthy();
  });

  it('shows a retry hint when Chrome gave permission but registration failed', async () => {
    mockSwitch.state = 'failed';
    await wrap(<Preferences />);
    expect(await screen.findByText(/could not be registered/)).toBeTruthy();
    expect(screen.getByLabelText(SWITCH).props.value).toBe(false);
    expect(screen.queryByLabelText('Send test notification')).toBeNull();
  });

  it('no longer says push is unavailable, or mentions email', async () => {
    await wrap(<Preferences />);
    expect(await screen.findByText(/Choose what Daymark tells you about/)).toBeTruthy();
    expect(screen.queryByText(/aren't available/)).toBeNull();
    expect(screen.queryByText(/email/i)).toBeNull();
  });

  it('keeps the list of what you are told about', async () => {
    await wrap(<Preferences />);
    expect(await screen.findByLabelText('Mentions')).toBeTruthy();
    expect(screen.getByLabelText('Overdue')).toBeTruthy();
  });

  it('asks the browser only when the switch is turned on', async () => {
    await wrap(<Preferences />);
    expect(mockSwitch.turnOn).not.toHaveBeenCalled();
    await fireEvent(await screen.findByLabelText(SWITCH), 'valueChange', true);
    expect(mockSwitch.turnOn).toHaveBeenCalled();
  });

  it('turns off from the same switch', async () => {
    mockSwitch.state = 'on';
    await wrap(<Preferences />);
    await fireEvent(await screen.findByLabelText(SWITCH), 'valueChange', false);
    expect(mockSwitch.turnOff).toHaveBeenCalled();
  });

  it('says alerts never show the message or task', async () => {
    await wrap(<Preferences />);
    expect(await screen.findByText(/never the message or task itself/)).toBeTruthy();
  });

  it('offers every chat message only while push is on, and it starts on', async () => {
    await wrap(<Preferences />);
    expect(screen.queryByLabelText('Every new chat message')).toBeNull();
    mockSwitch.state = 'on';
    await wrap(<Preferences />);
    expect((await screen.findByLabelText('Every new chat message')).props.value).toBe(true);
  });

  it('saves every chat message alongside the other choices', async () => {
    mockSwitch.state = 'on';
    mockAccount.profile.notification_prefs = { mention: false };
    await wrap(<Preferences />);
    await fireEvent(await screen.findByLabelText('Every new chat message'), 'valueChange', false);
    expect(mockUpdate.mutateAsync).toHaveBeenCalledWith({ notification_prefs: { mention: false, message: false } });
  });

  it('says how to fix it when the browser blocks notifications', async () => {
    mockSwitch.state = 'blocked';
    await wrap(<Preferences />);
    expect(await screen.findByText(/blocked for Daymark in this browser's settings/)).toBeTruthy();
    expect((await screen.findByLabelText(SWITCH)).props.disabled).toBe(true);
  });

  it('points iPhone people to the Home Screen', async () => {
    mockSwitch.state = 'install';
    await wrap(<Preferences />);
    expect(await screen.findByText(/add Daymark to your Home Screen/)).toBeTruthy();
    expect(screen.queryByLabelText(SWITCH)).toBeNull();
  });

  it('shows why turning on failed', async () => {
    mockSwitch.turnOn.mockRejectedValueOnce(Object.assign(new Error("This browser's push service isn't supported"), { code: '22023' }));
    await wrap(<Preferences />);
    await fireEvent(await screen.findByLabelText(SWITCH), 'valueChange', true);
    expect(await screen.findByText(/push service isn't supported/)).toBeTruthy();
  });

  it('promises nothing about push where it cannot work', async () => {
    mockSwitch.state = 'unsupported';
    await wrap(<Preferences />);
    await screen.findByText(/Choose what Daymark tells you about/);
    expect(screen.queryByLabelText(SWITCH)).toBeNull();
    expect(screen.queryByText(/push/i)).toBeNull();
  });
});

describe('the one-time card on Home', () => {
  it('shows nothing once answered, or where push cannot work', async () => {
    await wrap(<PushCard />);
    expect(screen.queryByText('Get notified on this device')).toBeNull();
  });

  it('turns on from the card, which is what asks the browser', async () => {
    mockSwitch.canAsk = true;
    await wrap(<PushCard />);
    await fireEvent.press(await screen.findByLabelText('Turn on'));
    expect(mockSwitch.turnOn).toHaveBeenCalled();
  });

  it('can be dismissed', async () => {
    mockSwitch.canAsk = true;
    await wrap(<PushCard />);
    await fireEvent.press(await screen.findByLabelText('Not now'));
    expect(mockSwitch.dismiss).toHaveBeenCalled();
  });
});

describe('where a notification leads', () => {
  const none = { task_id: null, group_id: null, message_id: null };
  it('a task', () => {
    expect(notificationHref({ ...none, task_id: 't1', group_id: 'g1' })).toEqual({ pathname: '/tasks/[taskId]', params: { taskId: 't1' } });
  });
  it('a message in a chat', () => {
    expect(notificationHref({ ...none, group_id: 'g1', message_id: 'm1' })).toEqual({
      pathname: '/chats/[groupId]',
      params: { groupId: 'g1', message: 'm1' },
    });
  });
  it('nowhere, when it points at nothing', () => {
    expect(notificationHref(none)).toBeNull();
  });
});

describe('tapping an alert for a notification', () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const row = { id, read_at: null, task_id: 't1', group_id: null, message_id: null };

  it('never queries with something that is not an id', async () => {
    await expect(fetchNotification("x' or 1=1")).resolves.toBeNull();
  });

  it('opens it and marks it read, once', async () => {
    mockParams = { open: id };
    mockFetch.mockResolvedValue(row);
    await wrap(<NotificationsRoute />);
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/tasks/[taskId]', params: { taskId: 't1' } }));
    expect(mockMarkRead).toHaveBeenCalledWith({ id, read: true });
    expect(mockRouter.setParams).toHaveBeenCalledWith({ open: undefined });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('stays on the list if it is gone or out of reach', async () => {
    mockParams = { open: id };
    mockFetch.mockResolvedValue(null);
    await wrap(<NotificationsRoute />);
    await act(async () => undefined);
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockMarkRead).not.toHaveBeenCalled();
  });

  it('does nothing without one', async () => {
    mockParams = {};
    await wrap(<NotificationsRoute />);
    await act(async () => undefined);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

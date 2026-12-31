import { act, renderHook, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { forgetThisDevice, usePush, usePushSwitch } from '../push.web';

const mockRpc = jest.fn(async (..._args: unknown[]) => ({ data: null, error: null as { message: string } | null }));
const mockInvoke = jest.fn();
let mockEndpoint: { url: string } | null = null;
jest.mock('@/lib/supabase', () => ({
  get clientEndpoint() {
    return mockEndpoint;
  },
  db: () => ({ rpc: (...a: unknown[]) => mockRpc(...a), functions: { invoke: mockInvoke } }),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const VAPID = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const vapidBytes = () => new Uint8Array(Buffer.from(VAPID, 'base64url')).buffer;

function subscription(options: { key?: ArrayBuffer } = {}) {
  return {
    endpoint: 'https://fcm.googleapis.com/fcm/send/this',
    options: { applicationServerKey: options.key ?? vapidBytes() },
    toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/this', keys: { p256dh: 'pub', auth: 'sec' } }),
    unsubscribe: jest.fn(async () => true),
  };
}

type Browser = {
  permission: NotificationPermission;
  answer?: NotificationPermission;
  existing?: ReturnType<typeof subscription> | null;
  ua?: string;
  push?: boolean;
};

let listeners: ((e: { data: unknown }) => void)[];

function browser({ permission, answer, existing = null, ua = 'Chrome on Android', push = true }: Browser) {
  const store = new Map<string, string>();
  const shown = { close: jest.fn() };
  const reg = {
    pushManager: {
      getSubscription: jest.fn(async () => existing),
      subscribe: jest.fn(async () => subscription()),
    },
    getNotifications: jest.fn(async () => [shown]),
  };
  const Notification: { permission: NotificationPermission; requestPermission: jest.Mock } = {
    permission,
    requestPermission: jest.fn(async () => (Notification.permission = answer ?? permission)),
  };
  const w = {
    Notification,
    ...(push ? { PushManager: class {} } : {}),
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };
  Object.assign(globalThis, { window: w, Notification, localStorage: w.localStorage });
  listeners = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      userAgent: ua,
      maxTouchPoints: 0,
      serviceWorker: {
        register: jest.fn(async () => reg),
        ready: Promise.resolve(reg),
        getRegistration: jest.fn(async () => reg),
        addEventListener: (_: string, fn: (e: { data: unknown }) => void) => listeners.push(fn),
        removeEventListener: jest.fn(),
      },
    },
  });
  return { reg, Notification, shown };
}

const registerCalls = () => mockRpc.mock.calls.filter((c) => c[0] === 'register_push_subscription');

beforeEach(() => {
  mockRpc.mockClear();
  mockInvoke.mockReset();
  mockEndpoint = null;
  (router.push as jest.Mock).mockClear();
  process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY = VAPID;
});

describe('usePush: opening the app', () => {
  it('discovers the public key from the project when Vercel has no key and confirms registration', async () => {
    delete process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY;
    mockEndpoint = { url: 'https://project.example' };
    const fetchKey = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ publicKey: VAPID })));
    try {
      const b = browser({ permission: 'granted' });
      const { result } = await renderHook(() => {
        usePush('u1');
        return usePushSwitch();
      });
      await waitFor(() => expect(result.current.state).toBe('on'));
      expect(fetchKey).toHaveBeenCalledWith('https://project.example/functions/v1/send-push', expect.anything());
      expect(registerCalls()).toHaveLength(1);
      expect(b.Notification.requestPermission).not.toHaveBeenCalled();
    } finally {
      fetchKey.mockRestore();
    }
  });

  it('shows a service outage instead of silently hiding push or claiming it is on', async () => {
    delete process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY;
    mockEndpoint = { url: 'https://project.example' };
    const fetchKey = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 503 }));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      browser({ permission: 'granted' });
      const { result } = await renderHook(() => {
        usePush('u1');
        return usePushSwitch();
      });
      await waitFor(() => expect(result.current.state).toBe('unavailable'));
      expect(registerCalls()).toHaveLength(0);
    } finally {
      fetchKey.mockRestore();
      warn.mockRestore();
    }
  });

  it('does not mistake permission for a registered device and allows a retry', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const b = browser({ permission: 'granted', existing: subscription() });
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'failed' } });
    const { result } = await renderHook(() => {
      usePush('u1');
      return usePushSwitch();
    });
    await waitFor(() => expect(result.current.state).toBe('failed'));
    await act(() => result.current.turnOn());
    expect(result.current.state).toBe('on');
    expect(b.Notification.requestPermission).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('tests only the current device and requires confirmation from the sender', async () => {
    const current = subscription();
    browser({ permission: 'granted', existing: current });
    const { result } = await renderHook(() => {
      usePush('u1');
      return usePushSwitch();
    });
    await waitFor(() => expect(result.current.state).toBe('on'));
    mockInvoke.mockResolvedValueOnce({ data: { accepted: true } });
    await act(() => result.current.testPush());
    expect(mockInvoke).toHaveBeenCalledWith('send-push/test', { body: { endpoint: current.endpoint } });
    mockInvoke.mockResolvedValueOnce({ error: { context: { status: 429 } } });
    await act(async () => {
      await expect(result.current.testPush()).rejects.toThrow(/30 seconds/);
    });
  });

  it('never asks for permission by itself', async () => {
    const b = browser({ permission: 'default' });
    await renderHook(() => usePush('u1'));
    await act(async () => undefined);
    expect(b.Notification.requestPermission).not.toHaveBeenCalled();
    expect(b.reg.pushManager.subscribe).not.toHaveBeenCalled();
    expect(registerCalls()).toEqual([]);
  });

  it('keeps the server up to date when already allowed', async () => {
    browser({ permission: 'granted' });
    await renderHook(() => usePush('u1'));
    await waitFor(() =>
      expect(registerCalls()).toEqual([
        ['register_push_subscription', { p_endpoint: 'https://fcm.googleapis.com/fcm/send/this', p_p256dh: 'pub', p_auth: 'sec' }],
      ]),
    );
  });

  it('subscribes again if the app key changed', async () => {
    const old = subscription({ key: new Uint8Array([1, 2, 3]).buffer });
    const b = browser({ permission: 'granted', existing: old });
    await renderHook(() => usePush('u1'));
    await waitFor(() => expect(registerCalls()).toHaveLength(1));
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(b.reg.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: expect.anything() });
  });

  it('reuses the existing subscription when nothing changed', async () => {
    const b = browser({ permission: 'granted', existing: subscription() });
    await renderHook(() => usePush('u1'));
    await waitFor(() => expect(registerCalls()).toHaveLength(1));
    expect(b.reg.pushManager.subscribe).not.toHaveBeenCalled();
  });

  it('survives a failure without breaking the app', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const b = browser({ permission: 'granted' });
    b.reg.pushManager.subscribe.mockRejectedValueOnce(new Error('push service not available'));
    await renderHook(() => usePush('u1'));
    await waitFor(() => expect(warn).toHaveBeenCalled());
    warn.mockRestore();
  });

  it('does nothing when this site has no push key', async () => {
    delete process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY;
    const b = browser({ permission: 'granted' });
    await renderHook(() => usePush('u1'));
    await act(async () => undefined);
    expect(b.reg.pushManager.subscribe).not.toHaveBeenCalled();
  });
});

describe('usePush: a tapped alert', () => {
  const tap = (data: unknown) => act(async () => listeners.forEach((l) => l({ data })));

  it('opens the page it points to', async () => {
    browser({ permission: 'default' });
    await renderHook(() => usePush('u1'));
    await tap({ type: 'daymark-open', url: '/chats/1?message=2' });
    expect(router.push).toHaveBeenCalledWith('/chats/1?message=2');
  });

  it.each(['https://evil.example/x', '//evil.example/x', '/\\evil.example/x', 5])(
    'ignores anything that would leave the app: %s',
    async (url) => {
      browser({ permission: 'default' });
      await renderHook(() => usePush('u1'));
      await tap({ type: 'daymark-open', url });
      expect(router.push).not.toHaveBeenCalled();
    },
  );
});

describe('usePushSwitch', () => {
  it('reads as off before anyone has answered, and may ask once', async () => {
    browser({ permission: 'default' });
    const { result } = await renderHook(() => usePushSwitch());
    expect(result.current.state).toBe('off');
    expect(result.current.canAsk).toBe(true);
  });

  it('only asks when turned on', async () => {
    const b = browser({ permission: 'default', answer: 'granted' });
    const { result } = await renderHook(() => usePushSwitch());
    expect(b.Notification.requestPermission).not.toHaveBeenCalled();
    await act(() => result.current.turnOn());
    expect(b.Notification.requestPermission).toHaveBeenCalled();
    expect(registerCalls()).toHaveLength(1);
    expect(result.current.state).toBe('on');
  });

  it('reports blocked when the browser refuses', async () => {
    browser({ permission: 'default', answer: 'denied' });
    const { result } = await renderHook(() => usePushSwitch());
    await act(() => result.current.turnOn());
    expect(result.current.state).toBe('blocked');
    expect(registerCalls()).toEqual([]);
  });

  it('stays off if the question is dismissed, and can ask again later', async () => {
    browser({ permission: 'default', answer: 'default' });
    const { result } = await renderHook(() => usePushSwitch());
    await act(() => result.current.turnOn());
    expect(result.current.state).toBe('off');
  });

  it('tells the person when turning on fails', async () => {
    const b = browser({ permission: 'granted' });
    b.reg.pushManager.subscribe.mockRejectedValueOnce(new Error('AbortError'));
    const { result } = await renderHook(() => usePushSwitch());
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    let failure: Error | undefined;
    await act(async () => {
      await result.current.turnOn().catch((e: Error) => (failure = e));
    });
    warn.mockRestore();
    expect(failure?.message).toMatch(/turn on/i);
    expect(result.current.state).toBe('failed');
  });

  it('turning off survives reopening the app', async () => {
    const b = browser({ permission: 'granted', existing: subscription() });
    const { result } = await renderHook(() => usePushSwitch());
    await act(() => result.current.turnOff());
    expect(result.current.state).toBe('off');
    expect(mockRpc).toHaveBeenCalledWith('unregister_push_subscription', { p_endpoint: 'https://fcm.googleapis.com/fcm/send/this' });
    expect(b.shown.close).toHaveBeenCalled();
    mockRpc.mockClear();
    await renderHook(() => usePush('u1'));
    await act(async () => undefined);
    expect(registerCalls()).toEqual([]);
    expect((await renderHook(() => usePushSwitch())).result.current.state).toBe('off');
    expect((await renderHook(() => usePushSwitch())).result.current.canAsk).toBe(false);
  });

  it('remembers Not now', async () => {
    browser({ permission: 'default' });
    const { result } = await renderHook(() => usePushSwitch());
    await act(async () => result.current.dismiss());
    expect(result.current.canAsk).toBe(false);
    expect((await renderHook(() => usePushSwitch())).result.current.canAsk).toBe(false);
  });

  it('is unsupported in a browser without push', async () => {
    browser({ permission: 'default', push: false });
    const { result } = await renderHook(() => usePushSwitch());
    expect(result.current.state).toBe('unsupported');
    expect(result.current.canAsk).toBe(false);
  });

  it('points iPhone people to the Home Screen', async () => {
    browser({ permission: 'default', push: false, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' });
    expect((await renderHook(() => usePushSwitch())).result.current.state).toBe('install');
  });

  it('is blocked once the browser has been told no', async () => {
    browser({ permission: 'denied' });
    expect((await renderHook(() => usePushSwitch())).result.current.state).toBe('blocked');
  });

  it('is unsupported when this site has no push key', async () => {
    delete process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY;
    browser({ permission: 'granted' });
    expect((await renderHook(() => usePushSwitch())).result.current.state).toBe('unsupported');
  });
});

describe('forgetThisDevice', () => {
  it('removes this browser and clears what is on screen', async () => {
    const existing = subscription();
    const b = browser({ permission: 'granted', existing });
    await forgetThisDevice();
    expect(mockRpc).toHaveBeenCalledWith('unregister_push_subscription', { p_endpoint: 'https://fcm.googleapis.com/fcm/send/this' });
    expect(existing.unsubscribe).toHaveBeenCalled();
    expect(b.shown.close).toHaveBeenCalled();
  });

  it('never gets in the way of signing out', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const b = browser({ permission: 'granted', existing: subscription() });
    mockRpc.mockRejectedValueOnce(new Error('offline'));
    b.reg.getNotifications.mockRejectedValueOnce(new Error('nope'));
    await expect(forgetThisDevice()).resolves.toBeUndefined();
    warn.mockRestore();
  });

  it('gives up rather than leaving someone waiting to sign out', async () => {
    jest.useFakeTimers();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    browser({ permission: 'granted', existing: subscription() });
    mockRpc.mockImplementationOnce(() => new Promise(() => undefined));
    const done = forgetThisDevice();
    await jest.advanceTimersByTimeAsync(3100);
    await expect(done).resolves.toBeUndefined();
    jest.useRealTimers();
    warn.mockRestore();
  });

  it('keeps working in a browser without push', async () => {
    browser({ permission: 'default', push: false });
    await expect(forgetThisDevice()).resolves.toBeUndefined();
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

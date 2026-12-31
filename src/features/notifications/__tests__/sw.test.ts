import { readFileSync } from 'fs';
import { join } from 'path';

// Runs the real public/sw.js with stand-ins for the browser parts it touches.
type Win = { focused: boolean; focus: jest.Mock; postMessage: jest.Mock };

function worker(windows: Win[] = []) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = {
    addEventListener: (name: string, fn: (e: unknown) => void) => {
      handlers[name] = fn;
    },
    skipWaiting: jest.fn(),
    clients: { matchAll: jest.fn(async () => windows), openWindow: jest.fn(), claim: jest.fn() },
    registration: { showNotification: jest.fn(async () => undefined) },
  };
  new Function('self', readFileSync(join(__dirname, '../../../../public/sw.js'), 'utf8'))(self);

  const fire = async (name: string, event: object) => {
    let done: Promise<unknown> = Promise.resolve();
    handlers[name]({ ...event, waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  return {
    self,
    push: (payload: unknown) => fire('push', { data: { json: () => (payload === 'bad' ? JSON.parse('{nope') : payload) } }),
    tap: (data: unknown) => fire('notificationclick', { notification: { data, close: jest.fn() } }),
  };
}

const win = (focused: boolean): Win => ({ focused, focus: jest.fn(async () => undefined), postMessage: jest.fn() });

describe('service worker: a push arrives', () => {
  const payload = { title: 'Daymark', body: 'New message in a chat', url: '/chats/1', tag: 'chat:1' };

  it('shows the text it was sent, and keeps the link for the tap', async () => {
    const w = worker([win(false)]);
    await w.push(payload);
    const [title, options] = w.self.registration.showNotification.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(title).toBe('Daymark');
    expect(options.body).toBe('New message in a chat');
    expect(options.tag).toBe('chat:1');
    expect(options.data).toEqual({ url: '/chats/1' });
  });

  it('buzzes again when a new message replaces an older one from that chat', async () => {
    const w = worker();
    await w.push(payload);
    const [, options] = w.self.registration.showNotification.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(options.renotify).toBe(true);
  });

  it('shows a system alert even with a focused or PIN-locked Daymark window', async () => {
    const w = worker([win(true)]);
    await w.push(payload);
    expect(w.self.registration.showNotification).toHaveBeenCalledTimes(1);
    expect(w.self.clients.matchAll).not.toHaveBeenCalled();
  });

  it('still shows a plain alert if the message cannot be read', async () => {
    const w = worker();
    await w.push('bad');
    const [title, options] = w.self.registration.showNotification.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(title).toBe('Daymark');
    expect(options.body).toBe('You have a new notification');
  });
});

describe('service worker: an alert is tapped', () => {
  it('brings an open Daymark forward and tells it where to go, so drafts survive', async () => {
    const open = win(false);
    const w = worker([open]);
    await w.tap({ url: '/tasks/1' });
    expect(open.focus).toHaveBeenCalled();
    expect(open.postMessage).toHaveBeenCalledWith({ type: 'daymark-open', url: '/tasks/1' });
    expect(w.self.clients.openWindow).not.toHaveBeenCalled();
  });

  it('opens Daymark when it is closed', async () => {
    const w = worker([]);
    await w.tap({ url: '/tasks/1' });
    expect(w.self.clients.openWindow).toHaveBeenCalledWith('/tasks/1');
  });

  it.each(['https://evil.example/x', '//evil.example/x', '/\\evil.example/x', 'javascript:alert(1)', undefined])(
    'never leaves the app: %s',
    async (url) => {
      const w = worker([]);
      await w.tap({ url });
      expect(w.self.clients.openWindow).toHaveBeenCalledWith('/notifications');
    },
  );
});

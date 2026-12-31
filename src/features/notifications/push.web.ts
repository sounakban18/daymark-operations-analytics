// Web push: this browser's subscription, and the switch that controls it. The browser
// asks the person only when they choose to turn it on. What gets sent, and to whom, is
// decided by the database (see supabase/migrations/*_push_notifications.sql).
import { router, type Href } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { errorMessage, unwrap, UserFacingError } from '@/lib/errors';
import { clientEndpoint, db } from '@/lib/supabase';

export type PushState = 'unsupported' | 'install' | 'off' | 'on' | 'blocked' | 'checking' | 'unavailable' | 'failed';

const OFF = 'daymark.push.off'; // turned off here, even though the browser would allow it
const ASKED = 'daymark.push.asked'; // the one-time card on Home has been answered

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    // Private windows can refuse storage. The switch still works until the tab closes.
  }
}

// The shell, Home and Preferences share one registration. Never persist an
// "on" flag: permission alone doesn't mean that this account is registered.
let discoveredKey: string | undefined;
const vapidKey = () => process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY?.trim() || discoveredKey;
let status: 'checking' | 'on' | 'off' | 'failed' | 'unavailable' = 'off';
let generation = 0;
const listeners = new Set<() => void>();
function watch(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function publish(next: typeof status) {
  status = next;
  listeners.forEach((notify) => notify());
}

async function discoverKey(): Promise<string> {
  const configured = vapidKey();
  if (configured) return configured;
  const res = await fetch(`${clientEndpoint?.url}/functions/v1/send-push`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error('Push sender unavailable');
  const key = (await res.json())?.publicKey;
  if (typeof key !== 'string' || !/^B[\w-]{86}$/.test(key)) throw new Error('Missing push public key');
  return key;
}

const canPush = () => typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator;

/** iPhones and iPads only offer push to a site added to the Home Screen. */
const isAppleMobile = () =>
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

function readState(): PushState {
  if (!canPush()) return isAppleMobile() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (status === 'checking' || status === 'unavailable') return status;
  if (!vapidKey()) return clientEndpoint ? 'checking' : 'unsupported';
  if (Notification.permission !== 'granted' || readFlag(OFF)) return 'off';
  return status;
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

async function subscribeHere(version: number): Promise<void> {
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  const key = keyBytes(vapidKey() as string);
  let subscription = await registration.pushManager.getSubscription();
  if (version !== generation) return;
  // Made with an older app key: the sender can no longer reach it.
  const current = subscription?.options.applicationServerKey;
  if (subscription && current && new Uint8Array(current).join() !== key.join()) {
    await subscription.unsubscribe();
    subscription = null;
  }
  if (version !== generation) return;
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  if (version !== generation) return;
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('Incomplete push subscription');
  unwrap(
    await db().rpc('register_push_subscription', {
      p_endpoint: endpoint,
      p_p256dh: keys.p256dh,
      p_auth: keys.auth,
    }),
  );
}

/** While signed in: keeps this browser reachable and follows tapped alerts. */
export function usePush(userId: string): void {
  useEffect(() => {
    if (!canPush() || (!vapidKey() && !clientEndpoint)) return;
    const refresh = async () => {
      const version = ++generation;
      publish('checking');
      try {
        const key = await discoverKey();
        if (generation !== version) return;
        discoveredKey = key;
        if (Notification.permission !== 'granted' || readFlag(OFF)) return publish('off');
        await subscribeHere(version);
        if (generation === version) publish('on');
      } catch {
        if (generation !== version) return;
        publish(vapidKey() ? 'failed' : 'unavailable');
        console.warn('[daymark] push registration failed');
      }
    };
    void refresh();
    const retry = () => {
      if (status === 'checking' || (typeof document !== 'undefined' && document.hidden)) return;
      const allowed = Notification.permission === 'granted' && !readFlag(OFF);
      if (status === 'unavailable' || status === 'failed' || allowed !== (status === 'on')) void refresh();
      else publish(status);
    };
    const onMessage = (event: MessageEvent) => {
      const { type, url } = (event.data ?? {}) as { type?: string; url?: unknown };
      if (type === 'daymark-open' && typeof url === 'string' && /^\/(?![/\\])/.test(url)) router.push(url as Href);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    window.addEventListener?.('online', retry);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', retry);
    return () => {
      ++generation;
      discoveredKey = undefined;
      publish('off');
      navigator.serviceWorker.removeEventListener('message', onMessage);
      window.removeEventListener?.('online', retry);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', retry);
    };
  }, [userId]);
}

/** The Preferences switch and the one-time card on Home. */
export function usePushSwitch() {
  const state = useSyncExternalStore(watch, readState, (): PushState => 'unsupported');
  const [pending, setPending] = useState(false);
  const [answered, setAnswered] = useState(() => readFlag(ASKED) || readFlag(OFF));

  const dismiss = () => {
    writeFlag(ASKED, true);
    setAnswered(true);
  };

  const turnOn = async () => {
    const version = ++generation;
    setPending(true);
    try {
      const answer = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (generation !== version) return;
      dismiss();
      if (answer === 'granted') {
        publish('checking');
        await subscribeHere(version);
        if (generation !== version) return;
        writeFlag(OFF, false);
        publish('on');
      } else publish('off');
    } catch (e) {
      if (generation !== version) return;
      publish('failed');
      throw new UserFacingError(errorMessage(e, "Couldn't turn on push notifications here. Try again, or check this browser's settings."), {
        cause: e,
      });
    } finally {
      setPending(false);
    }
  };

  const turnOff = async () => {
    setPending(true);
    writeFlag(OFF, true);
    await forgetThisDevice();
    setPending(false);
  };

  const testPush = async () => {
    setPending(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) {
        publish('failed');
        throw new UserFacingError('This browser lost its subscription. Turn push on again.');
      }
      const { data, error } = await db().functions.invoke('send-push/test', { body: { endpoint: subscription.endpoint } });
      if (error || !data?.accepted) {
        if (error?.context?.status === 429) throw new UserFacingError('Wait 30 seconds before testing again.');
        throw new UserFacingError('The push service did not confirm the test. Turn push off and on, then try again.');
      }
    } finally {
      setPending(false);
    }
  };

  const canAsk = state === 'off' && !answered && canPush() && Notification.permission === 'default';
  return { state, pending: pending || state === 'checking', canAsk, turnOn, turnOff, testPush, dismiss };
}

/**
 * Before signing out or switching off: nothing more goes to this browser. Best effort
 * and quick, because it must never stop someone signing out. If it can't reach the
 * server, the next send finds the subscription gone and removes it.
 */
export async function forgetThisDevice(): Promise<void> {
  if (!canPush()) return;
  ++generation;
  publish('off');
  const work = async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return;
    const subscription = await registration.pushManager.getSubscription();
    await Promise.allSettled([
      (async () => {
        if (subscription) unwrap(await db().rpc('unregister_push_subscription', { p_endpoint: subscription.endpoint }));
      })(),
      subscription?.unsubscribe(),
      registration.getNotifications().then((shown) => shown.forEach((n) => n.close())),
    ]);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([work(), new Promise((resolve) => (timer = setTimeout(resolve, 3000)))]);
  } catch (e) {
    console.warn('[daymark] push clean-up failed', (e as Error)?.message);
  } finally {
    clearTimeout(timer);
  }
}

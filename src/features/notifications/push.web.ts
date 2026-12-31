// Web push: this browser's subscription, and the switch that controls it. The browser
// asks the person only when they choose to turn it on. What gets sent, and to whom, is
// decided by the database (see supabase/migrations/*_push_notifications.sql).
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';

import { errorMessage, unwrap, UserFacingError } from '@/lib/errors';
import { db } from '@/lib/supabase';

export type PushState = 'unsupported' | 'install' | 'off' | 'on' | 'blocked';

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

// Inlined at build time, so it must stay written out in full.
const vapidKey = () => process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY;

const canPush = () => typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator;

/** iPhones and iPads only offer push to a site added to the Home Screen. */
const isAppleMobile = () =>
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

function readState(): PushState {
  if (!vapidKey()) return 'unsupported';
  if (!canPush()) return isAppleMobile() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && !readFlag(OFF) ? 'on' : 'off';
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

async function subscribeHere(): Promise<void> {
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  const key = keyBytes(vapidKey() as string);
  let subscription = await registration.pushManager.getSubscription();
  // Made with an older app key: the sender can no longer reach it.
  const current = subscription?.options.applicationServerKey;
  if (subscription && current && new Uint8Array(current).join() !== key.join()) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = subscription.toJSON();
  unwrap(
    await db().rpc('register_push_subscription', {
      p_endpoint: endpoint as string,
      p_p256dh: keys?.p256dh as string,
      p_auth: keys?.auth as string,
    }),
  );
}

/** While signed in: keeps this browser reachable and follows tapped alerts. */
export function usePush(userId: string): void {
  useEffect(() => {
    if (!vapidKey() || !canPush()) return;
    if (Notification.permission === 'granted' && !readFlag(OFF)) {
      subscribeHere().catch((e: unknown) => console.warn('[daymark] push registration failed', (e as Error)?.message));
    }
    const onMessage = (event: MessageEvent) => {
      const { type, url } = (event.data ?? {}) as { type?: string; url?: unknown };
      if (type === 'daymark-open' && typeof url === 'string' && /^\/(?![/\\])/.test(url)) router.push(url as Href);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [userId]);
}

/** The Preferences switch and the one-time card on Home. */
export function usePushSwitch() {
  const [state, setState] = useState<PushState>(readState);
  const [pending, setPending] = useState(false);
  const [answered, setAnswered] = useState(() => readFlag(ASKED) || readFlag(OFF));

  const dismiss = () => {
    writeFlag(ASKED, true);
    setAnswered(true);
  };

  const turnOn = async () => {
    setPending(true);
    try {
      const answer = await Notification.requestPermission();
      dismiss();
      if (answer === 'granted') {
        writeFlag(OFF, false);
        await subscribeHere();
      }
      setState(readState());
    } catch (e) {
      writeFlag(OFF, true);
      setState(readState());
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
    setState(readState());
    setPending(false);
  };

  const canAsk = state === 'off' && !answered && canPush() && Notification.permission === 'default';
  return { state, pending, canAsk, turnOn, turnOff, dismiss };
}

/**
 * Before signing out or switching off: nothing more goes to this browser. Best effort
 * and quick, because it must never stop someone signing out. If it can't reach the
 * server, the next send finds the subscription gone and removes it.
 */
export async function forgetThisDevice(): Promise<void> {
  if (!canPush()) return;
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

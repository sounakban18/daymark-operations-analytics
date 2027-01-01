import AsyncStorage from '@react-native-async-storage/async-storage';
import { FingerprintPattern, LockKeyhole, ShieldCheck } from 'lucide-react-native';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AppState, Keyboard, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LogoMark } from '@/components/Logo';
import { Avatar, Banner, Button, Canvas, ConfirmDialog, Entrance, ErrorState, LoadingState, Screen, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useAuth, type Account } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { requestPinReset, setPin, useInvalidateLock, useLockStatus, verifyPin } from './api';
import { biometricAvailable, biometricLabel, deviceIdHere, enableHere, unlockWithBiometric } from './biometric';
import { PinPad } from './PinPad';
import { FRESH_SIGN_IN_MS, IDLE_MS, isIdle, pinMessage, pinProblem, RESUME_GRACE_MS, signInTime } from './rules';

// Level A app lock: a lock screen whose unlock is checked by the server (PIN,
// web biometrics). It hides an unattended screen; it does not change what the
// signed-in session may do through the API (see docs/SECURITY_MODEL.md).

const LockContext = createContext<{ lockNow: () => void }>({ lockNow: () => undefined });
export const useAppLock = () => useContext(LockContext);

function safe<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null; // storage blocked (private mode, policies)
  }
}

type LockMode = 'manual' | 'automatic' | 'unlocked';

/** Lock state with idle tracking. Web tabs share it (BroadcastChannel + localStorage); phones lock on resume. */
function useLockState(userId: string, accessToken: string | undefined) {
  const [mode, setMode] = useState<LockMode | null>(null);
  const [everUnlocked, setEverUnlocked] = useState(false);
  const [covered, setCovered] = useState(false);
  const api = useRef({ lock: () => {}, unlock: () => {}, active: () => {} });
  const [signedInAt] = useState(() => signInTime(accessToken));

  useEffect(() => {
    let lockedNow = true;
    let lastActive = Date.now();
    let lastWrite = 0;
    const web = Platform.OS === 'web';
    const fresh = Date.now() - signedInAt < FRESH_SIGN_IN_MS;
    const manualKey = `daymark.applock.manual.${userId}`;
    const activeKey = `daymark.applock.active.${userId}`;
    const tabKey = 'daymark.applock.tab';
    const sharedKey = `daymark.applock.state.${userId}`;
    let changedAt = 0; // when this tab last locked or unlocked
    let deciding: ReturnType<typeof setTimeout> | undefined; // startup: waiting to hear from an unlocked tab
    const ch = web && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`daymark-applock-${userId}`) : null;
    const readActive = () => (web ? Math.max(lastActive, Number(safe(() => localStorage.getItem(activeKey))) || 0) : lastActive);
    const readShared = () => safe(() => JSON.parse(localStorage.getItem(sharedKey) ?? 'null') as { locked: boolean; at: number } | null);
    const markActive = () => {
      lastActive = Date.now();
      if (web && lastActive - lastWrite > 5000) {
        lastWrite = lastActive;
        safe(() => localStorage.setItem(activeKey, String(lastActive)));
      }
    };
    const apply = (next: LockMode, broadcast: boolean) => {
      lockedNow = next !== 'unlocked';
      changedAt = Date.now();
      setMode(next);
      if (lockedNow) {
        if (web) {
          (document.activeElement as HTMLElement | null)?.blur?.();
          safe(() => sessionStorage.removeItem(tabKey));
        } else Keyboard.dismiss();
      } else {
        lastWrite = 0;
        markActive();
        setEverUnlocked(true);
        if (web) safe(() => sessionStorage.setItem(tabKey, userId));
      }
      if (broadcast && web) {
        // Messages to a paused background tab can be lost; the shared record lets it catch up.
        safe(() => localStorage.setItem(sharedKey, JSON.stringify({ locked: lockedNow, at: changedAt })));
        ch?.postMessage(lockedNow ? 'lock' : 'unlock');
      }
    };
    // Follow a lock/unlock made in another tab after this tab's own last change
    // (so a reopened tab, which locked at startup, never adopts an older unlock).
    const reconcile = () => {
      const s = readShared();
      if (!s || s.at <= changedAt || s.locked === lockedNow || deciding) return;
      if (s.locked) apply('automatic', false);
      else if (!isIdle(readActive(), Date.now())) apply('unlocked', false);
    };
    api.current = {
      lock: () => {
        apply('manual', true);
        // Remember manual locks across a restart, even just after sign-in.
        // Store only the session's sign-in timestamp, never a PIN or token.
        if (!web) void AsyncStorage.setItem(manualKey, String(signedInAt)).catch(() => undefined);
      },
      unlock: () => {
        apply('unlocked', true);
        if (!web) void AsyncStorage.removeItem(manualKey).catch(() => undefined);
      },
      active: markActive,
    };

    // Starting up: a fresh sign-in, a reload of an unlocked tab, or joining an
    // unlocked tab stays unlocked; anything else (reopening) locks.
    const idleAtStart = isIdle(readActive(), Date.now());
    const shared = web ? readShared() : null;
    let disposed = false;
    if (!web) {
      void AsyncStorage.getItem(manualKey).then(
        (stamp) => {
          if (disposed || changedAt) return;
          const manual = stamp === String(signedInAt);
          apply(manual ? 'manual' : fresh ? 'unlocked' : 'automatic', false);
        },
        () => {
          if (!disposed && !changedAt) apply('automatic', false);
        },
      );
    } else if (shared?.locked && shared.at >= signedInAt) apply('automatic', false);
    else if (fresh) apply('unlocked', false);
    else if (!idleAtStart && safe(() => sessionStorage.getItem(tabKey)) === userId) apply('unlocked', false);
    else if (ch && !idleAtStart) {
      ch.postMessage('hello');
      deciding = setTimeout(() => {
        deciding = undefined;
        apply('automatic', false);
      }, 400);
    } else apply('automatic', false);

    if (ch) {
      ch.onmessage = (e: MessageEvent) => {
        if (e.data === 'lock') {
          if (deciding) clearTimeout(deciding);
          deciding = undefined;
          apply('automatic', false);
        } else if (e.data === 'unlock' || (e.data === 'here' && deciding)) {
          if (deciding) clearTimeout(deciding);
          deciding = undefined;
          if (lockedNow) apply('unlocked', false);
        } else if (e.data === 'hello' && !lockedNow) ch.postMessage('here');
      };
    }

    // Idle: compare timestamps (background tabs throttle timers, so never count ticks).
    const check = () => {
      if (web) reconcile();
      if (!lockedNow && isIdle(readActive(), Date.now())) apply('automatic', true);
    };
    const tick = setInterval(check, 15_000);
    const cleanups: (() => void)[] = [() => clearInterval(tick), () => ch?.close(), () => deciding && clearTimeout(deciding)];

    if (web) {
      const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
      events.forEach((ev) => window.addEventListener(ev, markActive, { capture: true, passive: true }));
      const onShow = () => document.visibilityState === 'visible' && check();
      const onStorage = (e: StorageEvent) => e.key === sharedKey && reconcile();
      document.addEventListener('visibilitychange', onShow);
      window.addEventListener('focus', check);
      window.addEventListener('storage', onStorage);
      cleanups.push(() => {
        events.forEach((ev) => window.removeEventListener(ev, markActive, { capture: true }));
        window.removeEventListener('storage', onStorage);
        document.removeEventListener('visibilitychange', onShow);
        window.removeEventListener('focus', check);
      });
    } else {
      let backgroundAt = 0;
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') {
          setCovered(false);
          const away = backgroundAt ? Date.now() - backgroundAt : 0;
          backgroundAt = 0;
          if (!lockedNow && (away >= RESUME_GRACE_MS || isIdle(lastActive, Date.now()))) apply('automatic', false);
        } else {
          // Hide content from the app switcher snapshot.
          setCovered(true);
          if (s === 'background' && !backgroundAt) backgroundAt = Date.now();
        }
      });
      cleanups.push(() => sub.remove());
    }
    return () => {
      disposed = true;
      cleanups.forEach((c) => c());
    };
  }, [userId, signedInAt]);

  return {
    mode,
    everUnlocked,
    covered,
    lock: useCallback(() => api.current.lock(), []),
    unlock: useCallback(() => api.current.unlock(), []),
    markActive: useCallback(() => api.current.active(), []),
  };
}

/** Wraps the signed-in app. Everyone must have a PIN; the app is hidden while locked. */
export function AppLockGate({ account, children }: { account: Account; children: ReactNode }) {
  const { session, signOut } = useAuth();
  const { colors } = useTheme();
  const status = useLockStatus(account.userId);
  const invalidate = useInvalidateLock();
  const state = useLockState(account.userId, session?.access_token);
  const content = useRef<ComponentRef<typeof View>>(null);
  const hidden = state.mode !== 'unlocked';

  useEffect(() => {
    // Web: keep keyboard focus and screen readers out of the hidden app.
    const el = content.current as unknown as HTMLElement | null;
    if (Platform.OS === 'web' && el) el.inert = hidden;
  }, [hidden, state.everUnlocked]);

  if (status.isLoading || state.mode === null) return <LoadingState label="Checking app lock" />;
  if (!status.data) {
    // Fail closed: without the lock status there is no way in.
    return (
      <Screen maxWidth={520}>
        <ErrorState error={status.error} title="Couldn't check your app lock" onRetry={() => void status.refetch()} />
        <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
      </Screen>
    );
  }
  const s = status.data;
  if (!s.has_pin || (s.reset_required && s.fresh_session)) {
    return (
      <AppLockSetup
        account={account}
        reset={s.has_pin}
        onDone={() => {
          state.unlock();
          void invalidate();
        }}
      />
    );
  }
  if (s.reset_required) return <SignInAgain />;

  // A fresh screen per lock clears the previous PIN choice and any pending prompt.
  const lockScreen = hidden ? (
    <LockScreen
      account={account}
      onUnlocked={state.unlock}
      autoPrompt={state.mode === 'automatic' && (Platform.OS !== 'web' || !state.everUnlocked)}
    />
  ) : null;
  return (
    <LockContext.Provider value={{ lockNow: state.lock }}>
      <View style={{ flex: 1 }} onTouchStart={state.markActive}>
        {state.everUnlocked ? (
          <View
            ref={content}
            style={{ flex: 1, opacity: hidden ? 0 : 1 }}
            pointerEvents={hidden ? 'none' : 'auto'}
            aria-hidden={hidden}
            importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
            accessibilityElementsHidden={hidden}
          >
            {children}
          </View>
        ) : null}
        {!state.everUnlocked ? (
          lockScreen
        ) : (
          // A Modal opened last sits above any open sheet or dialog.
          <Modal visible={hidden} animationType="none" onRequestClose={() => undefined} statusBarTranslucent>
            {lockScreen}
          </Modal>
        )}
        {state.covered && !hidden ? (
          <View style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: colors.background }]}>
            <LogoMark size={56} />
          </View>
        ) : null}
      </View>
    </LockContext.Provider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Canvas opaque>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          padding: space.lg,
          paddingTop: insets.top + space.lg,
          paddingBottom: insets.bottom + space.lg,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <Entrance style={{ width: '100%', maxWidth: 420, alignSelf: 'center', alignItems: 'center', gap: space.lg }}>{children}</Entrance>
      </ScrollView>
    </Canvas>
  );
}

function LockScreen({ account, onUnlocked, autoPrompt }: { account: Account; onUnlocked: () => void; autoPrompt: boolean }) {
  const { colors } = useTheme();
  const { signOut } = useAuth();
  const invalidate = useInvalidateLock();
  const [error, setError] = useState<string | null>(null);
  const [bioBusy, setBioBusy] = useState(false);
  const [pinChosen, setPinChosen] = useState(false);
  const [forgot, setForgot] = useState(false);
  const bioHere = !!deviceIdHere(account.userId);
  const unlockLabel = `Unlock with ${biometricLabel().replace(/ unlock$/, '')}`;
  const showPin = !bioHere || pinChosen;
  const name = account.profile?.display_name || account.email;
  const attempt = useRef<AbortController | null>(null);
  const interacted = useRef(false);

  const choosePin = () => {
    interacted.current = true;
    attempt.current?.abort();
    attempt.current = null;
    setBioBusy(false);
    setPinChosen(true);
  };

  const tryBiometric = useCallback(async () => {
    if (attempt.current) return;
    const controller = new AbortController();
    attempt.current = controller;
    interacted.current = true;
    setError(null);
    setPinChosen(false);
    setBioBusy(true);
    try {
      const result = await unlockWithBiometric(controller.signal);
      if (controller.signal.aborted) return;
      if (result === 'ok') onUnlocked();
      else setPinChosen(true);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(errorMessage(e));
      setPinChosen(true);
    } finally {
      if (attempt.current === controller) {
        attempt.current = null;
        setBioBusy(false);
      }
    }
  }, [onUnlocked]);

  // Never scan at the moment someone taps Lock. A returning web user can
  // authenticate once the tab is visible, without prompting in other tabs.
  useEffect(() => {
    if (!bioHere) return;
    const web = Platform.OS === 'web';
    let returning = autoPrompt || (web && document.visibilityState === 'hidden');
    const promptOnce = () => {
      if (interacted.current) return;
      if (web && document.visibilityState === 'hidden') returning = true;
      if (!returning || (web && (document.visibilityState !== 'visible' || !document.hasFocus()))) return;
      void tryBiometric();
    };
    // Let the lock screen mount before asking the OS to present its prompt.
    const timer = autoPrompt ? setTimeout(promptOnce, 0) : undefined;
    if (web) {
      document.addEventListener('visibilitychange', promptOnce);
      window.addEventListener('focus', promptOnce);
    }
    return () => {
      clearTimeout(timer);
      if (web) {
        document.removeEventListener('visibilitychange', promptOnce);
        window.removeEventListener('focus', promptOnce);
      }
      attempt.current?.abort();
      attempt.current = null;
    };
  }, [autoPrompt, bioHere, tryBiometric]);

  return (
    <Frame>
      <Avatar name={name} path={account.profile?.avatar_path} size={64} />
      <View style={{ alignItems: 'center', gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <LockKeyhole size={16} color={colors.textMuted} />
          <Txt variant="title" accessibilityRole="header">
            Daymark is locked
          </Txt>
        </View>
        {showPin ? <Txt tone="muted">Enter your 4-digit PIN</Txt> : null}
      </View>
      {showPin ? (
        <PinPad
          error={error}
          extra={bioHere ? { icon: FingerprintPattern, label: unlockLabel, onPress: () => void tryBiometric() } : undefined}
          onComplete={async (pin) => {
            setError(null);
            try {
              const r = await verifyPin(pin);
              if (r.ok) {
                onUnlocked();
                return true;
              }
              setError(pinMessage(r));
              if (r.reason === 'reset_required') void invalidate();
            } catch (e) {
              setError(errorMessage(e));
            }
            return false;
          }}
        />
      ) : (
        <View style={{ alignSelf: 'stretch', gap: space.sm }}>
          <Button label={unlockLabel} icon={FingerprintPattern} loading={bioBusy} onPress={() => void tryBiometric()} />
          <Button label="Use PIN instead" variant="secondary" onPress={choosePin} />
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
        {showPin ? <Button label="Forgot PIN?" variant="ghost" size="sm" onPress={() => setForgot(true)} /> : null}
        <Button label="Sign out" variant="ghost" size="sm" disabled={bioBusy} onPress={() => void signOut()} />
      </View>
      <ConfirmDialog
        visible={forgot}
        title="Reset your PIN?"
        body="You'll be signed out. Sign in with your password, then create a new PIN."
        confirmLabel="Sign out and reset"
        onClose={() => setForgot(false)}
        onConfirm={async () => {
          await requestPinReset();
          await signOut();
        }}
      />
    </Frame>
  );
}

/** Create (or, after a reset, replace) the PIN, then offer biometrics on this device. */
function AppLockSetup({ account, reset, onDone }: { account: Account; reset: boolean; onDone: () => void }) {
  const { signOut } = useAuth();
  const { colors } = useTheme();
  const [step, setStep] = useState<'create' | 'confirm' | 'bio'>('create');
  const [first, setFirst] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [bio, setBio] = useState<boolean | null>(null);
  const [bioBusy, setBioBusy] = useState(false);
  const label = biometricLabel();

  useEffect(() => {
    void biometricAvailable().then(setBio);
  }, []);

  if (step === 'bio') {
    return (
      <Frame>
        <FingerprintPattern size={48} color={colors.primary} />
        <Txt variant="caption" tone="subtle">
          Step 3 of 3
        </Txt>
        <Txt variant="title" accessibilityRole="header" style={{ textAlign: 'center' }}>
          Unlock faster with {label}?
        </Txt>
        <Txt tone="muted" style={{ textAlign: 'center' }}>
          Your fingerprint or face never leaves this device. Daymark only receives a yes or no from it. Your PIN keeps working as a backup.
        </Txt>
        {error ? <Banner tone="danger" message={error} /> : null}
        <Button
          label={`Turn on ${label}`}
          icon={FingerprintPattern}
          loading={bioBusy}
          style={{ alignSelf: 'stretch' }}
          onPress={async () => {
            setError(null);
            setBioBusy(true);
            try {
              const refused = await enableHere(account.userId, first);
              if (refused) setError(pinMessage(refused));
              else onDone();
            } catch (e) {
              setError(errorMessage(e));
            } finally {
              setBioBusy(false);
            }
          }}
        />
        <Button label="Not now" variant="ghost" style={{ alignSelf: 'stretch' }} onPress={onDone} />
      </Frame>
    );
  }

  return (
    <Frame>
      <ShieldCheck size={44} color={colors.primary} />
      <View style={{ alignItems: 'center', gap: 6 }}>
        {bio !== null ? (
          <Txt variant="caption" tone="subtle">
            Step {step === 'confirm' ? 2 : 1} of {bio ? 3 : 2}
          </Txt>
        ) : null}
        <Txt variant="title" accessibilityRole="header" style={{ textAlign: 'center' }}>
          {step === 'confirm' ? 'Enter the PIN again' : reset ? 'Create a new PIN' : 'Create your app lock PIN'}
        </Txt>
        <Txt tone="muted" style={{ textAlign: 'center' }}>
          {step === 'confirm'
            ? 'Confirm your 4-digit PIN.'
            : `Daymark locks after ${IDLE_MS / 60_000} minutes without use and when you come back to it. Choose a 4-digit PIN to unlock it; you can add ${label} next.`}
        </Txt>
      </View>
      <PinPad
        key={step}
        error={error}
        onComplete={async (pin) => {
          if (step === 'create') {
            const problem = pinProblem(pin);
            setError(problem);
            if (problem) return false;
            setFirst(pin);
            setStep('confirm');
            return true;
          }
          if (pin !== first) {
            setError("The PINs didn't match. Choose your PIN again.");
            setStep('create');
            return false;
          }
          try {
            const r = await setPin(pin);
            if (!r.ok) {
              setError(pinMessage(r));
              return false;
            }
            setError(null);
            if (bio) setStep('bio');
            else onDone();
            return true;
          } catch (e) {
            setError(errorMessage(e));
            setStep('create');
            return false;
          }
        }}
      />
      <Txt variant="caption" tone="subtle" style={{ textAlign: 'center' }}>
        App lock is required for everyone in your workspace. Avoid PINs like 1111 or 1234.
      </Txt>
      <Button label="Sign out" variant="ghost" size="sm" onPress={() => void signOut()} />
    </Frame>
  );
}

function SignInAgain() {
  const { signOut } = useAuth();
  const { colors } = useTheme();
  return (
    <Frame>
      <LockKeyhole size={44} color={colors.primary} />
      <Txt variant="title" accessibilityRole="header" style={{ textAlign: 'center' }}>
        Sign in again to continue
      </Txt>
      <Txt tone="muted" style={{ textAlign: 'center' }}>
        Your PIN was turned off after too many wrong tries, or because you asked to reset it. Sign in with your password, then create a new
        PIN.
      </Txt>
      <Button label="Sign in again" style={{ alignSelf: 'stretch' }} onPress={() => void signOut()} />
    </Frame>
  );
}

const styles = StyleSheet.create({
  cover: { alignItems: 'center', justifyContent: 'center', zIndex: 10 },
});

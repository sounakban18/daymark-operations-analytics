import { FingerprintPattern, LockKeyhole, Monitor } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Card, SectionTitle, Sheet, Txt, useToast } from '@/components/ui';
import { formatRelative } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { useAccount } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { removeDevice, setPin, useInvalidateLock, useLockDevices } from './api';
import { useAppLock } from './AppLock';
import { biometricAvailable, biometricLabel, deviceIdHere, disableHere, enableHere } from './biometric';
import { PinPad } from './PinPad';
import { IDLE_MS, pinMessage, pinProblem } from './rules';

/** Profile → Security: lock now, change PIN, biometrics on this device, registered browsers. */
export function AppLockSettings() {
  const account = useAccount();
  const { colors } = useTheme();
  const toast = useToast();
  const { lockNow } = useAppLock();
  const devices = useLockDevices(account.userId);
  const invalidate = useInvalidateLock();
  const [bioOk, setBioOk] = useState<boolean | null>(null);
  const [sheet, setSheet] = useState<'pin' | 'bio' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = biometricLabel();
  const ids = (devices.data ?? []).map((d) => d.id);
  const here = devices.isSuccess ? deviceIdHere(account.userId, ids) : deviceIdHere(account.userId);

  useEffect(() => {
    void biometricAvailable().then(setBioOk);
  }, []);

  return (
    <View>
      <SectionTitle title="App lock" />
      <Card>
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
          <LockKeyhole size={20} color={colors.primary} />
          <Txt variant="bodySmall" tone="muted" style={{ flex: 1 }}>
            Daymark locks after {IDLE_MS / 60_000} minutes without use and when you come back to it. Unlock with {label} or your 4-digit
            PIN. Required for everyone in your workspace.
          </Txt>
        </View>
        {error ? <Banner tone="danger" message={error} /> : null}
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <Button label="Lock now" icon={LockKeyhole} variant="secondary" onPress={lockNow} />
          <Button label="Change PIN" variant="secondary" onPress={() => setSheet('pin')} />
        </View>

        <View style={{ gap: 4, paddingTop: space.sm }}>
          <Txt variant="label">{label} on this device</Txt>
          <Txt variant="caption" tone="subtle">
            {bioOk === false
              ? `This device or browser doesn’t offer ${label}. Use your PIN.`
              : here
                ? 'On. Your fingerprint or face stays on this device.'
                : 'Off.'}
          </Txt>
        </View>
        {bioOk ? (
          here ? (
            <Button
              label={`Turn off ${label}`}
              variant="ghost"
              onPress={async () => {
                setError(null);
                try {
                  await disableHere(account.userId, here === 'native' ? null : here);
                  await invalidate();
                  toast(`${label} turned off on this device`);
                } catch (e) {
                  setError(errorMessage(e));
                }
              }}
            />
          ) : (
            <Button label={`Turn on ${label}`} icon={FingerprintPattern} onPress={() => setSheet('bio')} />
          )
        ) : null}

        {devices.data?.length ? (
          <View style={{ gap: space.sm, paddingTop: space.sm }}>
            <Txt variant="label">Browsers that can unlock with biometrics</Txt>
            {devices.data.map((d) => (
              <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <Monitor size={18} color={colors.textMuted} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="bodySmall" numberOfLines={1}>
                    {d.label}
                    {d.id === here ? ' (this browser)' : ''}
                  </Txt>
                  <Txt variant="caption" tone="subtle" numberOfLines={1}>
                    {d.last_used_at ? `Last used ${formatRelative(d.last_used_at)}` : 'Not used yet'} · {d.rp_id}
                  </Txt>
                </View>
                <Button
                  label="Remove"
                  variant="ghost"
                  size="sm"
                  onPress={async () => {
                    setError(null);
                    try {
                      if (d.id === here) await disableHere(account.userId, d.id);
                      else await removeDevice(d.id);
                      await invalidate();
                      toast('Removed');
                    } catch (e) {
                      setError(errorMessage(e));
                    }
                  }}
                />
              </View>
            ))}
            <Txt variant="caption" tone="subtle">
              Biometric unlock is tied to the web address it was set up on. If Daymark moves to a new address, turn it on again there.
            </Txt>
          </View>
        ) : null}
      </Card>

      <PinSheet
        visible={sheet === 'bio'}
        title={`Turn on ${label}`}
        steps={['Enter your PIN to continue']}
        onClose={() => setSheet(null)}
        onFinish={async ([pin]) => {
          const refused = await enableHere(account.userId, pin);
          if (refused) return pinMessage(refused);
          await invalidate();
          toast(`${label} is on for this device`);
          return null;
        }}
      />
      <PinSheet
        visible={sheet === 'pin'}
        title="Change PIN"
        steps={['Enter your current PIN', 'Choose a new 4-digit PIN', 'Enter the new PIN again']}
        validate={(i, pin, all) =>
          i === 1 ? pinProblem(pin) : i === 2 && pin !== all[1] ? "The new PINs didn't match. Choose your new PIN again." : null
        }
        onClose={() => setSheet(null)}
        onFinish={async ([current, next]) => {
          const r = await setPin(next, current);
          if (!r.ok) return pinMessage(r);
          toast('PIN changed');
          return null;
        }}
      />
    </View>
  );
}

/** Collects one PIN per step, then runs onFinish (returns an error message, or null when done). */
function PinSheet({
  visible,
  title,
  steps,
  validate,
  onClose,
  onFinish,
}: {
  visible: boolean;
  title: string;
  steps: string[];
  validate?: (step: number, pin: string, all: string[]) => string | null;
  onClose: () => void;
  onFinish: (pins: string[]) => Promise<string | null>;
}) {
  const [pins, setPins] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setPins([]);
    setError(null);
    onClose();
  };
  const step = pins.length;
  return (
    <Sheet visible={visible} onClose={close} title={title}>
      <View style={{ alignItems: 'center', gap: space.md, paddingBottom: space.lg }}>
        <Txt tone="muted">{steps[step]}</Txt>
        <PinPad
          key={`${visible}-${step}`}
          error={error}
          onComplete={async (pin) => {
            const all = [...pins, pin];
            const problem = validate?.(step, pin, all) ?? null;
            if (problem) {
              setError(problem);
              // A mismatch restarts the new-PIN part, keeping the current PIN.
              if (step === 2) setPins(pins.slice(0, 1));
              return false;
            }
            if (all.length < steps.length) {
              setError(null);
              setPins(all);
              return true;
            }
            try {
              const failed = await onFinish(all);
              if (failed) {
                setError(failed);
                setPins([]);
                return false;
              }
              close();
              return true;
            } catch (e) {
              setError(errorMessage(e));
              setPins([]);
              return false;
            }
          }}
        />
      </View>
    </Sheet>
  );
}

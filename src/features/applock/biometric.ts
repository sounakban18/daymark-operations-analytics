// Phones: Face ID / Touch ID / fingerprint through the OS (expo-local-authentication).
// The OS checks the biometric and only tells us yes or no; nothing leaves the device.
// Unlike the web flow this is not server-verified. The PIN always is.
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { UserFacingError } from '@/lib/errors';

import { verifyPin } from './api';
import type { PinResult } from './rules';

const localKey = (userId: string) => `daymark.applock.bio.${userId}`;

export function biometricLabel(): string {
  return Platform.OS === 'ios' ? 'Face ID or Touch ID' : 'fingerprint or face unlock';
}

export async function biometricAvailable(): Promise<boolean> {
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

export function deviceIdHere(userId: string, _serverIds?: string[]): string | null {
  try {
    return SecureStore.getItem(localKey(userId)) ? 'native' : null;
  } catch {
    return null;
  }
}

async function prompt(message: string) {
  return LocalAuthentication.authenticateAsync({ promptMessage: message, cancelLabel: 'Use PIN', disableDeviceFallback: true });
}

export async function enableHere(userId: string, pin: string): Promise<PinResult | null> {
  const check = await verifyPin(pin);
  if (!check.ok) return check;
  const r = await prompt(`Turn on ${biometricLabel()} for Daymark`);
  if (!r.success) {
    throw new UserFacingError(
      r.error === 'not_enrolled'
        ? `Set up ${biometricLabel()} in your phone’s settings first.`
        : 'Not turned on. You can try again later in Profile → Security.',
    );
  }
  await SecureStore.setItemAsync(localKey(userId), '1');
  return null;
}

export async function disableHere(userId: string, _deviceId: string | null): Promise<void> {
  await SecureStore.deleteItemAsync(localKey(userId));
}

export async function unlockWithBiometric(signal?: AbortSignal): Promise<'ok' | 'cancelled'> {
  const r = await prompt('Unlock Daymark');
  if (signal?.aborted) return 'cancelled';
  if (r.success) return 'ok';
  if (r.error === 'lockout') throw new UserFacingError(`${biometricLabel()} is locked after too many tries. Use your PIN.`);
  if (r.error === 'not_enrolled' || r.error === 'not_available' || r.error === 'passcode_not_set') {
    throw new UserFacingError(`${biometricLabel()} isn’t set up on this phone any more. Use your PIN.`);
  }
  return 'cancelled';
}

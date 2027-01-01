// Web: WebAuthn platform authenticators (Windows Hello, Touch ID / Face ID,
// Android screen lock). Challenges are issued and verified by the app-lock Edge
// Function. Which registration belongs to this browser is remembered locally;
// clearing site data forgets it (the PIN still works, and it can be added again).
import { UserFacingError } from '@/lib/errors';

import { callLockFunction, removeDevice } from './api';
import { fromBase64Url, toBase64Url, type PinResult } from './rules';

const localKey = (userId: string) => `daymark.applock.device.${userId}`;

function readLocal(userId: string): string | null {
  try {
    return localStorage.getItem(localKey(userId));
  } catch {
    return null;
  }
}

export function biometricLabel(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/Windows/i.test(ua)) return 'Windows Hello';
  if (/iPhone|iPad|Macintosh/i.test(ua)) return 'Touch ID or Face ID';
  if (/Android/i.test(ua)) return 'fingerprint or face unlock';
  return 'your device’s screen lock';
}

export async function biometricAvailable(): Promise<boolean> {
  try {
    return (
      typeof window !== 'undefined' &&
      window.isSecureContext &&
      typeof PublicKeyCredential !== 'undefined' &&
      (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    );
  } catch {
    return false;
  }
}

/** This browser's registration (row id); with serverIds, only if the server still has it. */
export function deviceIdHere(userId: string, serverIds?: string[]): string | null {
  const id = readLocal(userId);
  return id && (!serverIds || serverIds.includes(id)) ? id : null;
}

type CreationJSON = {
  challenge: string;
  rp: PublicKeyCredentialRpEntity;
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  excludeCredentials?: { id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
};
type RequestJSON = {
  challenge: string;
  rpId?: string;
  timeout?: number;
  userVerification?: UserVerificationRequirement;
  allowCredentials?: { id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }[];
};

/** Browser refusals (cancel, timeout, no matching credential) all arrive as NotAllowedError. */
function isCancel(e: unknown) {
  return e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError');
}

/** Turns on biometric unlock in this browser. Returns the PIN result when the PIN was refused. */
export async function enableHere(userId: string, pin: string): Promise<PinResult | null> {
  const start = await callLockFunction<{ options: CreationJSON; challengeId: string; ok?: boolean }>({ action: 'register-options', pin });
  if (start.reason) return start as unknown as PinResult;
  const o = start.options;
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        ...o,
        challenge: fromBase64Url(o.challenge),
        user: { ...o.user, id: fromBase64Url(o.user.id) },
        excludeCredentials: o.excludeCredentials?.map((c) => ({ ...c, id: fromBase64Url(c.id) })),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'InvalidStateError') {
      throw new UserFacingError(`${biometricLabel()} is already set up for Daymark on this device.`);
    }
    if (isCancel(e)) throw new UserFacingError(`${biometricLabel()} was cancelled. You can turn it on later in Profile → Security.`);
    throw e;
  }
  if (!cred) throw new UserFacingError('Nothing was set up. Try again.');
  const r = cred.response as AuthenticatorAttestationResponse;
  const done = await callLockFunction<{ ok: boolean; id: string }>({
    action: 'register-verify',
    challengeId: start.challengeId,
    label: deviceLabel(),
    response: {
      id: cred.id,
      rawId: toBase64Url(cred.rawId),
      type: cred.type,
      authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
      clientExtensionResults: cred.getClientExtensionResults(),
      response: {
        clientDataJSON: toBase64Url(r.clientDataJSON),
        attestationObject: toBase64Url(r.attestationObject),
        transports: r.getTransports?.() ?? [],
      },
    },
  });
  try {
    localStorage.setItem(localKey(userId), done.id);
  } catch {
    // Storage blocked: it works this session only; the PIN still unlocks.
  }
  return null;
}

export async function disableHere(userId: string, deviceId: string | null): Promise<void> {
  if (deviceId) await removeDevice(deviceId);
  try {
    localStorage.removeItem(localKey(userId));
  } catch {
    // nothing stored
  }
}

/** 'ok' after the server verified a fresh signed challenge; 'cancelled' when the person dismissed the prompt. */
export async function unlockWithBiometric(signal?: AbortSignal): Promise<'ok' | 'cancelled'> {
  const start = await callLockFunction<{ options: RequestJSON; challengeId: string }>({ action: 'unlock-options' });
  if (signal?.aborted) return 'cancelled';
  if (start.reason === 'reset_required') throw new UserFacingError('Too many wrong PINs. Sign in with your password to continue.');
  const o = start.options;
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.get({
      signal,
      publicKey: {
        ...o,
        challenge: fromBase64Url(o.challenge),
        allowCredentials: o.allowCredentials?.map((c) => ({ ...c, id: fromBase64Url(c.id) })),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    if (isCancel(e)) return 'cancelled';
    throw e;
  }
  if (!cred || signal?.aborted) return 'cancelled';
  const r = cred.response as AuthenticatorAssertionResponse;
  const done = await callLockFunction<{ ok: boolean }>({
    action: 'unlock-verify',
    challengeId: start.challengeId,
    response: {
      id: cred.id,
      rawId: toBase64Url(cred.rawId),
      type: cred.type,
      clientExtensionResults: cred.getClientExtensionResults(),
      response: {
        clientDataJSON: toBase64Url(r.clientDataJSON),
        authenticatorData: toBase64Url(r.authenticatorData),
        signature: toBase64Url(r.signature),
        userHandle: r.userHandle ? toBase64Url(r.userHandle) : undefined,
      },
    },
  });
  if (!done.ok) throw new UserFacingError('Biometric check failed. Use your PIN.');
  return 'ok';
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iPhone/iPad'
        : /Mac/.test(ua)
          ? 'Mac'
          : 'Computer';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'browser';
  return `${browser} on ${os}`;
}

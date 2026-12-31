import { FunctionsHttpError } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { unwrap, UserFacingError } from '@/lib/errors';
import { db } from '@/lib/supabase';

import type { PinResult } from './rules';

export type LockStatus = {
  has_pin: boolean;
  reset_required: boolean;
  locked_until: string | null;
  failed_attempts: number;
  fresh_session: boolean;
};

export function useLockStatus(userId: string) {
  return useQuery({
    queryKey: ['applock', 'status', userId],
    queryFn: async () => unwrap(await db().rpc('app_lock_status')) as unknown as LockStatus,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** This person's biometric devices (web registrations). */
export function useLockDevices(userId: string) {
  return useQuery({
    queryKey: ['applock', 'devices', userId],
    queryFn: async () =>
      unwrap(
        await db()
          .from('app_lock_credentials')
          .select('id, label, rp_id, created_at, last_used_at')
          .order('created_at', { ascending: false }),
      ),
  });
}

export function useInvalidateLock() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['applock'] });
}

export async function verifyPin(pin: string): Promise<PinResult> {
  return unwrap(await db().rpc('verify_app_lock_pin', { p_pin: pin })) as unknown as PinResult;
}

export async function setPin(pin: string, current?: string): Promise<PinResult> {
  return unwrap(await db().rpc('set_app_lock_pin', { p_pin: pin, p_current: current })) as unknown as PinResult;
}

export async function requestPinReset(): Promise<void> {
  unwrap(await db().rpc('request_app_lock_reset'));
}

export async function removeDevice(id: string): Promise<void> {
  unwrap(await db().from('app_lock_credentials').delete().eq('id', id).select('id').single());
}

export type LockFnReply = { error?: string; reason?: string } & Record<string, unknown>;

/** Calls the app-lock Edge Function; errors carry its readable reason. */
export async function callLockFunction<T>(body: Record<string, unknown>): Promise<T & LockFnReply> {
  const { data, error } = await db().functions.invoke<T & LockFnReply>('app-lock', { body });
  if (!error) return data as T & LockFnReply;
  if (error instanceof FunctionsHttpError) {
    const res = error.context as Response;
    const reply = (await res
      .clone()
      .json()
      .catch(() => null)) as LockFnReply | null;
    if (reply?.reason === 'wrong' || reply?.reason === 'wait' || reply?.reason === 'reset_required') return reply as T & LockFnReply;
    console.warn('[daymark] app-lock', res.status, reply);
    if (reply?.error) throw Object.assign(new UserFacingError(reply.error, { cause: error }), { reason: reply.reason });
    if (res.status === 404)
      throw new UserFacingError('Biometric unlock isn’t available yet (the app-lock service isn’t deployed). Use your PIN.');
  }
  console.warn('[daymark] app-lock', error);
  throw new UserFacingError('Couldn’t reach the app-lock service. Check your connection, or use your PIN.', { cause: error });
}

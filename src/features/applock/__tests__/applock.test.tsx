import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ThemeProvider } from '@/theme/ThemeProvider';

import { PinPad } from '../PinPad';
import { fromBase64Url, IDLE_MS, isIdle, isWeakPin, pinMessage, pinProblem, signInTime, toBase64Url } from '../rules';

jest.mock('expo-router', () => ({ useRouter: jest.fn(), usePathname: jest.fn(), Link: () => null }));

describe('PIN rules mirror public.pin_is_weak()', () => {
  // Same list as the SQL function: repeated digits and 4-digit runs.
  const weak = ['0000', '1111', '9999', '0123', '1234', '6789', '9876', '4321', '3210'];
  it('rejects repeated and consecutive PINs', () => weak.forEach((p) => expect(isWeakPin(p)).toBe(true)));
  it('accepts ordinary PINs', () => ['2580', '1357', '8642', '1235', '0912'].forEach((p) => expect(isWeakPin(p)).toBe(false)));
  it('explains what is wrong', () => {
    expect(pinProblem('12')).toBe('Enter 4 digits.');
    expect(pinProblem('12a4')).toBe('Enter 4 digits.');
    expect(pinProblem('1111')).toMatch(/too easy/);
    expect(pinProblem('2580')).toBeNull();
  });
});

describe('idle timing', () => {
  it('locks after exactly 10 minutes without activity', () => {
    expect(IDLE_MS).toBe(600_000);
    expect(isIdle(0, IDLE_MS - 1)).toBe(false);
    expect(isIdle(0, IDLE_MS)).toBe(true);
  });
});

describe('sign-in time from the access token', () => {
  const token = (claims: object) => `x.${toBase64Url(new TextEncoder().encode(JSON.stringify(claims)))}.y`;
  it('reads the newest amr timestamp', () => {
    expect(
      signInTime(
        token({
          amr: [
            { method: 'password', timestamp: 100 },
            { method: 'otp', timestamp: 200 },
          ],
        }),
      ),
    ).toBe(200_000);
  });
  it('treats missing or broken tokens as not fresh', () => {
    expect(signInTime(undefined)).toBe(0);
    expect(signInTime('garbage')).toBe(0);
    expect(signInTime(token({}))).toBe(0);
  });
});

describe('PIN result messages', () => {
  const now = Date.parse('2026-10-28T10:00:00Z');
  it('covers each server answer', () => {
    expect(pinMessage({ ok: false, reason: 'wrong', remaining: 8 }, now)).toBe('Wrong PIN. Try again.');
    expect(pinMessage({ ok: false, reason: 'wrong', remaining: 5, locked_until: '2026-10-28T10:00:30Z' }, now)).toBe(
      'Wrong PIN. Try again in 30 s. 5 tries left before you must sign in again.',
    );
    expect(pinMessage({ ok: false, reason: 'wait', locked_until: '2026-10-28T10:05:00Z' }, now)).toBe(
      'Too many wrong PINs. Try again in 5 min.',
    );
    expect(pinMessage({ ok: false, reason: 'reset_required' }, now)).toMatch(/Sign in with your password/);
  });
});

describe('base64url (WebAuthn JSON)', () => {
  it('round-trips bytes, including ones that need padding', () => {
    for (const bytes of [[], [255], [251, 255, 191], [0, 1, 2, 3, 4]]) {
      const b = new Uint8Array(bytes);
      expect(Array.from(fromBase64Url(toBase64Url(b)))).toEqual(bytes);
      expect(toBase64Url(b)).not.toMatch(/[+/=]/);
    }
  });
});

describe('PinPad', () => {
  const renderPad = async (onComplete: (pin: string) => Promise<boolean>) => {
    await render(
      <ThemeProvider>
        <PinPad onComplete={onComplete} />
      </ThemeProvider>,
    );
  };
  it('submits after the 4th digit, and Delete removes one', async () => {
    const onComplete = jest.fn(async () => true);
    await renderPad(onComplete);
    for (const d of ['2', '5', '9']) await fireEvent.press(screen.getByLabelText(d));
    await fireEvent.press(screen.getByLabelText('Delete last digit'));
    expect(screen.getByLabelText('2 of 4 digits entered')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('8'));
    await act(async () => fireEvent.press(screen.getByLabelText('0')));
    expect(onComplete).toHaveBeenCalledWith('2580');
  });
  it('clears after a refused PIN so the next try starts fresh', async () => {
    const onComplete = jest.fn(async () => false);
    await renderPad(onComplete);
    for (const d of ['1', '3', '5']) await fireEvent.press(screen.getByLabelText(d));
    await act(async () => fireEvent.press(screen.getByLabelText('7')));
    expect(onComplete).toHaveBeenCalledWith('1357');
    expect(screen.getByLabelText('0 of 4 digits entered')).toBeTruthy();
  });
});

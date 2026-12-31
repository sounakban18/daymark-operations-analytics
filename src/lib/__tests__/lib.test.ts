import { addDays, bucketAgenda, dueState, fromLocalInputValue, recencyGroup, startOfWeek, toLocalInputValue } from '../dates';
import { errorMessage, UserFacingError } from '../errors';
import { hasErrors, validateEmail, validateMessage, validateNewPassword, validateSignIn, validateTitle } from '../validation';

describe('validation', () => {
  it('validates sign-in input', () => {
    expect(validateSignIn('', '')).toEqual({ email: 'Enter your email address.', password: 'Enter your password.' });
    expect(validateSignIn('nope', 'x').email).toBe('Enter a valid email address.');
    expect(hasErrors(validateSignIn(' a@b.co ', 'secret'))).toBe(false);
  });
  it('validates new passwords', () => {
    expect(validateNewPassword('short', 'short').password).toBeDefined();
    expect(validateNewPassword('longenough', 'different').confirm).toBe('Passwords do not match.');
    expect(validateNewPassword('longenough', 'longenough')).toEqual({});
  });
  it('validates titles and messages', () => {
    expect(validateTitle('   ')).toBeDefined();
    expect(validateTitle('x'.repeat(201))).toBeDefined();
    expect(validateTitle(' Ship it ')).toBeUndefined();
    expect(validateMessage(' \n ')).toBe('Message is empty.');
    expect(validateMessage('x'.repeat(4001))).toBeDefined();
    expect(validateEmail('a@b.co')).toBeUndefined();
  });
});

describe('dates', () => {
  const now = new Date('2026-10-27T12:00:00');
  it('classifies due dates', () => {
    expect(dueState(null, false, now)).toBe('none');
    expect(dueState('2026-10-27T11:00:00', false, now)).toBe('overdue');
    expect(dueState('2026-10-28T11:00:00', false, now)).toBe('due_soon');
    expect(dueState('2026-11-05T11:00:00', false, now)).toBe('upcoming');
    expect(dueState('2026-10-01T11:00:00', true, now)).toBe('done');
  });
  it('steps calendar days, not 24h blocks (DST-safe)', () => {
    const d = addDays(new Date(2026, 2, 28, 0, 0), 2); // spans EU DST start
    expect([d.getDate(), d.getHours()]).toEqual([30, 0]);
  });
  it('weeks start on Monday', () => {
    expect(startOfWeek(new Date(2026, 9, 29)).getDay()).toBe(1); // Thu → Mon
    expect(startOfWeek(new Date(2026, 10, 1)).getDate()).toBe(26); // Sun → previous Mon
  });
  it('buckets an agenda into overdue + days', () => {
    const items = [
      { id: 'a', due_at: new Date(2026, 9, 26, 9).toISOString() },
      { id: 'b', due_at: new Date(2026, 9, 27, 15).toISOString() },
      { id: 'c', due_at: new Date(2026, 9, 29, 9).toISOString() },
      { id: 'd', due_at: null },
    ];
    const sections = bucketAgenda(items, new Date(2026, 9, 27), 7, now);
    expect(sections.map((s) => [s.key === 'overdue' ? 'overdue' : 'day', s.items.map((i) => i.id)])).toEqual([
      ['overdue', ['a']],
      ['day', ['b']],
      ['day', ['c']],
    ]);
  });
  it('round-trips datetime-local values in local time', () => {
    const iso = new Date(2026, 9, 27, 9, 30).toISOString();
    expect(fromLocalInputValue(toLocalInputValue(iso))).toBe(iso);
    expect(fromLocalInputValue('')).toBeNull();
  });
});

describe('error messages', () => {
  it('maps RLS / permission errors to a friendly message without details', () => {
    expect(errorMessage({ code: '42501', message: 'new row violates row-level security policy for table "tasks"' })).toBe(
      "You don't have permission to do that. Ask your administrator if you need it.",
    );
  });
  it('passes through readable guard-trigger messages', () => {
    expect(errorMessage({ code: '42501', message: 'The Platform Owner is protected' })).toBe('The Platform Owner is protected');
  });
  it('maps auth and network failures', () => {
    expect(errorMessage({ name: 'AuthApiError', message: 'Invalid login credentials' })).toBe('Email or password is incorrect.');
    expect(errorMessage(new TypeError('Failed to fetch'))).toMatch(/offline/);
    expect(errorMessage({ name: 'AuthApiError', message: 'email rate limit exceeded' })).toMatch(/per hour/);
  });
  it('falls back to a generic message for unknown errors', () => {
    expect(errorMessage({ code: 'XX000', message: 'internal detail: relation foo' })).toMatch(/^Something went wrong. Please try again./);
  });
  it('shows messages written for people as-is', () => {
    expect(errorMessage(new UserFacingError('Invitations are not set up yet.'))).toBe('Invitations are not set up yet.');
    // A plain Error is never trusted: its text may be technical.
    expect(errorMessage(new Error('relation foo does not exist'))).toMatch(/^Something went wrong/);
  });
});

describe('recencyGroup', () => {
  const now = new Date(2026, 9, 31, 12);
  it('groups by calendar day', () => {
    expect(recencyGroup(new Date(2026, 9, 31, 0, 5).toISOString(), now)).toBe('Today');
    expect(recencyGroup(new Date(2026, 9, 30, 23, 50).toISOString(), now)).toBe('Yesterday');
    expect(recencyGroup(new Date(2026, 9, 29, 12).toISOString(), now)).toBe('Earlier');
  });
});

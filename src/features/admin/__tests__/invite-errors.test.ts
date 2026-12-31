import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';

import { errorMessage } from '@/lib/errors';

import { inviteErrorFrom } from '../api';

jest.mock('@/features/auth/AuthCard', () => ({ authRedirect: (p: string) => p }));

const http = (status: number, body: unknown) =>
  new FunctionsHttpError(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

describe('invite-member failures become actionable messages', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('shows the reason our function returns (permission, duplicate, validation)', async () => {
    const e = await inviteErrorFrom(http(409, { error: 'There is already a pending invitation for this email.' }));
    expect(errorMessage(e)).toBe('There is already a pending invitation for this email.');
  });
  it('explains an undeployed function instead of "Something went wrong"', async () => {
    const e = await inviteErrorFrom(http(404, { code: 'NOT_FOUND', message: 'Requested function was not found' }));
    expect(errorMessage(e)).toMatch(/isn't deployed/);
  });
  it('explains an expired session', async () => {
    expect(errorMessage(await inviteErrorFrom(http(401, { msg: 'Invalid JWT' })))).toMatch(/session has expired/);
  });
  it('explains a network/CORS failure', async () => {
    expect(errorMessage(await inviteErrorFrom(new FunctionsFetchError(new TypeError('Failed to fetch'))))).toMatch(/Couldn't reach/);
  });
  it('always logs the underlying error for developers', async () => {
    await inviteErrorFrom(http(500, {}));
    expect(console.error).toHaveBeenCalled();
  });
});

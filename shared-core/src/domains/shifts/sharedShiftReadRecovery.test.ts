import { describe, expect, it } from 'vitest';
import { ApiError, sharedShiftReadRecovery } from '../../index';

const visitor = { hasToken: true, signedIn: false };
const authHint = { code: 'shared_shift_login_required' };

describe('shared shift read recovery', () => {
  it('does not try to recover an incomplete link', () => {
    expect(sharedShiftReadRecovery(null, { ...visitor, hasToken: false })).toBe('unavailable');
    expect(sharedShiftReadRecovery(new ApiError('', 403, authHint), { ...visitor, hasToken: false })).toBe('unavailable');
  });

  it('offers a sign-in access check only to an anonymous visitor with the explicit response', () => {
    expect(sharedShiftReadRecovery(new ApiError('', 403, authHint), visitor)).toBe('sign-in');
    expect(sharedShiftReadRecovery(new ApiError('', 403, authHint), { ...visitor, signedIn: true })).toBe('unavailable');
    expect(sharedShiftReadRecovery(new ApiError('', 403, { code: 'some_other_denial' }), visitor)).toBe('unavailable');
    expect(sharedShiftReadRecovery(new ApiError('', 401, authHint), visitor)).toBe('unavailable');
    expect(sharedShiftReadRecovery(new ApiError('', 404, authHint), visitor)).toBe('unavailable');
  });

  it.each([400, 403, 404, 410, 422])('treats a terminal %s response as unavailable', (status) => {
    expect(sharedShiftReadRecovery(new ApiError('', status, null), visitor)).toBe('unavailable');
  });

  it.each([408, 429, 500, 503])('permits retrying the same read after %s', (status) => {
    expect(sharedShiftReadRecovery(new ApiError('', status, authHint), visitor)).toBe('temporary');
  });

  it('allows read retry on a transport failure without claiming access', () => {
    expect(sharedShiftReadRecovery(new TypeError('Failed to fetch'), visitor)).toBe('temporary');
  });
});

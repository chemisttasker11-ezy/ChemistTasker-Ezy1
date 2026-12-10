import { ApiError } from '../../transport/errors';

export type SharedShiftReadRecovery = 'sign-in' | 'unavailable' | 'temporary';

/** Present the next step after a failed read. This does not grant or infer access. */
export function sharedShiftReadRecovery(
  error: unknown,
  { hasToken, signedIn }: { hasToken: boolean; signedIn: boolean },
): SharedShiftReadRecovery {
  if (!hasToken) return 'unavailable';
  if (!(error instanceof ApiError)) return 'temporary';

  const { status, payload } = error;
  if (!signedIn && status === 403 && payload && typeof payload === 'object'
      && 'code' in payload && payload.code === 'shared_shift_login_required') {
    return 'sign-in';
  }
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return 'unavailable';
  }
  return 'temporary';
}

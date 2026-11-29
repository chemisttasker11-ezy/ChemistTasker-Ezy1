import { expect, it } from 'vitest';
import { createNativeIdentityOperations, NATIVE_IDENTITY_ROUTES } from './nativeWire';
import { API_ENDPOINTS } from '../../constants/endpoints';

it('retains Expo identity routes under canonical shared-core ownership', () => {
  expect(NATIVE_IDENTITY_ROUTES).toEqual({
    me: '/users/me/', login: API_ENDPOINTS.login,
    register: API_ENDPOINTS.register,
    verifyEmailOtp: API_ENDPOINTS.verifyOtp,
    resendEmailOtp: API_ENDPOINTS.resendOtp,
    completeTwoFactor: '/users/login/2fa/',
    sendTwoFactorCode: '/users/login/2fa/email/',
    correctRegistrationEmail: '/users/change-registration-email/',
  });
});

it('owns native challenge and correction requests without changing the adapter response shapes', async () => {
  const calls: { path: string; payload: object }[] = [];
  const results = [{ access: 'test-access' }, { resend_after_seconds: 60 }, { email: 'corrected@example.test' }];
  const operations = createNativeIdentityOperations({
    async post<T>(path: string, payload: object) {
      calls.push({ path, payload });
      return { data: results[calls.length - 1] as T };
    },
  });
  const challenge = { challenge_token: 'test-challenge', method: 'backup' as const, code: 'test-code', remember_device: true };
  expect(await operations.completeTwoFactor(challenge)).toEqual({ data: results[0] });
  expect(await operations.sendTwoFactorCode('test-challenge')).toEqual(results[1]);
  expect(await operations.correctRegistrationEmail('original@example.test', 'corrected@example.test', 'test-correction')).toEqual(results[2]);
  expect(calls).toEqual([
    { path: '/users/login/2fa/', payload: challenge },
    { path: '/users/login/2fa/email/', payload: { challenge_token: 'test-challenge' } },
    { path: '/users/change-registration-email/', payload: {
      email: 'original@example.test', new_email: 'corrected@example.test', correction_token: 'test-correction',
    } },
  ]);
});

it('preserves public-auth transport refusal instead of wrapping or retrying it', async () => {
  const refusal = { response: { status: 401, data: { code: 'invalid_two_factor_challenge' } } };
  const calls: string[] = [];
  const operations = createNativeIdentityOperations({
    async post<T>(path: string): Promise<{ data: T }> {
      calls.push(path);
      throw refusal;
    },
  });
  await expect(operations.completeTwoFactor({
    challenge_token: 'expired', method: 'email', code: '000000',
  })).rejects.toBe(refusal);
  expect(calls).toEqual(['/users/login/2fa/']);
});

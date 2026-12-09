import { authDomain } from '@chemisttasker/shared-core';

export function accessDeniedRoute(path: unknown, reason: authDomain.AccessDeniedReason = 'role') {
  return {
    pathname: '/access-denied' as const,
    params: { page: authDomain.accessRequestPath(path) || '', reason },
  };
}

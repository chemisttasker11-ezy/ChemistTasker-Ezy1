import { safeNext } from '@/shared/browser-session';

type AuthStep = '/login' | '/register' | '/otp-verify' | '/password-reset';

// Carry only the explicit, already validated return path between auth pages.
// Tab-local recovery stays in browser-session; email and other form state do
// not travel in these links. The destination still enforces its own access.
export function authStepHref(step: AuthStep, search: string): string {
  const next = safeNext(new URLSearchParams(search).get('next'));
  return next ? `${step}?${new URLSearchParams({ next })}` : step;
}

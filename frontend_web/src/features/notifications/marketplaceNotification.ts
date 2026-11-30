/** Only these persisted marketplace alert destinations may leave the Vite dashboard. */
export function marketplaceAlertPath(actionUrl: unknown, payload?: Record<string, unknown> | null): string | null | undefined {
  const kind = typeof payload?.kind === 'string' ? payload.kind : '';
  const known = ['marketplace_update', 'marketplace_terms_changed', 'marketplace_moderation'].includes(kind);
  if (!known && !kind.startsWith('marketplace_') && payload?.category !== 'marketplace') return undefined;
  if (!known || typeof actionUrl !== 'string' || ![
    '/marketplace', '/marketplace/mine', '/marketplace/exchanges', '/marketplace/transfers',
    '/marketplace/catalogue', '/terms-of-service',
  ].includes(actionUrl)) return null;
  return actionUrl;
}


/** Account notices are read again from the authenticated inbox before navigation. */
export function verifiedAccountAlertPath(actionUrl: unknown, payload?: Record<string, unknown> | null): string | null | undefined {
  if (['platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'invoice_payment_recorded', 'invoice_payment_status_changed'].includes(String(payload?.kind))) return actionUrl === '/dashboard/alerts' ? actionUrl : null;
  if (payload?.kind === 'pill_balance_changed') return actionUrl === '/dashboard/rewards/pills' ? actionUrl : null;
  if (payload?.kind === 'credential_problem') {
    return typeof actionUrl === 'string' && ['/dashboard/alerts', '/dashboard/owner/onboarding',
      '/onboarding/pharmacist?step=basic', '/onboarding/otherstaff?step=regulatory%20docs'].includes(actionUrl) ? actionUrl : null;
  }
  return marketplaceAlertPath(actionUrl, payload);
}

export const verifiedAccountAlertFamily = (payload?: Record<string, unknown> | null): string =>
  ['pill_balance_changed', 'credential_problem', 'platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'invoice_payment_recorded', 'invoice_payment_status_changed'].includes(String(payload?.kind)) ? String(payload?.kind) : 'marketplace';

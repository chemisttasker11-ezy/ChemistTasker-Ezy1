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
  if (String(payload?.kind).startsWith('booking_cancellation') || payload?.kind === 'booking_reliability_warning') {
    if (payload?.kind === 'booking_reliability_warning') return actionUrl === '/dashboard/booking-cancellations/' ? actionUrl : null;
    if (payload?.kind !== 'booking_cancellation_update' || typeof actionUrl !== 'string') return null;
    return /^\/dashboard\/booking-cancellations\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actionUrl) ? actionUrl : null;
  }
  if (['platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'invoice_payment_recorded', 'invoice_payment_status_changed'].includes(String(payload?.kind))) return actionUrl === '/dashboard/alerts' ? actionUrl : null;
  if (payload?.kind === 'pill_balance_changed') return actionUrl === '/dashboard/rewards/pills' ? actionUrl : null;
  if (payload?.kind === 'credential_problem') {
    return typeof actionUrl === 'string' && ['/dashboard/alerts', '/dashboard/owner/onboarding',
      '/onboarding/pharmacist?step=basic', '/onboarding/otherstaff?step=regulatory%20docs'].includes(actionUrl) ? actionUrl : null;
  }
  return marketplaceAlertPath(actionUrl, payload);
}

export const verifiedAccountAlertFamily = (payload?: Record<string, unknown> | null): string =>
  ['booking_cancellation_update', 'booking_reliability_warning', 'pill_balance_changed', 'credential_problem', 'platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'invoice_payment_recorded', 'invoice_payment_status_changed'].includes(String(payload?.kind)) ? String(payload?.kind) : 'marketplace';

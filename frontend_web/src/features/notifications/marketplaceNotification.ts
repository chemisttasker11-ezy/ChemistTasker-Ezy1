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

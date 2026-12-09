const legacyKinds = new Set(['invoice_issue', 'invoice_revision_requested', 'invoice_approved_for_payment']);

function invoiceId(value: unknown): string | null {
  if (!(typeof value === 'number' || typeof value === 'string')) return null;
  const id = String(value);
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
}

/** Map persisted worker-finance alerts onto the issuer's existing invoice workspace. */
export function invoiceAlertDestination(actionUrl: unknown, payload: Record<string, unknown> | null | undefined, role: unknown): string | undefined {
  if (actionUrl !== '/dashboard/invoices' || typeof payload?.kind !== 'string' || !legacyKinds.has(payload.kind)) return undefined;
  const segment = role === 'PHARMACIST' ? 'pharmacist' : role === 'OTHER_STAFF' ? 'otherstaff' : null;
  if (!segment) return '/dashboard/alerts';
  const base = '/dashboard/' + segment + '/invoice';
  const id = invoiceId(payload.finance_invoice_id ?? payload.invoice_id);
  if (!id || (payload.finance_invoice_id != null && payload.invoice_id != null && invoiceId(payload.invoice_id) !== id)) return base;
  return base + '?invoice=' + id;
}

import type { CancellationFilters } from '@chemisttasker/shared-core';

export const caseIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validReferralToken = (value: unknown): value is string => typeof value === 'string'
  && value.length <= 1800 && /^[A-Za-z0-9_.-]+:[A-Za-z0-9]+:[A-Za-z0-9_-]+$/.test(value);
export const positiveId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function cancellationFilters(params: URLSearchParams): CancellationFilters | null {
  const result: CancellationFilters = {};
  for (const key of ['pharmacy_id', 'worker_id', 'shift_id'] as const) {
    const values = params.getAll(key);
    if (!values.length) continue;
    if (values.length !== 1 || !/^[1-9]\d*$/.test(values[0]) || !positiveId(Number(values[0]))) return null;
    result[key] = Number(values[0]);
  }
  const intent = params.getAll('intent');
  if (intent.length) {
    if (intent.length !== 1 || intent[0] !== 'report_no_show' || !result.shift_id) return null;
    result.intent = 'report_no_show';
  }
  return result;
}

export function cancellationBoardPath(filters: CancellationFilters = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (positiveId(value) || (key === 'intent' && value === 'report_no_show')) query.set(key, String(value));
  return `/dashboard/booking-cancellations${query.size ? `?${query}` : ''}`;
}

export function cancellationInvoicePath(id: unknown, workspace: unknown): string | null {
  if (!positiveId(id) || !['issued', 'received'].includes(String(workspace))) return null;
  return `/dashboard/booking-cancellation-invoice?${new URLSearchParams({ invoice: String(id), workspace: String(workspace) })}`;
}

export function replacementReviewPath(value: unknown, shiftId: unknown, pharmacyId: unknown): string | null {
  if (typeof value !== 'string' || !positiveId(shiftId)) return null;
  const manager = /^\/dashboard\/(owner|organization)\/shifts\/([1-9]\d*)$/.exec(value);
  if (manager && Number(manager[2]) === shiftId) return value;
  const admin = /^\/dashboard\/admin\/([1-9]\d*)\/shifts\/([1-9]\d*)$/.exec(value);
  return admin && Number(admin[1]) === pharmacyId && Number(admin[2]) === shiftId ? value : null;
}

export function referralPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/dashboard/booking-cancellation-referral?')) return null;
  const params = new URLSearchParams(value.slice(value.indexOf('?') + 1));
  const tokens = params.getAll('token');
  return tokens.length === 1 && validReferralToken(tokens[0]) && [...params.keys()].every(key => key === 'token')
    ? `/dashboard/booking-cancellation-referral?token=${encodeURIComponent(tokens[0])}` : null;
}

export function workerApplicationPath(role: string, shiftId: unknown): string | null {
  if (!positiveId(shiftId) || !['PHARMACIST', 'OTHER_STAFF'].includes(role)) return null;
  return `/dashboard/${role === 'PHARMACIST' ? 'pharmacist' : 'otherstaff'}/shifts/${shiftId}`;
}

export const appReferralPath = (token: string) => `/mobile-checkout-return?${new URLSearchParams({ path: 'booking-cancellations/referral', token })}`;

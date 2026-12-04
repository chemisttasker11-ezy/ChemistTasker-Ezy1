import type { BookingConfirmationMethod } from '../../types';

const minute = 60_000;
const explicitZone = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/;
const feeFreeMethods = {
  trial: true, own_staff: true, pre_live: true, suspension_repost: true,
  covered_days: true, posting_purchase: true, internal_recruitment: true,
} satisfies Record<BookingConfirmationMethod, true>;
const hasKnownFeeFreeMethod = (method: unknown) =>
  typeof method === 'string' && Object.prototype.hasOwnProperty.call(feeFreeMethods, method);

type BookingOptionDeadline = { payByAt?: string | null; paymentDueAt?: string | null; confirmationMethod?: string | null };
type WorkerDeadline = { status?: string; payByAt?: string | null; paymentDueAt?: string | null; expiresAt?: string | null };
type FeePreviewDeadline = { free: boolean; dueAt?: string | null };

function deadlineTime(payByAt: string | null | undefined): number | null {
  if (typeof payByAt !== 'string') return null;
  const parts = explicitZone.exec(payByAt);
  if (!parts || parts[0] !== payByAt) return null;
  const [, year, month, day, hour, minutes, seconds, offsetHour, offsetMinute] = parts.map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1] ||
      hour > 23 || minutes > 59 || seconds > 59 || offsetHour > 23 || offsetMinute > 59) return null;
  const at = Date.parse(payByAt);
  return Number.isFinite(at) ? at : null;
}

function countdownAt(deadline: number, nowMs: number, kind: 'confirmation' | 'selected-payment' | 'card-or-pills' = 'confirmation'): string | null {
  if (!Number.isFinite(nowMs)) return null;
  const left = deadline - nowMs;
  if (left <= 0) {
    if (kind === 'card-or-pills') return 'The card or Pills payment deadline has passed. Check the booking options.';
    if (kind === 'selected-payment') return 'The payment deadline has passed. Check the booking options.';
    return 'The confirmation deadline has passed. Check the booking status.';
  }
  const action = kind === 'card-or-pills' ? 'pay by card or Pills' : kind === 'selected-payment' ? 'pay' : 'confirm';
  if (left < minute) return `Less than 1 min left to ${action}.`;
  const count = Math.ceil(left / minute);
  const hours = Math.floor(count / 60);
  const mins = count % 60;
  return [hours ? `${hours} hr` : '', mins ? `${mins} min` : '', `left to ${action}.`].filter(Boolean).join(' ');
}

/** Format a saved pay-by for display only. The server still owns confirmation. */
export function paymentCountdown(payByAt: string | null | undefined, nowMs: number): string | null {
  const deadline = deadlineTime(payByAt);
  return deadline === null ? null : countdownAt(deadline, nowMs);
}

/** A paid clock on an unquoted row describes card/Pills only, never booking expiry. */
export function bookingOptionPaymentCountdown(option: BookingOptionDeadline | undefined, nowMs: number): string | null {
  if (option?.paymentDueAt == null || hasKnownFeeFreeMethod(option.confirmationMethod)) return paymentCountdown(option?.payByAt, nowMs);
  const deadline = deadlineTime(option.paymentDueAt);
  return deadline === null ? null : countdownAt(deadline, nowMs, 'card-or-pills');
}

/** A quote's applicable clock wins. Otherwise legacy/known no-fee rows may supply a complete selected minimum. */
export function selectedBookingPaymentCountdown(
  options: readonly (BookingOptionDeadline & { offerId: number })[] | undefined,
  offerIds: readonly number[],
  nowMs: number,
  quote?: FeePreviewDeadline,
): string | null {
  if (!offerIds.length) return null;
  if (quote?.dueAt !== undefined) {
    const deadline = deadlineTime(quote.dueAt);
    return deadline === null ? null : countdownAt(deadline, nowMs, quote.free ? 'confirmation' : 'selected-payment');
  }
  let earliest = Infinity;
  for (const id of offerIds) {
    const option = options?.find(option => option.offerId === id);
    if (option?.paymentDueAt != null && !hasKnownFeeFreeMethod(option.confirmationMethod)) return null;
    const deadline = deadlineTime(option?.payByAt);
    if (deadline === null) return null;
    earliest = Math.min(earliest, deadline);
  }
  const text = countdownAt(earliest, nowMs);
  return text && offerIds.length > 1 ? `Earliest selected deadline: ${text}` : text;
}

/** A worker cannot know if the pharmacy will use a fee-free confirmation path. */
export function offerConfirmationDeadline(offer: WorkerDeadline): string | null | undefined {
  return offer.status === 'ACCEPTED_AWAITING_PAYMENT' && offer.paymentDueAt == null ? offer.payByAt : null;
}

/** Never substitute the initial offer-acceptance expiry for a booking payment deadline. */
export function offerPaymentCountdown(offer: WorkerDeadline, nowMs: number): string | null {
  return paymentCountdown(offerConfirmationDeadline(offer), nowMs);
}

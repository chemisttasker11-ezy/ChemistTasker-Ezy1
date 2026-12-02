const minute = 60_000;
const explicitZone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function deadlineTime(payByAt: string | null | undefined): number | null {
  if (!payByAt || !explicitZone.test(payByAt)) return null;
  const at = Date.parse(payByAt);
  return Number.isFinite(at) ? at : null;
}

function countdownAt(deadline: number, nowMs: number): string | null {
  if (!Number.isFinite(nowMs)) return null;
  const left = deadline - nowMs;
  if (left <= 0) return 'The confirmation deadline has passed. Check the booking status.';
  if (left < minute) return 'Less than 1 min left to confirm.';
  const count = Math.ceil(left / minute);
  const hours = Math.floor(count / 60);
  const mins = count % 60;
  return [hours ? `${hours} hr` : '', mins ? `${mins} min` : '', 'left to confirm.'].filter(Boolean).join(' ');
}

/** Format a saved pay-by for display only. The server still owns confirmation. */
export function paymentCountdown(payByAt: string | null | undefined, nowMs: number): string | null {
  const deadline = deadlineTime(payByAt);
  return deadline === null ? null : countdownAt(deadline, nowMs);
}

/** Only the exact reviewed selection counts. If any timestamp is unknown, omit the summary. */
export function selectedBookingPaymentCountdown(
  options: readonly { offerId: number; payByAt?: string | null }[] | undefined,
  offerIds: readonly number[],
  nowMs: number,
): string | null {
  if (!offerIds.length) return null;
  let earliest = Infinity;
  for (const id of offerIds) {
    const deadline = deadlineTime(options?.find(option => option.offerId === id)?.payByAt);
    if (deadline === null) return null;
    earliest = Math.min(earliest, deadline);
  }
  const text = countdownAt(earliest, nowMs);
  return text && offerIds.length > 1 ? `Earliest selected deadline: ${text}` : text;
}

/** Never substitute the initial offer-acceptance expiry for a booking payment deadline. */
export function offerPaymentCountdown(
  offer: { status?: string; payByAt?: string | null; expiresAt?: string | null },
  nowMs: number,
): string | null {
  return offer.status === 'ACCEPTED_AWAITING_PAYMENT' ? paymentCountdown(offer.payByAt, nowMs) : null;
}

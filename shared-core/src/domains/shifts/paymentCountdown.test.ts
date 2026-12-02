import { describe, expect, it } from 'vitest';
import { offerPaymentCountdown, selectedBookingPaymentCountdown } from './paymentCountdown';

const deadline = '2026-12-02T12:00:00+10:00';
const awaiting = { status: 'ACCEPTED_AWAITING_PAYMENT', payByAt: deadline } as const;
const end = Date.parse(deadline);

describe('offer payment countdown', () => {
  it('uses the server deadline and its offset, with human minute and hour labels', () => {
    expect(offerPaymentCountdown(awaiting, end - (65 * 60_000))).toBe('1 hr 5 min left to confirm.');
    expect(offerPaymentCountdown(awaiting, end - 61_000)).toBe('2 min left to confirm.');
    expect(offerPaymentCountdown(awaiting, end - 1)).toBe('Less than 1 min left to confirm.');
  });

  it('at and beyond the deadline asks the person to check instead of proclaiming payment failed', () => {
    const text = 'The confirmation deadline has passed. Check the booking status.';
    expect(offerPaymentCountdown(awaiting, end)).toBe(text);
    expect(offerPaymentCountdown(awaiting, end + 1000)).toBe(text);
  });

  it('never treats a pending offer expiry or a confirmed offer as a payment countdown', () => {
    expect(offerPaymentCountdown({ ...awaiting, status: 'PENDING' }, end - 1000)).toBeNull();
    expect(offerPaymentCountdown({ ...awaiting, status: 'ACCEPTED' }, end - 1000)).toBeNull();
    expect(offerPaymentCountdown({ status: 'ACCEPTED_AWAITING_PAYMENT', expiresAt: deadline }, end - 1000)).toBeNull();
  });

  it('does not guess from missing, invalid or timezone-free timestamps or an invalid clock', () => {
    for (const payByAt of [null, '', 'not a date', '2026-12-02T12:00:00']) {
      expect(offerPaymentCountdown({ ...awaiting, payByAt }, end - 1000)).toBeNull();
    }
    expect(offerPaymentCountdown(awaiting, Number.NaN)).toBeNull();
  });
});

it('uses the earliest deadline of the current exact selection, not other visible offers', () => {
  const options = [
    { offerId: 1, payByAt: deadline },
    { offerId: 2, payByAt: '2026-12-02T12:05:00+10:00' },
    { offerId: 3, payByAt: '2026-12-02T11:55:00+10:00' },
    { offerId: 4, payByAt: null },
  ];
  const now = end - 8 * 60_000;
  expect(selectedBookingPaymentCountdown(options, [2, 1], now)).toBe('Earliest selected deadline: 8 min left to confirm.');
  expect(selectedBookingPaymentCountdown(options, [2], now)).toBe('13 min left to confirm.');
  expect(selectedBookingPaymentCountdown(options, [2, 4], now)).toBeNull();
  expect(selectedBookingPaymentCountdown(options, [9], now)).toBeNull();
  expect(selectedBookingPaymentCountdown(undefined, [1], now)).toBeNull();
  expect(selectedBookingPaymentCountdown(options, [], now)).toBeNull();
});

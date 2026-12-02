import { describe, expect, it } from 'vitest';
import { bookingOptionPaymentCountdown, offerConfirmationDeadline, offerPaymentCountdown, selectedBookingPaymentCountdown } from './paymentCountdown';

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

it('manager sees only a tender-qualified deadline on an unquoted modern row; worker stays neutral', () => {
  const now = end - 30 * 60_000;
  const paid = '2026-12-02T11:45:00+10:00';
  const option = { payByAt: deadline, paymentDueAt: paid };
  expect(bookingOptionPaymentCountdown(option, now)).toBe('15 min left to pay by card or Pills.');
  expect(bookingOptionPaymentCountdown(option, end)).toBe('The card or Pills payment deadline has passed. Check the booking options.');
  expect(bookingOptionPaymentCountdown({ ...option, confirmationMethod: 'trial' }, now)).toBe('30 min left to confirm.');
  expect(bookingOptionPaymentCountdown({ ...option, paymentDueAt: '2026-12-02T11:45:00' }, now)).toBeNull();
  expect(bookingOptionPaymentCountdown({ ...option, paymentDueAt: null }, now)).toBe('30 min left to confirm.');
  expect(offerConfirmationDeadline({ ...awaiting, paymentDueAt: paid })).toBeNull();
  expect(offerPaymentCountdown({ ...awaiting, paymentDueAt: paid }, end)).toBeNull();
  expect(offerPaymentCountdown({ ...awaiting, paymentDueAt: null }, now)).toBe('30 min left to confirm.');
});

it('prefers the exact method-specific quote and never falls back on an explicit missing or unusable due date', () => {
  const now = end - 30 * 60_000;
  const paid = '2026-12-02T11:45:00+10:00';
  const options = [{ offerId: 1, payByAt: deadline, paymentDueAt: paid }];
  expect(selectedBookingPaymentCountdown(options, [1], now)).toBeNull();
  expect(selectedBookingPaymentCountdown(options, [1], now, { free: false, dueAt: paid })).toBe('15 min left to pay.');
  expect(selectedBookingPaymentCountdown(undefined, [1], now, { free: true, dueAt: deadline })).toBe('30 min left to confirm.');
  expect(selectedBookingPaymentCountdown(options, [1], end, { free: false, dueAt: paid })).toBe('The payment deadline has passed. Check the booking options.');
  expect(selectedBookingPaymentCountdown(options, [1], now, { free: true, dueAt: null })).toBeNull();
  expect(selectedBookingPaymentCountdown(options, [1], now, { free: false, dueAt: 'bad' })).toBeNull();
  expect(selectedBookingPaymentCountdown(options, [1], now, { free: false })).toBeNull();
  expect(selectedBookingPaymentCountdown([{ offerId: 1, payByAt: deadline }], [1], now, { free: false })).toBe('30 min left to confirm.');
  expect(selectedBookingPaymentCountdown(options, [], now, { free: false, dueAt: paid })).toBeNull();
});

it('rejects impossible calendar and clock values rather than normalizing a supplied modern due date', () => {
  const now = end - 30 * 60_000;
  for (const invalid of [
    '2026-02-30T12:00:00+10:00', '1900-02-29T00:00:00Z', '2026-04-31T12:00:00Z',
    '2026-12-02T24:00:00+10:00', '2026-12-02T12:60:00+10:00', '2026-12-02T12:00:60+10:00',
    '2026-12-02T12:00:00+24:00', '2026-12-02T12:00:00-03:60',
  ]) {
    expect(bookingOptionPaymentCountdown({ payByAt: deadline, paymentDueAt: invalid }, now)).toBeNull();
    expect(selectedBookingPaymentCountdown([{ offerId: 1, payByAt: deadline }], [1], now, { free: false, dueAt: invalid })).toBeNull();
  }
  const valid = '2000-02-29T21:00:00.125456-03:30';
  const minuteBefore = Date.parse(valid) - 60_000;
  expect(bookingOptionPaymentCountdown({ paymentDueAt: valid }, minuteBefore)).toBe('1 min left to pay by card or Pills.');
  expect(selectedBookingPaymentCountdown(undefined, [1], minuteBefore, { free: false, dueAt: valid })).toBe('1 min left to pay.');
});

it('unrecognized confirmation methods do not turn a modern row into a fee-free confirmation clock', () => {
  const now = end - 30 * 60_000;
  const option = { offerId: 1, payByAt: deadline, paymentDueAt: '2026-12-02T11:45:00+10:00' };
  for (const confirmationMethod of ['unrecognized', '', 'toString', '__proto__']) {
    const unknown = { ...option, confirmationMethod };
    expect(bookingOptionPaymentCountdown(unknown, now)).toBe('15 min left to pay by card or Pills.');
    expect(selectedBookingPaymentCountdown([unknown], [1], now)).toBeNull();
  }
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

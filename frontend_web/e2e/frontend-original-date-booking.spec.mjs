import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const start = '/dashboard/owner/shift-center/active?workspace=internal&pharmacy_id=101';
const chargePath = '/api/v1/billing/charge-fulfillment/51/';
const syntheticCheckout = 'https://booking-checkout.example.test/original-dates';
const slots = [
  { id: 61, date: '2026-12-09', start_time: '08:00:00', end_time: '12:00:00' },
  { id: 62, date: '2026-12-10', start_time: '08:00:00', end_time: '12:00:00' },
];
const original = slots.map(({ id, ...slot }, index) => ({
  ...slot, slot_id: id, occurrence_id: `${id}:${slot.date}`, agreed_rate: ['72.50', '84.00'][index],
}));
const accepted = {
  offer_id: 91, slot_id: 61, candidate_name: 'Fixture Worker', occurrences: original,
  confirmation_method: null, cancellation_agreement_review_required: true,
  payment_due_at: '2026-12-08T23:00:00Z',
  reduced_date_proposal: {
    version: 'fixture-pending-reduction', occurrence_ids: [original[1].occurrence_id],
    occurrences: [{ slot_id: 62, date: original[1].date, start_time: '09:00:00', end_time: '12:00:00' }],
    expires_at: '2026-12-08T23:00:00Z',
  },
};
const shift = {
  id: 51, pharmacy: 101, pharmacy_detail: { id: 101, name: 'Fixture Pharmacy', timezone: 'Australia/Brisbane' },
  role_needed: 'PHARMACIST', employment_type: 'LOCUM', visibility: 'PLATFORM', allowed_escalation_levels: ['PLATFORM'],
  single_user_only: true, payment_status: 'PENDING', slots, payment_options: [accepted],
};
const selection = { offer_ids: [91], occurrence_ids: { 91: original.map(row => row.occurrence_id) } };
const feeToken = 'fixture-booking-fee-review';
const cancellationToken = 'fixture-worker-cancellation-review';

test('one phone-sized review books both original dates during a pending reduction with distinct signed proofs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-04T05:00:00Z'));
  const previews = [], checkoutAttempts = [], checkoutNavigations = [];
  let releaseCheckout;
  const heldCheckout = new Promise(resolve => { releaseCheckout = resolve; });
  await installApiFixture(page, roleUsers.owner, async (route, { path, method }) => {
    if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, [shift.pharmacy_detail]);
    if (method === 'GET' && path.endsWith('/shifts/active/')) return json(route, [shift]);
    if (path.endsWith('/shifts/counter-offers-batch/')) return json(route, { 51: [] });
    if (path === `${chargePath}preview/`) {
      previews.push({ method, body: route.request().postDataJSON() });
      return json(route, {
        free: false, currency: 'AUD', amount_cents: 5000, confirmation_method: null,
        due_at: accepted.payment_due_at,
        booking_agreement: { token: feeToken, documents: {
          booking_payment: { version: 'fixture-fee-v1', text: 'Fixture platform fee terms.' },
          cancellation: { version: 'fixture-terms-v1', text: 'Fixture cancellation terms.' },
        } },
        cancellation_agreement: { status: 'ready', token: cancellationToken, policy: {
          policy_version: 'fixture-worker-pay-v1', notice_bands: [
            { minimum_notice_hours: 72, percent: 0 }, { minimum_notice_hours: 24, percent: 10 },
          ], before_start_percent: 15, at_or_after_start_percent: 20,
        } },
      });
    }
    if (path === chargePath) {
      checkoutAttempts.push({ method, body: route.request().postDataJSON() });
      await heldCheckout;
      return json(route, { url: syntheticCheckout, checkout_id: 'fixture-checkout-attempt' });
    }
  });
  await page.route(url => !['127.0.0.1', 'localhost', 'booking-checkout.example.test'].includes(url.hostname), route => route.abort());
  await page.route(syntheticCheckout, async route => {
    checkoutNavigations.push(route.request().method());
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Fixture checkout only</h1>' });
  });

  await page.goto(start);
  await page.getByRole('button', { name: 'Manage candidates', exact: true }).click();
  const book = page.getByRole('button', { name: 'Book original dates by card', exact: true });
  await expect(book).toBeVisible();
  expect(checkoutAttempts).toEqual([]);
  await book.click();
  const review = page.getByRole('dialog', { name: 'Review the platform fee' });
  await expect(review.getByText('Fixture Worker · Original accepted dates', { exact: true })).toBeVisible();
  await expect(review.getByText(/09 Dec 2026.*08:00 - 12:00.*72\.50 AUD/)).toBeVisible();
  await expect(review.getByText(/10 Dec 2026.*08:00 - 12:00.*84\.00 AUD/)).toBeVisible();
  const details = review.getByRole('region', { name: 'Review details' });
  await expect(details).toHaveAttribute('tabindex', '0');
  await expect(details.getByRole('heading', { name: 'ChemistTasker platform fee: AUD $50.00' })).toBeVisible();
  await expect(review.getByText('Proposed schedule (not applied)', { exact: true })).toBeVisible();
  await expect(review.getByText(/10 Dec 2026.*09:00 - 12:00/)).toBeVisible();
  await expect(review.getByText('Fixture platform fee terms.')).toBeVisible();
  await expect(review.getByText('Fixture cancellation terms.')).toBeVisible();
  expect(previews).toEqual([{ method: 'POST', body: selection }]);
  const acknowledgement = review.getByRole('checkbox');
  const continueToPayment = review.getByRole('button', { name: 'Continue to payment', exact: true });
  await expect(acknowledgement).toHaveCount(1);
  await expect(acknowledgement).not.toBeChecked();
  await expect(continueToPayment).toBeDisabled();
  expect(checkoutAttempts).toEqual([]);
  await acknowledgement.check();
  await expect(continueToPayment).toBeEnabled();
  try {
    await continueToPayment.click();
    await expect(review.getByRole('button', { name: 'Confirming…', exact: true })).toBeDisabled();
    await page.keyboard.press('Enter');
    await expect.poll(() => checkoutAttempts.length).toBe(1);
    expect(checkoutNavigations).toEqual([]);
  } finally { releaseCheckout(); }
  await expect(page.getByRole('heading', { name: 'Fixture checkout only' })).toBeVisible();
  expect(checkoutNavigations).toEqual(['GET']);
  expect(checkoutAttempts).toEqual([{ method: 'POST', body: {
    ...selection,
    quoted_amount_cents: 5000,
    accept_booking_agreement: true, booking_agreement_token: feeToken,
    cancellation_policy_accepted: true, cancellation_agreement_token: cancellationToken,
  } }]);
});

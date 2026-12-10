import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

const worker = { ...roleUsers.pharmacist, memberships: [], verified: true };
const shift = {
  id: 901, role_needed: 'PHARMACIST', visibility: 'PLATFORM', employment_type: 'LOCUM',
  published_rates_visible: false,
  pharmacy_detail: { id: 900, name: 'Synthetic Calendar Pharmacy' },
  slots: [{ id: 902, date: '2027-01-15', start_time: '09:00:00', end_time: '15:00:00', is_recurring: true }],
};
const terms = { acceptance_required: false, terms_version: 'synthetic-dated-v1' };
const dated = (id, day, start = '09:00:00', end = '15:00:00') => ({
  id, status: 'PENDING', shift: shift.id, slot: 902, user: worker.id, shift_detail: shift,
  offered_slot_date: `2027-01-${day}`, offered_start_time: start, offered_end_time: end,
  offered_rate: '83.00', engagement_terms_preview: terms,
});

async function openOffers(page, handler) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('ct-theme-mode', 'dark'));
  await page.route(url => !['localhost', '127.0.0.1'].includes(url.hostname), route => route.abort());
  const fallback = reviewApi();
  await installApiFixture(page, worker, async (route, ctx) => {
    if (ctx.path.endsWith('/public-shifts/')) return json(route, { results: [shift], count: 1, next: null, previous: null });
    return (await handler(route, ctx)) ?? fallback(route, ctx);
  });
  await page.goto('/dashboard/pharmacist/shifts/public?workspace=platform');
  await page.getByRole('tablist', { name: 'Shift lists' }).getByRole('tab', { name: 'Offers', exact: true }).press('Enter');
  await expect(page.getByRole('region', { name: 'Offers for specific dates' })).toBeVisible();
  return page.getByRole('region', { name: 'Offers for specific dates' });
}

test('a missing date refreshes read-only; changed time and private setup each offer their own recovery', async ({ page }) => {
  const pendingReads = [], mutations = [];
  let incomplete = true, changed = false, blocked = false;
  const offers = await openOffers(page, (route, { path, method, url }) => {
    if (method === 'GET' && path.endsWith('/shift-offers/')) {
      if (url.searchParams.get('status') !== 'PENDING') return json(route, []);
      pendingReads.push(path);
      return json(route, [dated(401, '15', incomplete ? null : changed ? '11:00:00' : '09:00:00'), dated(402, '22')]);
    }
    if (method === 'GET' && path.endsWith('/shift-offers/401/')) {
      if (!changed) changed = true;
      return json(route, { ...dated(401, '15', '11:00:00'), engagement_terms_preview: { ...terms, blocked } });
    }
    if (method !== 'GET' && path.includes('/shift-offers/')) {
      mutations.push(path);
      return json(route, { detail: 'Not a synthetic write path' }, 405);
    }
  });
  const incompleteCard = offers.getByRole('article').filter({ hasText: 'Date or time unavailable' });
  await expect(incompleteCard.getByRole('button', { name: 'Refresh offers', exact: true })).toBeVisible();
  await expect(incompleteCard.getByRole('button', { name: /Confirm|Decline/ })).toHaveCount(0);
  incomplete = false;
  await incompleteCard.getByRole('button', { name: 'Refresh offers', exact: true }).press('Enter');
  const originalDate = offers.getByRole('button', { name: /Accept offer for .*15 Jan 2027, 09:00/ });
  await expect(originalDate).toBeVisible();
  expect(pendingReads).toHaveLength(2);
  expect(mutations).toEqual([]);

  await originalDate.press('Enter');
  const changedOffer = page.getByRole('alert').filter({ hasText: 'Nothing was accepted. Check the latest details' });
  await expect(changedOffer).toBeFocused();
  await expect(changedOffer.getByRole('button', { name: 'Refresh offers', exact: true })).toBeVisible();
  const updated = offers.getByRole('button', { name: /Accept offer for .*15 Jan 2027, 11:00/ });
  await expect(updated).toBeVisible();
  await expect(originalDate).toHaveCount(0);
  expect(mutations).toEqual([]);

  blocked = true;
  await updated.press('Enter');
  const setup = page.getByRole('alert').filter({ hasText: 'Complete your private payment details' });
  await expect(setup).toBeFocused();
  await expect(setup.getByRole('button', { name: 'Refresh offers' })).toHaveCount(0);
  await setup.getByRole('button', { name: 'Open private profile' }).press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/onboarding\?step=payment/);
  expect(mutations).toEqual([]);
});

test('an expired offer cannot be accepted; overlap acceptance and overnight decline target only their own date', async ({ page }) => {
  const first = dated(401, '15');
  const overlap = dated(402, '22');
  const overnight = dated(403, '29', '22:00:00', '06:00:00');
  const mutations = [];
  const reads = [];
  let expired = false, nightStart = '22:00:00';
  const list = () => [first, overlap, { ...overnight, offered_start_time: nightStart }].filter(item =>
    !(item.id === 401 && expired) && !mutations.some(write => write.id === item.id));
  const offers = await openOffers(page, (route, { path, method, url }) => {
    if (method === 'GET' && path.endsWith('/shift-offers/')) {
      const status = url.searchParams.get('status');
      if (status === 'ACCEPTED_AWAITING_PAYMENT' && mutations.some(write => write.id === 402 && write.action === 'accept')) {
        return json(route, [{ ...overlap, status }]);
      }
      return json(route, status === 'PENDING' ? list() : []);
    }
    const match = path.match(/\/shift-offers\/(\d+)\/(?:(accept|decline)\/)?$/);
    if (!match) return;
    const id = Number(match[1]);
    if (method === 'GET') {
      reads.push(id);
      if (id === 401) { expired = true; return json(route, { detail: 'Unavailable' }, 410); }
      if (id === 402) return json(route, { ...overlap, engagement_terms_preview: { ...terms, schedule_overlap_warning: true } });
      if (id === 403 && nightStart === '22:00:00') nightStart = '23:00:00';
      return json(route, { ...overnight, offered_start_time: nightStart });
    }
    mutations.push({ id, action: match[2], body: route.request().postDataJSON() });
    return json(route, { status: match[2] === 'accept' ? 'ACCEPTED_AWAITING_PAYMENT' : 'DECLINED' });
  });

  await offers.getByRole('button', { name: /Accept offer for .*15 Jan/ }).press('Enter');
  const unavailable = page.getByRole('alert').filter({ hasText: 'This offer is no longer available' });
  await expect(unavailable).toBeVisible();
  await unavailable.getByRole('button', { name: 'Refresh offers', exact: true }).press('Enter');
  await expect(offers.getByRole('button', { name: /Accept offer for .*15 Jan/ })).toHaveCount(0);
  expect(mutations).toEqual([]);

  await offers.getByRole('button', { name: /Accept offer for .*22 Jan/ }).press('Enter');
  const review = page.getByRole('dialog', { name: 'Review shift engagement terms' });
  await expect(review.getByRole('alert')).toContainText('without reserving the shift');
  expect(mutations).toEqual([]);
  await review.getByRole('button', { name: 'Accept offer', exact: true }).press('Enter');
  await expect(review).toHaveCount(0);
  expect(mutations).toEqual([{ id: 402, action: 'accept', body: {
    engagement_terms_accepted: false, independent_contractor_status_confirmed: false, terms_version: terms.terms_version,
  } }]);

  const awaiting = page.getByRole('region', { name: 'Offers awaiting confirmation' });
  await expect(awaiting.getByText(/Offer #402/)).toBeVisible();
  await expect(awaiting.getByText('The pharmacy still needs to confirm the booking.', { exact: true })).toBeVisible();
  await expect(offers.getByRole('button', { name: /Accept offer for .*22 Jan/ })).toHaveCount(0);

  const declineDate = offers.getByRole('button', { name: /Decline offer for .*29 Jan 2027, 22:00/ });
  await declineDate.press('Enter');
  const decline = page.getByRole('dialog', { name: 'Decline this offer?' });
  await expect(decline.getByText(/ends next day/)).toBeVisible();
  await decline.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
  expect(mutations).toHaveLength(1);
  await declineDate.press('Enter');
  await decline.getByRole('button', { name: 'Decline offer', exact: true }).press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'Nothing was declined' })).toBeVisible();
  expect(mutations).toHaveLength(1);

  await offers.getByRole('button', { name: /Decline offer for .*29 Jan 2027, 23:00/ }).press('Enter');
  await decline.getByRole('button', { name: 'Decline offer', exact: true }).press('Enter');
  await expect.poll(() => mutations.map(({ id, action }) => ({ id, action })))
    .toEqual([{ id: 402, action: 'accept' }, { id: 403, action: 'decline' }]);
  await expect(decline).toHaveCount(0);
  await expect(page.getByText('You have no offers to respond to.', { exact: true })).toBeVisible();
  await expect(offers).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Browse shifts', exact: true })).toBeVisible();
  expect(reads).toEqual([401, 402, 402, 403, 403]);
  await expect(page.getByText('$83.00', { exact: false })).toHaveCount(0);
});

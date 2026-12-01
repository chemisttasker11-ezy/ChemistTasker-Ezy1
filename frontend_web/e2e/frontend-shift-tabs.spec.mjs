import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

// Both shift boards share the same five-tab control; at 390px each tab must remain legible.
for (const area of ['public', 'community']) {
  test(`${area} shift list tabs fit without overlap on narrow phones`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 960 });
    await installApiFixture(page, roleUsers.pharmacist, reviewApi());
    await page.goto(`/dashboard/pharmacist/shifts/${area}`);
    const tabs = page.getByRole('tablist', { name: 'Shift lists' }).getByRole('tab');
    await expect(tabs).toHaveCount(5);
    const rectangles = await tabs.evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom,
        scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
    }));
    for (const tab of rectangles) {
      expect(tab.scrollWidth, 'Tab text must fit in the cell').toBeLessThanOrEqual(tab.clientWidth + 1);
    }
    for (let i = 0; i < rectangles.length; i++) for (let j = i + 1; j < rectangles.length; j++) {
      const a = rectangles[i], b = rectangles[j];
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      expect(overlapX <= 0 || overlapY <= 0, 'Five navigation tabs must not overlap').toBe(true);
    }
  });
}


test('public worker reviews a newly detected overlap before accepting without a reservation', async ({ page }) => {
  const trace = [];
  const terms = { acceptance_required: false, terms_version: 'test-exact-offer-review' };
  const offer = {
    id: 401, status: 'PENDING', shift: 901, slot: 902,
    shift_detail: {
      id: 901, role_needed: 'PHARMACIST', visibility: 'PLATFORM', employment_type: 'LOCUM',
      pharmacy_detail: { id: 900, name: 'Fictional Offer Pharmacy' },
      slots: [{ id: 902, date: '2027-01-15', start_time: '09:00:00', end_time: '15:00:00', rate: '65.00' }],
    },
  };
  const fallback = reviewApi();
  await installApiFixture(page, roleUsers.pharmacist, async (route, ctx) => {
    const { path, method, url } = ctx;
    if (method === 'GET' && path.endsWith('/shift-offers/')) {
      return json(route, url.searchParams.get('status') === 'PENDING' && !trace.some(item => item.accept)
        ? [{ ...offer, engagement_terms_preview: terms }] : []);
    }
    if (method === 'GET' && path.endsWith('/shift-offers/401/')) {
      trace.push({ review: url.searchParams.get('status') });
      return json(route, { ...offer, engagement_terms_preview: { ...terms, schedule_overlap_warning: true } });
    }
    if (method === 'POST' && path.endsWith('/shift-offers/401/accept/')) {
      trace.push({ accept: route.request().postDataJSON() });
      return json(route, { status: 'ACCEPTED_AWAITING_PAYMENT' });
    }
    return fallback(route, ctx);
  });
  await page.goto('/dashboard/pharmacist/shifts/public');
  await page.getByRole('tablist', { name: 'Shift lists' }).getByRole('tab', { name: 'Offers' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Review shift engagement terms' });
  await expect(dialog.getByRole('alert')).toContainText('accept the offer without reserving the shift');
  expect(trace).toEqual([{ review: 'PENDING' }]);
  await dialog.getByRole('button', { name: 'Accept offer', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(trace).toEqual([{ review: 'PENDING' }, { accept: {
    engagement_terms_accepted: false, independent_contractor_status_confirmed: false,
    terms_version: 'test-exact-offer-review',
  } }]);
});

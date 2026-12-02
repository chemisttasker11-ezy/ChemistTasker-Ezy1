import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

const caseId = '5b79f010-963d-4baa-a56c-af1470622e8c';
const workerResults = [
  { key: 'offer:1', outcome: 'offer_expired', state: null, work_dates: ['2026-10-21'], pharmacy_name: null, worker_name: null, case_id: null },
  { key: 'case:1', outcome: 'no_show_reviewed', state: 'resolved', work_dates: ['2026-10-23'], pharmacy_name: 'Smoke Pharmacy', worker_name: null, case_id: caseId },
];

async function mountHistory(page, user, results) {
  const reads = [];
  const extra = reviewApi();
  await installApiFixture(page, user, (route, request) => {
    if (request.path !== '/api/v1/booking-history-outcomes/') return extra(route, request);
    reads.push({ method: request.method, query: Object.fromEntries(request.url.searchParams) });
    return json(route, { next: null, results });
  });
  return reads;
}

for (const width of [390, 1440]) {
  test(`worker explicitly opens read-only outcomes from ordinary History at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 960 });
    const reads = await mountHistory(page, roleUsers.pharmacist, workerResults);
    await page.goto('/dashboard/pharmacist/shifts/history');
    const panel = page.getByRole('region', { name: 'Booking outcomes' });
    const open = panel.getByRole('button', { name: 'Show my booking outcomes' });
    await expect(open).toBeVisible();
    expect(reads).toEqual([]);
    await open.click();
    await expect(panel.getByRole('heading', { name: 'Offer expired · No booking confirmed' })).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'No-show report reviewed' })).toBeVisible();
    await expect(panel.getByRole('link', { name: 'View case details' }))
      .toHaveAttribute('href', `/dashboard/booking-cancellations/${caseId}`);
    await expect(panel.getByText(/Invoice|Rate pharmacy|Copy shift/)).toHaveCount(0);
    expect(reads).toEqual([{ method: 'GET', query: { side: 'worker' } }]);
  });
}

test('manager History lists outcomes only for the selected pharmacy', async ({ page }) => {
  const reads = await mountHistory(page, roleUsers.owner, []);
  await page.goto('/dashboard/owner/shifts/history?workspace=internal&pharmacy_id=101');
  await expect(page.getByRole('region', { name: 'Booking outcomes' }).getByText('No booking outcomes yet')).toBeVisible();
  expect(reads).toEqual([{ method: 'GET', query: { side: 'pharmacy', pharmacy_id: '101' } }]);
});

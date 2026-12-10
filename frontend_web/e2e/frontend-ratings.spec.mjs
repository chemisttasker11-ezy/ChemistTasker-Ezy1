import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const receipt = (id, comment, extra = {}) => ({ target_type: 'worker', target_id: id, count: 2, next: null, previous: null,
  summary: { average: 4.5, count: 2, would_work_again_yes: 3, would_work_again_no: 1 },
  results: [{ id: 31, direction: 'OWNER_TO_WORKER', stars: 4, comment, rater_user_id: 1, ratee_user_id: id,
    created_at: '2026-11-25T02:00:00Z', updated_at: '2026-11-30T02:00:00Z' }], ...extra });

test('rating alert opens current-account receipts with server pagination and a retryable page failure', async ({ page }) => {
  const calls = [], read = [];
  let retry = false;
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method, url }) => {
    if (path.endsWith('/alerts/')) return json(route, { results: [{ id: 81, title: 'Rating updated', body: 'Open your received feedback.', read_at: null, created_at: '2026-11-30T02:00:00Z', action_url: '/dashboard/ratings', payload: { kind: 'rating_updated' } }], count: 1, next: null });
    if (path.endsWith('/alert-preferences/')) return json(route, { categories: {}, mandatory: [] });
    if (path.endsWith('/alerts/mark-read/') && method === 'POST') { read.push(route.request().postDataJSON()); return json(route, { marked: 1, unread: 0 }); }
    if (path.endsWith('/ratings/received/')) {
      calls.push(url.search);
      if (url.searchParams.get('page') === '2') return retry
        ? json(route, receipt(4, 'Earlier completed-shift review', { previous: '/api/v1/ratings/received/?page=1' }))
        : json(route, { detail: 'Internal diagnostic must stay hidden' }, 503);
      return json(route, receipt(4, 'Updated professional feedback', { next: '/api/v1/ratings/received/?page=2' }));
    }
  });
  await page.goto('/dashboard/alerts');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'My ratings received' })).toBeVisible();
  await expect(page.getByText('Updated professional feedback', { exact: true })).toBeVisible();
  await expect(page.getByText('4.5 out of 5', { exact: true })).toBeVisible();
  await expect(page.getByText('Would work together again: 3 yes · 1 no', { exact: true })).toBeVisible();
  await expect.poll(() => read.length).toBe(1);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Ratings could not be loaded. Please try again.')).toBeVisible();
  await expect(page.getByText('Updated professional feedback', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Internal diagnostic must stay hidden')).toHaveCount(0);
  retry = true;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText('Earlier completed-shift review', { exact: true })).toBeVisible();
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
  expect(calls.every(query => !query.includes('target_id') && !query.includes('pharmacy_id'))).toBe(true);
  expect(calls.filter(query => query.includes('page=2'))).toHaveLength(2);
});

test('current pharmacy authority is rechecked and withdrawn access clears existing feedback', async ({ page }) => {
  let denied = false;
  await installApiFixture(page, roleUsers.owner, async (route, { path, url }) => {
    if (path.endsWith('/ratings/received/')) {
      expect(url.searchParams.get('pharmacy_id')).toBe('101');
      return denied ? json(route, { detail: 'You cannot view this pharmacy rating inbox.' }, 403)
        : json(route, receipt(101, 'Private pharmacy feedback', { target_type: 'pharmacy' }));
    }
  });
  await page.goto('/dashboard/ratings?pharmacy_id=101');
  await expect(page.getByRole('heading', { name: 'Pharmacy ratings received' })).toBeVisible();
  await expect(page.getByText('Private pharmacy feedback', { exact: true })).toBeVisible();
  denied = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await expect(page.getByText('Private pharmacy feedback', { exact: true })).toHaveCount(0);
  await expect(page.getByText('4.5 out of 5', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Your account cannot view this pharmacy rating inbox. If you think this is a mistake, contact the pharmacy’s owner or admin.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Request access|Contact support/ })).toHaveCount(0);
});

test('invalid pharmacy scope never requests feedback', async ({ page }) => {
  const calls = [];
  await installApiFixture(page, roleUsers.owner, async (route, { path, url }) => {
    if (path.endsWith('/ratings/received/')) { calls.push(url.search); return json(route, receipt(101, 'Must not load')); }
  });
  for (const query of ['pharmacy_id=0', 'pharmacy_id=01', 'pharmacy_id=1&pharmacy_id=2', 'pharmacy_id=9007199254740992']) {
    await page.goto('/dashboard/ratings?' + query);
    await expect(page.getByText('Choose a valid pharmacy rating inbox.')).toBeVisible();
  }
  expect(calls).toEqual([]);
});

test('late previous-pharmacy response cannot restore the former receipt after a scope change', async ({ page }) => {
  let release, oldRequested = false;
  const held = new Promise(resolve => { release = resolve; });
  await installApiFixture(page, roleUsers.owner, async (route, { path, url }) => {
    if (path.endsWith('/ratings/received/')) {
      const id = Number(url.searchParams.get('pharmacy_id'));
      if (id === 101) { oldRequested = true; await held; }
      return json(route, receipt(id, id === 101 ? 'Former pharmacy private feedback' : 'Current pharmacy feedback', { target_type: 'pharmacy' }));
    }
  });
  await page.goto('/dashboard/ratings?pharmacy_id=101');
  await expect.poll(() => oldRequested).toBe(true);
  await page.evaluate(() => { history.pushState({}, '', '/dashboard/ratings?pharmacy_id=102'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByText('Current pharmacy feedback', { exact: true })).toBeVisible();
  release();
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('Former pharmacy private feedback', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Current pharmacy feedback', { exact: true })).toBeVisible();
});

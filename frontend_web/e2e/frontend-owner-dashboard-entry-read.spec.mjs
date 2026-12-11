import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const path = '/dashboard/owner';
const endpoint = '/api/v1/dashboard/owner/';
const scope = '?workspace=internal&pharmacy_id=101';
const site = { id: 101, name: 'Smoke Pharmacy', suburb: 'Broadbeach' };
const overview = {
  shift_summary: { open_count: 7, upcoming_confirmed_count: 4 },
  workspace_upcoming_stats: { today: 2, week: 5, month: 9 },
  invoice_summary: { unpaid_count: 3, unpaid_total: '$210.00' },
  shifts: [],
  activity: [],
};
test.use({ viewport: { width: 390, height: 930 }, reducedMotion: 'reduce' });

test('bare Owner dashboard safely retries staffing figures in the same selected pharmacy', async ({ page, baseURL }) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Owner dashboard fixture requires loopback.');
  const reads = []; const writes = [];
  let retryPressed = false;
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
  await installApiFixture(page, roleUsers.owner, async (route, request) => {
    const { path, method, url } = request;
    if (method === 'POST' && path === '/api/v1/users/token/refresh/') return undefined;
    if (method !== 'GET') {
      if (!/\/users\/(?:csrf|ws-ticket)\/$/.test(path)) writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/users/ws-ticket/') return json(route, {}, 403);
    if (path === '/api/v1/pharmacies/') return json(route, [site]);
    if (path === '/api/v1/pill-rewards/balance/') return json(route, { balance: 20 });
    if (path === endpoint) {
      reads.push([method, path, url.search]);
      if (!retryPressed) {
        await hold;
        return json(route, { detail: 'Owner fixture diagnostic' }, 503);
      }
      return json(route, overview);
    }
    return undefined;
  });
  await page.route(url => url.origin !== origin.origin, route => route.abort('blockedbyclient'));
  await page.goto(path + scope);
  const main = page.getByRole('main');
  const heading = main.getByRole('heading', { name: 'Pharmacy operations', exact: true });
  try {
    await expect(heading).toBeVisible();
    await expect(main.getByText('Checking your overview…')).toBeAttached();
    await expect(main.getByRole('button', { name: 'Post a shift', exact: true })).toBeVisible();
    await expect(main.getByText('No upcoming shifts in this view.')).toHaveCount(0);
    expect(await heading.evaluate(el => getComputedStyle(el.closest('h1').parentElement.parentElement).backgroundImage)).toContain('linear-gradient');
  } finally {
    release();
  }
  const failure = main.getByRole('alert').filter({ hasText: 'Couldn’t load your staffing and invoice figures.' });
  await expect(failure).toBeVisible();
  await expect(main.getByText('Owner fixture diagnostic')).toHaveCount(0);
  await expect(main.getByText('Activity could not be loaded.')).toBeVisible();
  await expect(main.getByText('No upcoming shifts in this view.')).toHaveCount(0);
  const reload = failure.getByRole('button', { name: 'Reload overview' });
  await reload.focus();
  const beforeRetry = reads.slice();
  retryPressed = true;
  await reload.press('Enter');
  await expect(heading).toBeFocused();
  // The roster outlook also names the site; the selected-pharmacy check is the page header.
  await expect(main.locator('header').filter({ hasText: 'Pharmacy operations' }).getByText('Smoke Pharmacy', { exact: true })).toBeVisible();
  await expect(main.getByText('No upcoming shifts in this view.')).toBeVisible();
  await expect(main.getByText('No recent activity to show in this workspace.')).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === path && url.searchParams.get('pharmacy_id') === '101');
  expect(beforeRetry).toContainEqual(['GET', endpoint, scope]);
  expect(reads.slice(beforeRetry.length)).toEqual([['GET', endpoint, scope]]);
  expect(writes).toEqual([]);
});

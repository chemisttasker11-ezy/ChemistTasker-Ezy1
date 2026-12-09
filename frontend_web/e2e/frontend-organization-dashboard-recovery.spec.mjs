import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const organization = {
  ...roleUsers.organization,
  memberships: roleUsers.organization.memberships.map(item => ({
    ...item, capabilities: ['manage_roster', 'manage_communications'],
  })),
};
const detail = '/api/v1/dashboard/organization/301/';
const scopedQuery = '?workspace=internal&pharmacy_id=101';
const summary = {
  organization: { id: 301, name: 'Smoke Org' },
  selected_pharmacy: { id: 101, name: 'Smoke Pharmacy' },
  shift_summary: { open_count: 7, confirmed_count: 3 },
  upcoming_stats: { today: 2, week: 5, month: 8 },
  invoice_summary: { total_billed: '$145.00', unpaid_count: 2, unpaid_total: '$31.00' },
  activity: [{ title: 'Fixture shift confirmed', description: 'Smoke Pharmacy', time: 'Today' }],
};
test.use({ viewport: { width: 390, height: 930 }, reducedMotion: 'reduce' });

async function setup(page, baseURL, reply) {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Dashboard fixture requires loopback.');
  const calls = []; const writes = [];
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
  await installApiFixture(page, organization, (route, { method, path, url }) => {
    if (method === 'POST' && path === '/api/v1/users/token/refresh/') return undefined;
    if (method !== 'GET') {
      if (!/\/users\/(?:csrf|ws-ticket)\/$/.test(path)) writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/users/ws-ticket/') return json(route, {}, 403);
    if (path === '/api/v1/pill-rewards/balance/') return json(route, { balance: 20, shift_post_cost: 5 });
    if (path === detail) {
      calls.push([method, path, url.search]);
      return reply(route, calls.length);
    }
    return undefined;
  });
  await page.route(url => url.origin !== origin.origin, route => route.abort('blockedbyclient'));
  return { calls, writes };
}

test('organisation bare dashboard keeps branded actions and same pharmacy through a failed summary read', async ({ page, baseURL }) => {
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const { calls, writes } = await setup(page, baseURL, async (route, count) => {
    if (count === 1) {
      await hold;
      return json(route, { detail: 'Synthetic diagnostic' }, 503);
    }
    return json(route, summary);
  });
  await page.goto('/dashboard/organization' + scopedQuery);
  try {
    await expect(page.getByRole('heading', { name: /Welcome back/ })).toBeVisible();
    await expect(page.getByRole('main').getByText('Loading dashboard summary…')).toBeVisible();
    await expect(page.getByText('Open Shifts', { exact: true })).toHaveCount(0);
    await expect(page.getByText('No recent activity yet.', { exact: true })).toHaveCount(0);
    await expect(page.getByText('$0.00', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Post a shift', exact: true })).toBeVisible();
  } finally {
    release();
  }
  const failure = page.getByRole('main').getByRole('alert').filter({ hasText: 'We couldn’t load the dashboard summary.' });
  await expect(failure).toBeVisible();
  await expect(page.getByText('Synthetic diagnostic')).toHaveCount(0);
  await expect(page.getByText('Open Shifts', { exact: true })).toHaveCount(0);
  const retry = failure.getByRole('button', { name: 'Try again' });
  await retry.focus();
  await expect(retry).toBeFocused();
  await retry.press('Enter');
  await expect(page.getByText('Fixture shift confirmed', { exact: true })).toBeVisible();
  await expect(page.getByText('Internal pharmacy', { exact: true })).toBeVisible();
  await expect(page.getByText('$145.00', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/organization' && url.searchParams.get('pharmacy_id') === '101');
  expect(calls).toEqual([['GET', detail, scopedQuery], ['GET', detail, scopedQuery]]);
  expect(writes).toEqual([]);
});

test('explicit organisation overview shows confirmed empty activity and scoped metrics after success', async ({ page, baseURL }) => {
  const { calls, writes } = await setup(page, baseURL, route => json(route, { ...summary, activity: [] }));
  await page.goto('/dashboard/organization/overview' + scopedQuery);
  await expect(page.getByText('Open Shifts', { exact: true })).toBeVisible();
  await expect(page.getByText('No recent activity yet.', { exact: true })).toBeVisible();
  await expect(page.getByText('$145.00', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/organization/overview' && url.searchParams.get('pharmacy_id') === '101');
  expect(calls).toEqual([['GET', detail, scopedQuery]]);
  expect(writes).toEqual([]);
});

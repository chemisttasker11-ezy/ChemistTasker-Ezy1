import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const prefix = '/api/v1/pill-rewards/';
const balance = prefix + 'balance/';
const activity = prefix + 'history/';
const referrals = prefix + 'referrals/';
const empty = { results: [], count: 0, next: null, previous: null };
const knownActivity = { ...empty, count: 1, results: [{
  id: 701, entry_type: 'EARN', source: 'REFERRAL', delta: 4, balance_after: 4,
  description: 'Fixture recorded reward', created_at: '2027-01-10T06:00:00Z',
}] };
const pillTitle = (page, text) => page.getByRole('heading', { name: text, exact: true });

test.use({ viewport: { width: 390, height: 920 }, timezoneId: 'UTC', reducedMotion: 'reduce' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Pill display fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
});

async function fixture(page, actor, stages, sites = [{ ...pharmacyRecord, organization: 301 }]) {
  const facts = { rewards: [], writes: [], unexpected: [] };
  const fallback = reviewApi();
  await installApiFixture(page, actor, (route, request) => {
    const { path, method, url } = request;
    // Keep the established fake session bootstrap, but deny all domain writes.
    if (method === 'POST' && path === '/api/v1/users/token/refresh/') return undefined;
    if (method !== 'GET') {
      if (!/\/users\/(?:csrf|ws-ticket)\/$/.test(path)) facts.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/owner/onboarding/me/') return json(route, { completed: true, id: 44 });
    if (path === '/api/v1/pharmacies/') return json(route, { ...empty, count: sites.length, results: sites });
    if (path === balance || path === activity || path === referrals) {
      facts.rewards.push([method, path, url.search]);
      const next = stages[path]();
      return next == null ? json(route, { detail: 'Synthetic service diagnostic' }, 503) : json(route, next);
    }
    if (path.startsWith(prefix)) {
      facts.unexpected.push([method, path]);
      return json(route, {}, 400);
    }
    return fallback(route, request);
  });
  return facts;
}

const tally = (facts, counts) => {
  const expected = [
    ...Array.from({ length: counts[0] }, () => ['GET', balance, '']),
    ...Array.from({ length: counts[1] }, () => ['GET', activity, '']),
    ...Array.from({ length: counts[2] }, () => ['GET', referrals, '']),
  ];
  expect(facts.rewards.slice().sort()).toEqual(expected.sort());
  expect(facts.writes).toEqual([]);
  expect(facts.unexpected).toEqual([]);
};

test('owner Pills retries only the unavailable balance and does not show a false zero', async ({ page }) => {
  let balanceAvailable = false;
  const facts = await fixture(page, roleUsers.owner, {
    [balance]: () => balanceAvailable ? { balance: 15, shift_post_cost: 3 } : null,
    [activity]: () => knownActivity,
    [referrals]: () => empty,
  });
  await page.goto('/dashboard/owner/pills');
  await expect(page.getByText('Fixture recorded reward', { exact: true })).toBeVisible();
  await expect(page.getByText('No pending referrals.', { exact: true })).toBeVisible();
  await expect(pillTitle(page, '0 pills')).toHaveCount(0);
  await expect(page.getByText('0 pills per shift post', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Synthetic service diagnostic')).toHaveCount(0);
  await expect(pillTitle(page, 'Balance unavailable')).toBeVisible();
  const retry = page.getByRole('button', { name: 'Retry pill balance', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  tally(facts, [1, 1, 1]);
  balanceAvailable = true;
  await page.keyboard.press('Enter');
  await expect(pillTitle(page, '15 pills')).toBeVisible();
  await expect(page.getByText('3 pills per shift post', { exact: true })).toBeVisible();
  await expect(page.getByText('Fixture recorded reward', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/owner/pills');
  tally(facts, [2, 1, 1]);
});

test('organisation Pills retains the verified balance while activity and referral reads recover independently', async ({ page }) => {
  let activityAvailable = false, referralsAvailable = false;
  const errors = [];
  page.on('pageerror', cause => errors.push(cause.message));
  const facts = await fixture(page, roleUsers.organization, {
    [balance]: () => ({ balance: 8, shift_post_cost: 3 }),
    [activity]: () => activityAvailable ? empty : null,
    [referrals]: () => referralsAvailable ? empty : null,
  });
  await page.goto('/dashboard/organization/pills');
  await expect(pillTitle(page, '8 pills')).toBeVisible();
  await expect(page.getByText('3 pills per shift post', { exact: true })).toBeVisible();
  const retryActivity = page.getByRole('button', { name: 'Retry pill activity', exact: true });
  const retryReferrals = page.getByRole('button', { name: 'Retry referrals', exact: true });
  await expect(retryActivity).toBeVisible();
  await expect(retryReferrals).toBeVisible();
  await expect(page.getByText('No pill activity yet.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('No pending referrals.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('0 earned', { exact: true })).toHaveCount(0);
  tally(facts, [1, 1, 1]);
  activityAvailable = true;
  await retryActivity.press('Enter');
  await expect(page.getByText('No pill activity yet.', { exact: true })).toBeVisible();
  await expect(pillTitle(page, '8 pills')).toBeVisible();
  await expect(retryReferrals).toBeVisible();
  tally(facts, [1, 2, 1]);
  referralsAvailable = true;
  await retryReferrals.press('Enter');
  await expect(page.getByText('No pending referrals.', { exact: true })).toBeVisible();
  await expect(pillTitle(page, '8 pills')).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/organization/pills');
  tally(facts, [1, 2, 2]);
  expect(errors).toEqual([]);
});

test('shared Rewards entry keeps the branded hero and distinguishes a confirmed zero balance', async ({ page }, testInfo) => {
  const facts = await fixture(page, roleUsers.pharmacist, {
    [balance]: () => ({ balance: 0, shift_post_cost: 3 }),
    [activity]: () => empty,
    [referrals]: () => empty,
  });
  await page.goto('/dashboard/rewards/pills');
  const heading = pillTitle(page, '0 pills');
  await expect(heading).toBeVisible();
  await expect(page.getByText('3 pills per shift post', { exact: true })).toBeVisible();
  await expect(page.getByText('No pill activity yet.', { exact: true })).toBeVisible();
  await expect(page.getByText('No pending referrals.', { exact: true })).toBeVisible();
  const artwork = page.locator('img[src$="/images/drugs.png"]');
  await expect(artwork).toBeVisible();
  await expect.poll(() => artwork.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/rewards/pills');
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole('main').screenshot({ path: testInfo.outputPath('healthy-rewards.png'), animations: 'disabled' });
  tally(facts, [1, 1, 1]);
});

test('a successful but malformed balance stays unverified until a numeric balance arrives', async ({ page }) => {
  let verified = false;
  const facts = await fixture(page, roleUsers.pharmacist, {
    [balance]: () => verified ? { balance: '0', shift_post_cost: '3' } : { balance: ' ', shift_post_cost: false },
    [activity]: () => empty,
    [referrals]: () => empty,
  });
  await page.goto('/dashboard/rewards/pills');
  await expect(page.getByText('No pending referrals.', { exact: true })).toBeVisible();
  await expect(pillTitle(page, 'Balance unavailable')).toBeVisible();
  await expect(pillTitle(page, '0 pills')).toHaveCount(0);
  await expect(page.getByText('0 pills per shift post', { exact: true })).toHaveCount(0);
  verified = true;
  await page.getByRole('button', { name: 'Retry pill balance', exact: true }).press('Enter');
  await expect(pillTitle(page, '0 pills')).toBeVisible();
  await expect(page.getByText('3 pills per shift post', { exact: true })).toBeVisible();
  tally(facts, [2, 1, 1]);
});


test('delegated Pills preserves its assigned context while retrying only account balance', async ({ page, baseURL }) => {
  const localOrigin = new URL(baseURL).origin;
  const site = { ...pharmacyRecord, id: 202, name: 'Fixture Riverside pharmacy' };
  const actor = {
    ...roleUsers.admin,
    admin_assignments: [
      ...roleUsers.admin.admin_assignments,
      { ...roleUsers.admin.admin_assignments[0], id: 2021, pharmacy_id: site.id, pharmacy_name: site.name },
    ],
  };
  const entry = '/dashboard/admin/202/pills';
  let available = false;
  const facts = await fixture(page, actor, {
    [balance]: () => available ? { balance: 0, shift_post_cost: 3 } : null,
    [activity]: () => empty,
    [referrals]: () => empty,
  }, [pharmacyRecord, site]);
  await page.route(url => url.origin !== localOrigin, route => route.abort('blockedbyclient'));
  await page.goto(entry);
  await expect(pillTitle(page, 'Balance unavailable')).toBeVisible();
  await expect(pillTitle(page, '0 pills')).toHaveCount(0);
  await expect(page.getByText('Admin pharmacy context: Pharmacy #202', { exact: true })).toBeVisible();
  await expect(page.getByText('No pill activity yet.', { exact: true })).toBeVisible();
  await expect(page.getByText('No pending referrals.', { exact: true })).toBeVisible();
  const retry = page.getByRole('button', { name: 'Retry pill balance', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  available = true;
  await page.keyboard.press('Enter');
  await expect(pillTitle(page, '0 pills')).toBeVisible();
  await expect(page.getByText('3 pills per shift post', { exact: true })).toBeVisible();
  await expect(page.getByText('Admin pharmacy context: Pharmacy #202', { exact: true })).toBeVisible();
  await expect(page.locator('img[src$="/images/drugs.png"]')).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === entry);
  tally(facts, [2, 1, 1]);
});

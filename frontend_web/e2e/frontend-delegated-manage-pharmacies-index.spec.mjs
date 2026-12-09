import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const site = { ...pharmacyRecord, id: 202, name: 'Fixture Riverside pharmacy', timezone: 'Australia/Brisbane', can_edit: true };
const entry = '/dashboard/admin/202/manage-pharmacies';
const detail = '/api/v1/pharmacies/202/';
const memberList = '/api/v1/memberships/';
const adminList = '/api/v1/pharmacy-admins/';
const collection = results => ({ count: results.length, next: null, previous: null, results });
const actor = {
  ...roleUsers.admin,
  admin_assignments: [
    ...roleUsers.admin.admin_assignments,
    { ...roleUsers.admin.admin_assignments[0], id: 2021, pharmacy_id: site.id, pharmacy_name: site.name },
  ],
};

test.use({ viewport: { width: 390, height: 930 }, timezoneId: 'UTC', reducedMotion: 'reduce' });

test('delegated Manage Pharmacies index retries its assigned pharmacy and then reads only its team lists', async ({ page, baseURL }, testInfo) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Delegated pharmacy fixture requires loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
  const facts = { profile: [], team: [], unexpected: [], writes: [] };
  let releaseRetry;
  const heldRetry = new Promise(resolve => { releaseRetry = resolve; });
  const fallback = reviewApi();
  await installApiFixture(page, actor, async (route, request) => {
    const { method, path, url } = request;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      facts.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/pharmacies/') return json(route, collection([pharmacyRecord, site]));
    if (path === detail) {
      facts.profile.push([method, path, url.search]);
      if (facts.profile.length === 1) return json(route, { detail: 'Synthetic profile diagnostic' }, 503);
      await heldRetry;
      return json(route, site);
    }
    if (path === memberList || path === adminList) {
      facts.team.push([method, path, Object.fromEntries(url.searchParams)]);
      return json(route, collection([]));
    }
    if (/^\/api\/v1\/pharmacies\/\d+\//.test(path)) {
      facts.unexpected.push([method, path]);
      return json(route, {}, 400);
    }
    return fallback(route, request);
  });
  const heading = page.getByRole('heading', { name: site.name, exact: true });
  const sections = page.getByRole('tablist', { name: 'Pharmacy sections', exact: true });
  try {
    await page.goto(entry);
    const unavailable = page.getByRole('alert').filter({ hasText: 'Couldn’t load this pharmacy’s details.' });
    await expect(unavailable).toBeVisible();
    await expect(page.getByText('Synthetic profile diagnostic')).toHaveCount(0);
    await expect(heading).toHaveCount(0);
    await expect(sections).toHaveCount(0);
    expect(facts.profile).toEqual([['GET', detail, '']]);
    expect(facts.team).toEqual([]);
    const retry = unavailable.getByRole('button', { name: 'Retry pharmacy details', exact: true });
    await retry.focus();
    await expect(retry).toBeFocused();
    await page.keyboard.press('Enter');
    const loading = page.getByRole('region', { name: 'Pharmacy details', exact: true });
    await expect(loading.getByRole('status')).toHaveText('Loading pharmacy details…');
    await expect(loading).toBeFocused();
    expect(facts.team).toEqual([]);
    releaseRetry();
    await expect(heading).toBeFocused();
    await expect(sections.getByRole('tab', { name: 'Overview', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(url => url.pathname === entry);
    expect(facts.profile).toEqual([['GET', detail, ''], ['GET', detail, '']]);
    expect(facts.team).toEqual([
      ['GET', memberList, { pharmacy_id: '202', page: '1' }],
      ['GET', adminList, { pharmacy: '202' }],
    ]);
    expect(facts.writes).toEqual([]);
    expect(facts.unexpected).toEqual([]);
    await heading.screenshot({ path: testInfo.outputPath('delegated-overview-heading.png'), animations: 'disabled' });
  } finally {
    releaseRetry();
  }
});

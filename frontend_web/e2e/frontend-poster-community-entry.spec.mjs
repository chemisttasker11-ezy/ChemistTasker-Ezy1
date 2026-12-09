import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

const communityList = '/api/v1/community-shifts/';
const publicList = '/api/v1/public-shifts/';
const orgSite = { id: 144, name: 'Fixture Bayside pharmacy' };
const org = { ...roleUsers.organization, memberships: [
  { ...roleUsers.organization.memberships[0],
    pharmacies: [...roleUsers.organization.memberships[0].pharmacies, orgSite] },
] };
const visibleRole = (id, pharmacy, name) => ({
  id, role_needed: 'PHARMACIST', visibility: 'LOCUM_CASUAL', employment_type: 'LOCUM',
  eligibility: { eligible: true },
  pharmacy_detail: { id: pharmacy, name, timezone: 'Australia/Brisbane' },
  slots: [{ id: id + 1, date: '2027-01-15', start_time: '09:00:00', end_time: '15:00:00', rate: '70.00' }],
});

test.use({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce', timezoneId: 'UTC' });

for (const [role, actor, site, name, outage] of [
  ['owner', roleUsers.owner, 101, 'Fixture owner Community opening', true],
  ['organization', org, 144, 'Fixture organisation Community opening', false],
  ['organization', org, null, 'Fixture organisation-wide Community opening', false],
]) {
  test(`${role} Community reads the actual Community board within ${site === null ? 'the existing aggregate' : 'the selected pharmacy'}`, async ({ page, baseURL }, testInfo) => {
    const origin = new URL(baseURL).origin;
    if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Poster Community fixtures require loopback.');
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.fallback() : route.abort('blockedbyclient'));
    await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
    const trace = { community: [], public: [], writes: [] };
    const fallback = reviewApi();
    await installApiFixture(page, actor, (route, context) => {
      const { method, path, url } = context;
      if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
        trace.writes.push([method, path]);
        return json(route, {}, 405);
      }
      if (path === '/api/v1/owner/onboarding/me/') return json(route, { completed: true, id: 44 });
      if (path === publicList) {
        trace.public.push(url.search);
        return json(route, { count: 0, next: null, previous: null, results: [] });
      }
      if (path === communityList) {
        const query = Object.fromEntries(url.searchParams);
        trace.community.push(query);
        if (query.pharmacy !== (site === null ? undefined : String(site))) return json(route, {}, 400);
        if (outage && trace.community.filter(read => read.pharmacy === String(site)).length === 1) return json(route, {}, 503);
        return json(route, {
          count: 1, next: null, previous: null,
          results: [visibleRole(900 + (site ?? 144), site ?? 144, name)],
        });
      }
      return fallback(route, context);
    });
    const entry = `/dashboard/${role}/shifts/community`;
    await page.goto(`${entry}?workspace=internal${site === null ? '' : `&pharmacy_id=${site}`}`);
    const heading = page.getByRole('heading', { name: 'Community Shifts', exact: true });
    await expect(heading).toBeVisible();
    if (outage) {
      await expect(page.getByRole('heading', { name: 'Shifts did not load', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'No open shifts right now', exact: true })).toHaveCount(0);
      expect(trace.community).toHaveLength(1);
      const retry = page.getByRole('button', { name: 'Try again', exact: true });
      await retry.focus();
      await expect(retry).toBeFocused();
      await page.keyboard.press('Enter');
    }
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname === entry && url.searchParams.get('workspace') === 'internal'
      && url.searchParams.get('pharmacy_id') === (site === null ? null : String(site)));
    if (site === null) {
      expect(trace.community.length).toBeGreaterThan(0);
      expect(trace.community.every(query => query.pharmacy === undefined)).toBe(true);
    } else {
      expect(trace.community.map(query => query.pharmacy)).toEqual(outage ? [String(site), String(site)] : [String(site)]);
    }
    if (outage) expect(trace.community[1]).toEqual(trace.community[0]);
    expect(trace.public).toEqual([]);
    expect(trace.writes).toEqual([]);
    await heading.screenshot({ path: testInfo.outputPath('community-heading.png'), animations: 'disabled' });
  });
}

test('an organisation administrator whose workspace no longer has a pharmacy can leave the saved Community link without a board read', async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Poster Community fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort('blockedbyclient'));
  const reads = [], writes = [];
  const formerlyAssignedSite = '144';
  const withoutSites = { ...org, memberships: [{ ...org.memberships[0], pharmacies: [] }] };
  await installApiFixture(page, withoutSites, (route, { method, path }) => {
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(route, []);
    if (path === communityList || path === publicList) {
      reads.push(path);
      return json(route, { count: 0, next: null, previous: null, results: [] });
    }
  });
  await page.goto(`/dashboard/organization/shifts/community?workspace=internal&pharmacy_id=${formerlyAssignedSite}`);
  await expect(page.getByRole('heading', { name: 'We haven’t confirmed this pharmacy', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No open shifts right now', exact: true })).toHaveCount(0);
  await expect(page.getByRole('tablist', { name: 'Shift lists' })).toHaveCount(0);
  const back = page.getByRole('button', { name: 'Back to dashboard', exact: true });
  await back.focus();
  await expect(back).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/organization/overview' && !url.searchParams.has('pharmacy_id'));
  await expect(page.getByRole('main')).toBeVisible();
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
});

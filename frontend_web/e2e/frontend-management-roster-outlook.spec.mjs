import { expect, test } from '@playwright/test';
import { baseCapabilities, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const pharmacy = { id: 101, name: 'Harbour East Pharmacy', resolved_timezone: 'Australia/Sydney', organization: 301 };
const second = { ...pharmacy, id: 102, name: 'River North Pharmacy' };
const delegated = { ...pharmacy, id: 205, name: 'Delegated Site' };
const member = (site) => ({ role: 'OWNER', pharmacy_id: site.id, pharmacy_name: site.name, status: 'ACCEPTED', is_active: true });
const assignment = (site, level, capabilities = baseCapabilities) => ({
  id: site.id + 900, pharmacy_id: site.id, pharmacy_name: site.name, admin_level: level, is_active: true, capabilities,
});
const owner = {
  ...roleUsers.owner,
  memberships: [member(second)],
  admin_assignments: [assignment(pharmacy, 'OWNER'), assignment(delegated, 'MANAGER')],
};
const ownerRoute = id => `/dashboard/owner/overview?workspace=internal&pharmacy_id=${id}`;
const adminRoute = '/dashboard/admin/101/overview?workspace=internal&pharmacy_id=101';
const orgRoute = '/dashboard/organization/overview?workspace=internal&pharmacy_id=101';

function weekly(site, monday) {
  const first = monday === '2026-10-05';
  return {
    pharmacy_id: site.id, pharmacy_name: site.name, week_start: monday, week_end: first ? '2026-10-11' : '2026-10-04',
    status: 'PUBLISHED', period_id: 17, draft_revision: 1, published_revision: 1, created: false,
    assignments: first ? [{
      id: 21, slot_id: 71, date: '2026-10-05', worker_name: 'Morgan Jones', role_needed: 'PHARMACIST',
      is_rostered: true, is_unpublished: false, start_time: '09:00:00', end_time: '17:00:00',
    }] : [],
    vacant_slots: first ? [{ slot_id: 72, date: '2026-10-05', editable: true }] : [],
    staff_view: [], stacked_view: [],
  };
}
async function fixture(page, user, { status = () => 200 } = {}) {
  const requests = [];
  await page.clock.setFixedTime(new Date('2026-10-04T13:30:00Z'));
  await page.routeWebSocket('**/*', ws => ws.close());
  await installApiFixture(page, user, async (route, { path, url, method }) => {
    const id = Number(url.searchParams.get('pharmacy_id'));
    const site = [pharmacy, second, delegated].find(row => row.id === id) || pharmacy;
    if (path.endsWith('/pharmacies/')) return json(route, [pharmacy, second, delegated]);
    if (/\/pharmacies\/\d+\/$/.test(path)) {
      const lookup = [pharmacy, second, delegated].find(row => row.id === Number(path.split('/').at(-2)));
      if (lookup) return json(route, lookup);
    }
    if (path.endsWith('/dashboard/owner/') || /\/dashboard\/organization\/\d+\/$/.test(path)) {
      return json(route, { organization: { id: 301, name: 'Fixture Org' }, selected_pharmacy: site,
        shift_summary: { open_count: 1, confirmed_count: 1 }, workspace_upcoming_stats: { today: 1, week: 2 },
        upcoming_stats: { today: 1, week: 2 }, activity: [], shifts: [] });
    }
    if (path.endsWith('/attendance/roster/period/')) {
      const week = url.searchParams.get('week_start');
      requests.push({ id, method, week });
      return status() === 200 ? json(route, weekly(site, week)) : json(route, { detail: 'Unavailable' }, status());
    }
  });
  return requests;
}

const outlook = page => page.getByRole('region', { name: 'Roster outlook' });
for (const [label, actor, path] of [
  ['owner', owner, ownerRoute(101)],
  ['admin', roleUsers.admin, adminRoute],
  ['organisation', { ...roleUsers.organization,
    memberships: [{ ...roleUsers.organization.memberships[0], capabilities: ['manage_roster'] }] }, orgRoute],
]) {
  test(`${label} reads only the selected local roster and distinguishes roster from live attendance`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 960 });
    const requests = await fixture(page, actor);
    await page.goto(path);
    await expect(outlook(page).getByText('Morgan Jones')).toBeVisible();
    await expect(outlook(page)).toContainText('Scheduled work, not live attendance.');
    await expect(outlook(page).getByText('1 assigned, 1 unassigned')).toHaveCount(1);
    expect(requests.sort((a, b) => a.week.localeCompare(b.week))).toEqual([
      { id: 101, method: 'GET', week: '2026-09-28' },
      { id: 101, method: 'GET', week: '2026-10-05' },
    ]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await outlook(page).getByRole('button', { name: 'Open roster' }).click();
    await expect(page).toHaveURL(/\/manage-pharmacies\/roster(?:[?#]|$)/);
  });
}

test('owner finds a membership-owned store, but a delegated store stays out of the owner card', async ({ page }) => {
  const requests = await fixture(page, owner);
  await page.goto(ownerRoute(second.id));
  await expect(outlook(page).getByText(second.name)).toBeVisible();
  await expect(outlook(page).getByText('Morgan Jones')).toBeVisible();
  expect([...new Set(requests.map(row => row.id))]).toEqual([102]);
  await page.getByRole('main').getByRole('button', { name: 'Manage pharmacies', exact: true }).click();
  await expect(page).toHaveURL(/manage-pharmacies\/my-pharmacies\?workspace=internal&pharmacy_id=102&view=detail&pharmacyId=102$/);
  await page.goto(ownerRoute(delegated.id));
  await expect(page.getByRole('heading', { name: 'Upcoming shifts' })).toBeVisible();
  await expect(outlook(page)).toHaveCount(0);
  expect(requests.some(row => row.id === delegated.id)).toBe(false);
});

test('failed roster reads show retry, not an empty roster or zero cover', async ({ page }) => {
  let error = true;
  await fixture(page, owner, { status: () => error ? 503 : 200 });
  await page.goto(ownerRoute(pharmacy.id));
  await expect(outlook(page).getByText('The roster outlook couldn’t load.')).toBeVisible();
  await expect(outlook(page).getByText('No staff listed on today’s roster.')).toHaveCount(0);
  error = false;
  const retry = outlook(page).getByRole('button', { name: 'Retry roster outlook' });
  await retry.focus();
  await retry.press('Enter');
  await expect(outlook(page).getByText('Roster outlook', { exact: true })).toBeFocused();
  await expect(outlook(page).getByText('Morgan Jones')).toBeVisible();
});

test('communications-only admins never request the roster preview', async ({ page }) => {
  const requests = await fixture(page, {
    ...roleUsers.admin,
    admin_assignments: [assignment(pharmacy, 'COMMUNICATION_MANAGER', ['MANAGE_COMMUNICATIONS'])],
  });
  await page.goto(adminRoute);
  await expect(page.getByRole('heading', { name: 'Pharmacy operations' })).toBeVisible();
  await expect(outlook(page)).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('owner roster preview preserves the narrow dark dashboard', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.addInitScript(() => localStorage.setItem('ct-theme-mode', 'dark'));
  await fixture(page, owner);
  await page.goto(ownerRoute(pharmacy.id));
  await expect(outlook(page).getByText('Morgan Jones')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-ct-theme', 'dark');
  const colors = await outlook(page).locator('[data-roster-coverage-segment]').evaluateAll(nodes =>
    nodes.slice(0, 2).map(node => getComputedStyle(node).backgroundColor));
  expect(colors).toHaveLength(2);
  expect(colors[0]).not.toEqual(colors[1]);
  expect(colors).not.toContain('rgba(0, 0, 0, 0)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  if (process.env.CT_ROSTER_OUTLOOK_SCREENSHOTS === '1') {
    const image = info.outputPath('roster-outlook-dark-320.png');
    await outlook(page).screenshot({ path: image, animations: 'disabled' });
    await info.attach('Dark narrow roster outlook', { path: image, contentType: 'image/png' });
  }
});

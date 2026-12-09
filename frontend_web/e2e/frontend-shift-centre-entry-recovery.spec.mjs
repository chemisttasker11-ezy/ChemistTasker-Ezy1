import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const profiles = [
  { role: 'owner', path: '/dashboard/owner/shift-center', pharmacy: '202', queryKey: 'pharmacy_id' },
  { role: 'organization', path: '/dashboard/organization/shift-center', pharmacy: '202', queryKey: 'pharmacy' },
  { role: 'admin', path: '/dashboard/admin/101/shift-center', pharmacy: '101', queryKey: 'pharmacy_id' },
];
const chosen = 'Selected Fixture Pharmacy';
const selectedPharmacy = { ...pharmacyRecord, id: 202, name: chosen, organization: 301 };
const collection = results => ({ results, count: results.length, next: null, previous: null });
const workspaceLabel = page => page.getByRole('button', { name: /^Select pharmacy workspace\. Selected Fixture Pharmacy\./i });
const tab = (page, name) => page.getByRole('tablist', { name: 'Shift Centre sections' }).getByRole('tab', { name, exact: true });

test.use({ timezoneId: 'UTC', reducedMotion: 'reduce' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Shift Centre fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort('blockedbyclient'));
});

async function fixture(page, role) {
  const trace = { reads: [], writes: [] };
  const source = roleUsers[role];
  const actor = role === 'owner' ? {
    ...source,
    memberships: [...source.memberships, { ...source.memberships[0], id: 2021, pharmacy_id: 202, pharmacy_name: chosen }],
    pharmacies: [...source.pharmacies, { id: 202, name: chosen }],
  } : role === 'organization' ? {
    ...source,
    memberships: source.memberships.map(row => ({ ...row, pharmacies: [...row.pharmacies, { id: 202, name: chosen }] })),
  } : source;
  const fallback = reviewApi();
  await installApiFixture(page, actor, (route, request) => {
    const { path, method, url } = request;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      trace.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/owner/onboarding/me/') return json(route, { completed: true, id: 44 });
    if (path === '/api/v1/pharmacies/' && role !== 'admin') {
      const rows = [{ ...pharmacyRecord, organization: 301 }, selectedPharmacy];
      return json(route, collection(rows));
    }
    if (/\/shifts\/(?:active|confirmed)\/$/.test(path)) {
      trace.reads.push([path, url.search]);
      return json(route, collection([]));
    }
    return fallback(route, request);
  });
  return trace;
}

for (const profile of profiles) {
  test(`${profile.role} normal index reaches the readable Active list`, async ({ page }, testInfo) => {
    const trace = await fixture(page, profile.role);
    await page.goto(profile.path);
    await expect(page).toHaveURL(url => url.pathname === profile.path + '/active');
    await expect(page.getByRole('heading', { name: 'Shift Centre', exact: true })).toBeVisible();
    await expect(tab(page, 'Active')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'No active shifts', exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('tabpanel', { name: 'Active', exact: true }).screenshot({ path: testInfo.outputPath('normal-active.png'), animations: 'disabled' });
    expect(trace.reads).toContainEqual(['/api/v1/shifts/active/', '']);
    expect(trace.writes).toEqual([]);
  });

  test(`${profile.role} index and keyboard tab keep only the legitimate workspace filter`, async ({ page }, testInfo) => {
    const trace = await fixture(page, profile.role);
    const suffix = new URLSearchParams({ workspace: 'internal', [profile.queryKey]: profile.pharmacy, presentation: 'old', checkout_id: 'inert-display-reference' });
    await page.setViewportSize({ width: 390, height: 850 });
    await page.goto(profile.path + '?' + suffix);
    await expect(tab(page, 'Active')).toHaveAttribute('aria-selected', 'true');
    const preserved = (url, section) => url.pathname === profile.path + '/' + section
      && url.searchParams.get('workspace') === 'internal' && url.searchParams.get('pharmacy_id') === profile.pharmacy
      && !url.searchParams.has('presentation') && !url.searchParams.has('checkout_id') && !url.searchParams.has('pharmacy');
    await expect(page).toHaveURL(url => preserved(url, 'active'));
    if (profile.role !== 'admin') await expect(workspaceLabel(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No active shifts', exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('tabpanel', { name: 'Active', exact: true }).screenshot({ path: testInfo.outputPath('active.png'), animations: 'disabled' });
    await tab(page, 'Confirmed').press('Enter');
    await expect(tab(page, 'Confirmed')).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(url => preserved(url, 'confirmed'));
    await expect(page.getByRole('region', { name: /^(Pharmacy )?confirmed shifts$/i })).toBeVisible();
    if (profile.role !== 'admin') await expect(workspaceLabel(page)).toBeVisible();
    await expect.poll(() => trace.reads).toContainEqual(['/api/v1/shifts/confirmed/', '']);
    expect(trace.writes).toEqual([]);
  });
}


test('signed-out Shift Centre index uses the normal sign-in guard with no private reads', async ({ page }) => {
  const privateReads = [];
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.route('**/api/**', route => {
    const { pathname } = new URL(route.request().url());
    if (!/\/users\/(?:me|csrf|token\/refresh)\/$/.test(pathname)) privateReads.push(pathname);
    return json(route, {}, 401);
  });
  for (const profile of profiles) {
    await page.goto(profile.path + '?workspace=internal&pharmacy_id=' + profile.pharmacy + '&presentation=old');
    await expect(page).toHaveURL(url => url.pathname === '/login');
    const next = new URL(new URL(page.url()).searchParams.get('next'), 'http://127.0.0.1');
    expect(next.pathname).toBe(profile.path + '/active');
    expect(next.searchParams.get('pharmacy_id')).toBe(profile.pharmacy);
    expect(next.searchParams.get('workspace')).toBe('internal');
    expect(next.searchParams.has('presentation')).toBe(false);
    await expect(page.getByRole('heading', { name: 'Shift Centre', exact: true })).toHaveCount(0);
    expect(privateReads).toEqual([]);
  }
});

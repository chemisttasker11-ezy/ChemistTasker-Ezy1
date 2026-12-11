import { expect, test } from '@playwright/test';
import { installApiFixture, json } from './support/apiFixture.mjs';

const first = { id: 155, name: 'Harbourview Community Pharmacy and Wellness Centre' };
const second = { id: 166, name: 'Rivergum Pharmacy' };
const manager = {
  id: 91, username: 'manager-overview-only', first_name: 'Morgan', last_name: 'Taylor',
  email: 'synthetic-manager@example.test', role: 'PHARMACY_MANAGER', is_mobile_verified: true,
  memberships: [first, second].map(p => ({ pharmacy_id: p.id, pharmacy_name: p.name, role: 'CONTACT', status: 'ACCEPTED', is_active: true })),
  pharmacies: [first, second],
  admin_assignments: [
    { id: 911, pharmacy_id: first.id, pharmacy_name: first.name, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER', 'MANAGE_COMMUNICATIONS'], is_active: true },
    { id: 912, pharmacy_id: second.id, pharmacy_name: second.name, admin_level: 'COMMUNICATION_MANAGER', capabilities: ['MANAGE_COMMUNICATIONS'], is_active: true },
  ],
};
const staffOnly = { ...manager, memberships: manager.memberships.slice(1), pharmacies: [second], admin_assignments: manager.admin_assignments.slice(1) };
const payload = (site, empty = false) => ({
  selected_pharmacy: site,
  shift_summary: { open_count: empty ? 0 : 7, confirmed_count: empty ? 0 : 3, all_count: empty ? 0 : 11, upcoming_confirmed_count: empty ? 0 : 3 },
  upcoming_stats: empty ? { today: 0, week: 0, month: 0 } : { today: 0, week: 1, month: 2 },
  workspace_upcoming_stats: empty ? { today: 0, week: 0, month: 0 } : { today: 4, week: 9, month: 14 },
  upcoming_shifts_count: empty ? 0 : 9,
  activity: empty ? [] : [{ title: 'Roster cover confirmed', description: site.name, time: 'Today', kind: 'confirmed', action_url: '/dashboard/owner/shifts/401' }],
  shifts: empty ? [] : [{ id: 401, pharmacy_name: site.name, date: '2027-01-12' }],
});

async function fixture(page, {
  site = first, activeUser = manager, dashboard = () => [payload(site), 200],
  wallet = () => [{ balance: 38, shift_post_cost: 5 }, 200], mode = 'light', width = 390,
} = {}) {
  await page.setViewportSize({ width, height: 960 });
  await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), mode);
  await page.routeWebSocket('**/*', ws => ws.close());
  const reads = [], walletReads = [], writes = [];
  await installApiFixture(page, activeUser, (route, { path, method, url }) => {
    if (method !== 'GET' && !path.endsWith('/users/token/refresh/') && !path.endsWith('/users/ws-ticket/')) writes.push({ method, path });
    if (path.endsWith('/dashboard/owner/')) {
      reads.push({ method, workspace: url.searchParams.get('workspace'), pharmacy: url.searchParams.get('pharmacy_id') });
      return json(route, ...dashboard());
    }
    if (path.endsWith('/pill-rewards/balance/')) {
      walletReads.push(method);
      return json(route, ...wallet());
    }
    if (path.endsWith('/pharmacies/')) return json(route, activeUser.pharmacies);
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost' ? route.fallback() : route.abort();
  });
  await page.goto(`/dashboard/admin/${site.id}/overview`);
  await expect.poll(() => {
    const url = new URL(page.url());
    return [url.pathname, url.searchParams.get('workspace'), url.searchParams.get('pharmacy_id')];
  }).toEqual([`/dashboard/admin/${site.id}/overview`, 'internal', String(site.id)]);
  const screen = page.locator('main [data-ct-tokens]:has(h1)').last();
  await expect(screen.getByRole('heading', { name: 'Pharmacy operations', level: 1 })).toBeVisible();
  await expect(screen.getByText(site.name, { exact: true }).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return { screen, reads, walletReads, writes };
}
// The header quick action reads "Roster"; the roster outlook below has its own "Open roster" link.
const rosterAction = screen => screen.getByRole('button', { name: 'Open roster', exact: true }).filter({ hasText: /^Roster$/ });
const scopedRead = id => ({ method: 'GET', workspace: 'internal', pharmacy: String(id) });
const caseWidths = [{ width: 390, mode: 'light' }, { width: 1440, mode: 'light' }, { width: 320, mode: 'dark' }];

for (const { width, mode } of caseWidths) {
  test(`delegated staffing uses pharmacy counts and puts work first at ${width}px`, async ({ page }, testInfo) => {
    const { screen, reads, walletReads, writes } = await fixture(page, { width, mode });
    const staffing = screen.getByRole('region', { name: 'Staffing figures' });
    await expect(staffing.getByRole('button', { name: /Open shifts/ })).toContainText('7');
    await expect(staffing.getByRole('button', { name: /Shifts today/ })).toContainText('4');
    const upcoming = screen.getByRole('region', { name: 'Upcoming shifts' });
    await expect(upcoming.getByText('Today', { exact: true })).toHaveCount(0);
    await expect(upcoming.getByText('9', { exact: true })).toBeVisible();
    await expect(upcoming.getByText('14', { exact: true })).toBeVisible();
    await expect(staffing).toBeInViewport();
    await expect(rosterAction(screen)).toBeInViewport();
    await expect(screen.getByRole('button', { name: 'Post a shift', exact: true })).toBeInViewport();
    await expect(upcoming).toBeInViewport();
    if (width === 390) {
      const roster = await rosterAction(screen).boundingBox();
      const hub = await screen.getByRole('button', { name: 'Pharmacy Hub', exact: true }).boundingBox();
      expect(Math.abs(roster.y - hub.y)).toBeLessThan(1);
      expect(Math.min(roster.height, hub.height)).toBeGreaterThanOrEqual(44);
    }
    await expect(screen.getByText('Roster cover confirmed')).toBeVisible();
    await expect(screen.getByText('38 pills · 5 pills per shift post')).toBeVisible();
    await expect(screen.getByRole('heading', { name: 'Personal profile is optional' })).toBeVisible();
    await expect(screen.getByRole('button', { name: 'Intern pharmacist' })).toBeVisible();
    expect((await staffing.boundingBox()).y).toBeLessThan((await screen.getByRole('heading', { name: 'Personal profile is optional' }).boundingBox()).y);
    await expect(screen.getByText(/outstanding invoices/i)).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-ct-theme', mode);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(reads).toEqual([scopedRead(first.id)]);
    expect(walletReads).toEqual(['GET']);
    expect(writes).toEqual([]);
    if (process.env.CT_MANAGER_OVERVIEW_AXE) {
      await page.addScriptTag({ path: process.env.CT_MANAGER_OVERVIEW_AXE });
      const problems = await screen.evaluate(async (node) => {
        const run = await window.axe.run(node, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
        return run.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(item => item.target) }));
      });
      expect(problems).toEqual([]);
    }
    await page.screenshot({ path: testInfo.outputPath(`manager-${width}-${mode}.png`), animations: 'disabled' });
    if (width === 390) {
      await staffing.getByRole('button', { name: /Upcoming confirmed cover/ }).focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/dashboard\/admin\/155\/shift-center\/confirmed/);
      await expect(page.getByRole('tab', { name: 'Confirmed' })).toHaveAttribute('aria-selected', 'true');
    }
  });
}

test('delegated dashboard and wallet outages retry their own read without showing fake zeros', async ({ page }, testInfo) => {
  let dashboardFails = true, walletFails = true;
  const { screen, reads, walletReads, writes } = await fixture(page, {
    dashboard: () => dashboardFails ? [{ detail: 'Internal diagnostics ignored' }, 503] : [payload(first), 200],
    wallet: () => walletFails ? [{ detail: 'Unknown upstream' }, 503] : [{ balance: 0, shift_post_cost: 5 }, 200],
  });
  const reload = screen.getByRole('button', { name: 'Reload pharmacy overview' });
  const walletReload = screen.getByRole('button', { name: 'Reload pill balance' });
  await expect(reload).toBeInViewport();
  await expect(walletReload).toBeVisible();
  await expect(screen.getByText(/0 pills/)).toHaveCount(0);
  await expect(screen.getByText('No recent activity yet.')).toHaveCount(0);
  await expect(screen.getByText('Internal diagnostics ignored')).toHaveCount(0);
  await expect(screen.getByRole('region', { name: 'Staffing figures' })).toHaveCount(0);
  await expect(rosterAction(screen)).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('manager-390-outage.png'), animations: 'disabled' });

  if (process.env.CT_MANAGER_OVERVIEW_AXE) {
    await page.addScriptTag({ path: process.env.CT_MANAGER_OVERVIEW_AXE });
    const problems = await screen.evaluate(async (node) => {
      const r = await window.axe.run(node, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
      return r.violations.map(x => x.id);
    });
    expect(problems).toEqual([]);
  }
  dashboardFails = false;
  await reload.focus();
  await page.keyboard.press('Enter');
  await expect(screen.getByRole('heading', { name: 'Pharmacy operations' })).toBeFocused();
  await expect(screen.getByRole('region', { name: 'Staffing figures' }).getByRole('button', { name: /Shifts today/ })).toContainText('4');
  await expect(walletReload).toBeVisible();
  expect(reads).toEqual([scopedRead(first.id), scopedRead(first.id)]);
  expect(walletReads).toEqual(['GET']);
  walletFails = false;
  await walletReload.focus();
  await page.keyboard.press('Enter');
  await expect(screen.getByText('Your pill balance', { exact: true })).toBeFocused();
  await expect(screen.getByText('0 pills · 5 pills per shift post')).toBeVisible();
  expect(reads).toEqual([scopedRead(first.id), scopedRead(first.id)]);
  expect(walletReads).toEqual(['GET', 'GET']);
  expect(writes).toEqual([]);
});

test('delegated settled empty staffing uses actual zeros without error recovery', async ({ page }, testInfo) => {
  const { screen, reads, writes } = await fixture(page, { dashboard: () => [payload(first, true), 200] });
  const staffing = screen.getByRole('region', { name: 'Staffing figures' });
  await expect(staffing.getByRole('button', { name: /Open shifts/ })).toContainText('0');
  await expect(staffing.getByRole('button', { name: /Shifts today/ })).toContainText('0');
  await expect(screen.getByText('No recent activity yet.')).toBeVisible();
  await expect(screen.getByRole('button', { name: 'Reload pharmacy overview' })).toHaveCount(0);
  expect(reads).toEqual([scopedRead(first.id)]);
  expect(writes).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath('manager-390-empty.png'), animations: 'disabled' });
});

test('communications-only delegated manager does not acquire roster, wallet, or invoice actions', async ({ page }) => {
  const { screen, reads, walletReads } = await fixture(page, {
    site: second, activeUser: staffOnly,
    dashboard: () => [{
      ...payload(second),
      activity: [...payload(second).activity, { title: 'Invoice paid', target_type: 'invoice', kind: 'invoice', action_url: '/dashboard/owner/invoice/99' }],
    }, 200],
  });
  await expect(screen.getByRole('button', { name: 'Open Pharmacy Hub', exact: true })).toBeVisible();
  await expect(screen.getByRole('button', { name: 'Post a shift', exact: true })).toHaveCount(0);
  await expect(screen.getByRole('region', { name: 'Staffing figures' })).toHaveCount(0);
  await expect(screen.getByRole('region', { name: 'Your pill balance' })).toHaveCount(0);
  await expect(screen.getByText('Invoice paid')).toHaveCount(0);
  await expect(screen.getByText('Roster cover confirmed')).toHaveCount(0);
  expect(reads).toEqual([scopedRead(second.id)]);
  expect(walletReads).toEqual([]);
});

test('a 403 offers invitations rather than repeated denied dashboard reads', async ({ page }) => {
  const { screen, reads } = await fixture(page, { dashboard: () => [{ detail: 'Not permitted' }, 403] });
  await expect(screen.getByText(/don’t have access to this pharmacy’s overview/)).toBeVisible();
  await expect(screen.getByRole('button', { name: 'Reload pharmacy overview' })).toHaveCount(0);
  await expect(screen.getByText('No recent activity yet.')).toHaveCount(0);
  await screen.getByRole('button', { name: 'View invitations' }).click();
  await expect(page).toHaveURL(/\/dashboard\/admin-invitations/);
  expect(reads).toEqual([scopedRead(first.id)]);
});

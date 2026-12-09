import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const routePath = '/dashboard/organization/manage-pharmacies/roster';
const rosterPath = routePath + '?workspace=internal&pharmacy_id=102&pharmacy=102';
const summary = page => page.getByRole('region', { name: 'Weekly roster snapshot' });
const heading = page => page.getByRole('heading', { name: 'Workforce roster', level: 1 });
const pharmacy = 'River Community Pharmacy';
const sites = [
  { id: 101, name: 'Coast Community Pharmacy', timezone: 'Australia/Brisbane', can_edit: true },
  { id: 102, name: pharmacy, timezone: 'Australia/Sydney', can_edit: true },
];
const allowedOrg = { ...roleUsers.organization,
  memberships: roleUsers.organization.memberships.map(row => ({ ...row, pharmacies: sites, organization_pharmacies: sites })),
};
const characterize = process.env.CT_ORG_ROSTER_CHARACTERIZE === '1';
const rosterAssignment = {
  id: 31, shift: 12, slot: 13, slot_date: '2026-12-03', slot_start_time: '09:00', slot_end_time: '17:00',
  shift_detail: { id: 12, pharmacy_name: pharmacy, role_needed: 'PHARMACIST' },
  user_detail: { id: 25, first_name: 'Sample', last_name: 'Worker' },
};

async function fixture(page, { width, theme, firstStatus = 200, populated = false, visibleSites = sites }) {
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-03T02:00:00Z'));
  await page.addInitScript(({ width, theme }) => {
    localStorage.setItem('ct-theme-mode', theme);
    if (width === 320) document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '140%';
      document.body.style.fontSize = '1rem';
    });
  }, { width, theme });
  const primaryReads = [], periodReads = [], timesheetReads = [], unintendedWrites = [], external = [], pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (['127.0.0.1', 'localhost'].includes(url.hostname)) return route.fallback();
    external.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, allowedOrg, async (route, { path, method, url }) => {
    if (method === 'GET' && path === '/api/v1/pharmacies/') return json(route, visibleSites);
    if (method === 'GET' && path.endsWith('/roster-owner/')) {
      primaryReads.push(Object.fromEntries(url.searchParams.entries()));
      if ((primaryReads.length === 1 || firstStatus === 403) && firstStatus !== 200) return json(route, { detail: 'Synthetic roster read rejected' }, firstStatus);
      return json(route, { results: populated ? [rosterAssignment] : [], next: null, count: populated ? 1 : 0 });
    }
    if (method === 'GET' && path.endsWith('/attendance/roster/period/')) {
      periodReads.push(url.searchParams.get('pharmacy_id'));
      return json(route, { period_id: 501, draft_revision: 1, published_revision: 0, status: 'DRAFT',
        staff_view: [], stacked_view: [], vacant_slots: [] });
    }
    if (method === 'GET' && path.endsWith('/workforce/timesheet-periods/')) {
      timesheetReads.push(url.searchParams.get('pharmacy_id'));
      return json(route, []);
    }
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      unintendedWrites.push([method, path]);
      return json(route, { detail: 'No writes in this fixture' }, 405);
    }
  });
  return { primaryReads, periodReads, timesheetReads, assertNoMutations() {
    expect(unintendedWrites).toEqual([]);
    expect(external).toEqual([]);
    expect(pageErrors).toEqual([]);
    if (visibleSites.length === sites.length) {
      expect(primaryReads.every(query => query.pharmacy === '102')).toBe(true);
      expect(periodReads.every(id => id === '102')).toBe(true);
    }
  } };
}

async function screenshot(page, name) {
  if (!process.env.CT_ORG_ROSTER_EVIDENCE) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ animations: 'disabled', path: process.env.CT_ORG_ROSTER_EVIDENCE + '/' + name + '.png' });
}

for (const [width, theme] of [[320, 'dark'], [1440, 'light']]) {
  test(`organization sees the exact selected roster and opens its timesheets (${width}px)`, async ({ page }) => {
    test.setTimeout(60_000);
    const state = await fixture(page, { width, theme, populated: true });
    await page.goto(rosterPath);
    await expect(heading(page)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-ct-theme', theme);
    await expect(page.getByRole('tab', { name: pharmacy })).toHaveAttribute('aria-selected', 'true');
    await expect(summary(page)).toBeVisible();
    await expect(summary(page).getByText('Assigned shifts', { exact: true })).toBeVisible();
    await expect(summary(page).getByText('1', { exact: true })).toBeVisible();
    await expect(summary(page).getByText('Nothing scheduled in this week.')).toHaveCount(0);
    await expect.poll(() => state.periodReads).toEqual(['102']);
    expect(state.primaryReads).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await screenshot(page, `healthy-${width}`);

    await page.getByRole('button', { name: 'Timesheets', exact: true }).press('Enter');
    await expect(page.getByRole('heading', { name: 'Timesheets', level: 1 })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/dashboard/workforce/timesheets');
    expect(new URL(page.url()).searchParams.get('pharmacy_id')).toBe('102');
    await expect.poll(() => state.timesheetReads).toEqual(['102']);
    state.assertNoMutations();
  });
}

test('temporary roster read failure retries the exact site before showing a genuine empty week', async ({ page }) => {
  test.setTimeout(60_000);
  const state = await fixture(page, { width: 320, theme: 'dark', firstStatus: 503 });
  await page.goto(rosterPath);
  await expect(heading(page)).toBeVisible();
  const reload = page.getByRole('button', { name: 'Reload roster', exact: true });
  await expect(reload).toBeVisible();
  await expect(summary(page)).toHaveCount(0);
  expect(state.primaryReads).toHaveLength(1);
  await reload.scrollIntoViewIfNeeded();
  if (!characterize) {
    await expect(page.getByText('We couldn’t open this roster', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Weekly roster planning' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add shift', exact: true })).toHaveCount(0);
    expect(state.periodReads).toEqual([]);
  }
  await screenshot(page, 'transient-320');
  await reload.press('Enter');
  await expect(summary(page).getByText('Nothing scheduled in this week.', { exact: true })).toBeVisible();
  expect(state.primaryReads).toEqual([state.primaryReads[0], state.primaryReads[0]]);
  if (!characterize) await expect(page.getByRole('region', { name: 'Workforce roster content' })).toBeFocused();
  await expect(page.getByRole('tab', { name: pharmacy })).toHaveAttribute('aria-selected', 'true');
  state.assertNoMutations();
});

test('denied roster access points to the organization’s pharmacy list instead of retrying the same link', async ({ page }) => {
  test.setTimeout(60_000);
  const state = await fixture(page, { width: 320, theme: 'dark', firstStatus: 403 });
  await page.goto(rosterPath);
  await expect(heading(page)).toBeVisible();
  await expect(summary(page)).toHaveCount(0);
  if (characterize) {
    await expect(page.getByRole('button', { name: 'Reload roster' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add shift', exact: true })).toBeEnabled();
    await screenshot(page, 'denied-320');
  } else {
    const alert = page.getByRole('alert').filter({ hasText: 'This roster isn’t available to you' });
    const open = alert.getByRole('button', { name: 'Open My Pharmacies', exact: true });
    await expect(open).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reload roster' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add shift', exact: true })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Weekly roster planning' })).toHaveCount(0);
    expect(state.periodReads).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await open.focus();
    await screenshot(page, 'denied-320');
    if (process.env.CT_AXE_SCRIPT) {
      await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
      expect(await alert.evaluate(async element => (await window.axe.run(element, {
        runOnly: { type: 'rule', values: ['button-name', 'aria-allowed-attr', 'aria-valid-attr-value'] },
      })).violations.map(rule => rule.id))).toEqual([]);
    }
    await open.press('Enter');
    await expect(page.getByRole('heading', { name: 'My Pharmacies', level: 1 })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/dashboard/organization/manage-pharmacies/my-pharmacies');
    expect(new URL(page.url()).searchParams.has('pharmacy_id')).toBe(false);
  }
  if (characterize) expect(state.periodReads.length).toBeGreaterThan(0);
  else expect(state.primaryReads).toHaveLength(1);
  state.assertNoMutations();
});

test('a linked pharmacy missing from the authorized list does not fall back to a different roster', async ({ page }) => {
  const state = await fixture(page, { width: 320, theme: 'dark', visibleSites: [sites[0]] });
  await page.goto(rosterPath);
  await expect(heading(page)).toBeVisible();
  if (characterize) {
    await expect(page.getByRole('tab', { name: sites[0].name })).toHaveAttribute('aria-selected', 'true');
    expect(state.primaryReads.map(query => query.pharmacy)).toContain('101');
  } else {
    await expect(page.getByRole('alert').filter({ hasText: 'This roster isn’t available to you' })).toBeVisible();
    await expect(page.getByRole('tab', { name: sites[0].name })).toHaveCount(0);
    expect(state.primaryReads).toEqual([]);
    expect(state.periodReads).toEqual([]);
  }
  state.assertNoMutations();
});

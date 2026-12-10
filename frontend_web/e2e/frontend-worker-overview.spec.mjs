import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const site = 'Harbourview Community Pharmacy and Wellness Centre';
const slot = (id, pharmacy_name, status, start_time = '09:00:00', end_time = '17:00:00') => ({
  id, pharmacy_name, date: '2027-01-12', suburb: 'Brisbane City', start_time, end_time, status,
});
const populated = {
  shifts: [slot(38, 'Rivergum Pharmacy', 'Applied', '07:30:00', '15:30:00'), slot(37, site, 'Confirmed')],
  recommended_shifts: [slot(41, 'Oceanview Pharmacy', 'Recommended', '16:00:00', '21:00:00')],
  upcoming_stats: { today: 0, week: 0, month: 2 },
  shift_summary: { open_count: 1, all_count: 2, confirmed_count: 1 },
  invoice_summary: { unpaid_count: 1, unpaid_total: '$385.00', total_billed: '$1,420.00' },
  activity: [{ title: 'Shift confirmed', description: site, time: 'Today', kind: 'confirmed', action_url: '/dashboard/pharmacist/shifts/37' }],
};
const empty = {
  shifts: [], recommended_shifts: [],
  upcoming_stats: { today: 0, week: 0, month: 0 },
  shift_summary: { open_count: 0, all_count: 0, confirmed_count: 0 },
  invoice_summary: { unpaid_count: 0, unpaid_total: '$0.00', total_billed: '$0.00' },
  activity: [],
};

async function fixture(page, { role = 'pharmacist', width = 390, theme = 'light', reply = () => [populated, 200], hasMembership = true } = {}) {
  const person = {
    ...roleUsers[role],
    first_name: 'Morgan',
    memberships: hasMembership ? roleUsers[role].memberships.map(m => ({ ...m, pharmacy_name: site })) : [],
    pharmacies: hasMembership ? [{ id: 101, name: site }] : [],
  };
  const reads = [];
  const writes = [];
  await page.setViewportSize({ width, height: 960 });
  await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), theme);
  await page.routeWebSocket('**/*', ws => ws.close());
  await installApiFixture(page, person, async (route, { path, method, url }) => {
    if (path.endsWith('/users/ws-ticket/')) { await route.abort(); return true; }
    if (method !== 'GET' && method !== 'OPTIONS' && !path.endsWith('/users/token/refresh/')) {
      writes.push({ path, method }); await route.abort(); return true;
    }
    if (/\/dashboard\/(pharmacist|otherstaff|explorer)\/$/.test(path)) {
      reads.push({ path, workspace: url.searchParams.get('workspace'), pharmacyId: url.searchParams.get('pharmacy_id') });
      const [payload, status] = reply(reads);
      return json(route, payload, status);
    }
    if (path.endsWith('/pharmacies/')) return json(route, person.pharmacies);
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' ? route.fallback() : route.abort();
  });
  return { reads, writes };
}

test('at 320 actual worker next work outranks applications and matches', async ({ page }) => {
  const { reads, writes } = await fixture(page, { width: 320 });
  await page.goto('/dashboard/pharmacist/overview');
  const scope = page.locator('[data-worker-overview]');
  const mine = scope.getByRole('region', { name: 'My shifts', exact: true });
  const confirmed = mine.getByRole('button', { name: /Harbourview.*Confirmed/ });
  const applied = mine.getByRole('button', { name: /Rivergum Pharmacy Applied/ });
  await expect(confirmed).toBeVisible();
  expect((await confirmed.boundingBox()).y).toBeLessThan((await applied.boundingBox()).y);
  expect((await confirmed.boundingBox()).y).toBeLessThan(475);
  await expect(confirmed).toContainText('09:00–17:00');
  await expect(mine).not.toContainText('Oceanview Pharmacy');
  await expect(scope.getByRole('region', { name: 'Find work' })).toContainText('Oceanview Pharmacy');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect(reads).toEqual([{ path: '/api/v1/dashboard/pharmacist/', workspace: 'platform', pharmacyId: null }]);
  await confirmed.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/shifts\/37(?:[?#]|$)/);
  expect(writes).toEqual([]);
});

test('other staff keep scoped exact finance and invoice destination', async ({ page }) => {
  const { reads, writes } = await fixture(page, { role: 'otherstaff', width: 1440 });
  await page.goto('/dashboard/otherstaff/overview');
  const scope = page.locator('[data-worker-overview]');
  const invoices = scope.getByRole('region', { name: 'Invoices', exact: true });
  await expect(invoices).toContainText('$385.00');
  await expect(invoices).toContainText('Total billed: $1,420.00');
  const work = scope.getByRole('region', { name: 'Work summary' });
  await expect(work.getByText('Confirmed shifts', { exact: true })).toBeVisible();
  await expect(work.getByText('This week', { exact: true })).toBeVisible();
  expect(reads.at(-1)).toEqual({ path: '/api/v1/dashboard/otherstaff/', workspace: 'platform', pharmacyId: null });
  await invoices.getByRole('button', { name: 'Open invoices', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/otherstaff\/invoice(?:[?#]|$)/);
  expect(writes).toEqual([]);
});

test('genuine empty keeps zero and real availability route', async ({ page }) => {
  const { writes } = await fixture(page, { reply: () => [empty, 200] });
  await page.goto('/dashboard/pharmacist/overview');
  const scope = page.locator('[data-worker-overview]');
  await expect(scope.getByText('You don’t have any upcoming applications, offers or bookings in this workspace.')).toBeVisible();
  await expect(scope.getByText('No shifts currently match your availability and travel preferences.')).toBeVisible();
  await expect(scope.getByRole('region', { name: 'Invoices', exact: true })).toContainText('$0.00');
  await expect(scope.getByText('Not available', { exact: true })).toHaveCount(0);
  await scope.getByRole('button', { name: 'Update availability', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/availability(?:[?#]|$)/);
  expect(writes).toEqual([]);
});

test('partial response preserves known work without false empty or money', async ({ page }) => {
  await fixture(page, { reply: () => [{ shifts: populated.shifts, invoice_summary: { unpaid_count: 0 } }, 200] });
  await page.goto('/dashboard/pharmacist/overview');
  const scope = page.locator('[data-worker-overview]');
  await expect(scope.getByRole('region', { name: 'My shifts' })).toContainText('Confirmed work');
  await expect(scope.getByRole('region', { name: 'Find work' })).toContainText('We don’t have your shift matches right now');
  await expect(scope.getByRole('region', { name: 'Work summary' })).toContainText('Not available');
  const invoices = scope.getByRole('region', { name: 'Invoices' });
  await expect(invoices).toContainText('Not available');
  await expect(invoices).not.toContainText('$0.00');
  await expect(scope.getByText('Recent activity isn’t available right now.')).toBeVisible();
});

test('overview outage retries one exact scoped read without writes', async ({ page }) => {
  const { reads, writes } = await fixture(page, { reply: reads => reads.length === 1 ? [{ detail: 'Synthetic outage' }, 503] : [populated, 200] });
  await page.goto('/dashboard/pharmacist/overview');
  const scope = page.locator('[data-worker-overview]');
  await expect(scope.getByText('We couldn’t load your overview.')).toBeVisible();
  await expect(scope.getByRole('region', { name: 'Invoices' })).toHaveCount(0);
  const retry = scope.getByRole('button', { name: 'Reload overview' });
  expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(scope.getByRole('heading', { name: 'My work', exact: true })).toBeFocused();
  await expect(scope.getByRole('region', { name: 'Invoices' })).toContainText('$385.00');
  expect(reads).toEqual(Array(2).fill({ path: '/api/v1/dashboard/pharmacist/', workspace: 'platform', pharmacyId: null }));
  expect(writes).toEqual([]);
});

test('denied worker summary cannot show public fallback as worker data', async ({ page }) => {
  const { reads, writes } = await fixture(page, {
    hasMembership: false,
    reply: reads => reads.at(-1).path.endsWith('/explorer/') ? [populated, 200] : [{detail:'Synthetic denied'}, 403],
  });
  await page.goto('/dashboard/pharmacist/overview');
  const scope = page.locator('[data-worker-overview]');
  await expect(scope.getByText('This workspace’s overview isn’t available to your account.')).toBeVisible();
  await expect(scope.getByRole('region', { name: 'My shifts' })).toHaveCount(0);
  await expect(scope.getByRole('region', { name: 'Invoices' })).toHaveCount(0);
  await expect(scope.getByRole('button', { name: 'Reload overview' })).toHaveCount(0);
  await expect(scope.getByRole('button', { name: 'Browse public shifts' })).toBeVisible();
  expect(reads.map(read => read.path)).toEqual(['/api/v1/dashboard/pharmacist/', '/api/v1/dashboard/explorer/']);
  expect(writes).toEqual([]);
});

test('Explorer keeps its dedicated public-first overview', async ({ page }) => {
  const { reads, writes } = await fixture(page, { role: 'explorer' });
  await page.goto('/dashboard/explorer/overview');
  const heading = page.getByRole('heading', { name: /Welcome back, Morgan/ });
  await expect(heading).toBeVisible();
  if (process.env.CT_EXPLORER_OVERVIEW_IMAGE) {
    await page.evaluate(() => document.fonts.ready);
    await heading.locator('xpath=ancestor::section[1]').screenshot({ path: process.env.CT_EXPLORER_OVERVIEW_IMAGE, animations: 'disabled' });
  }
  await expect(page.locator('[data-worker-overview]')).toHaveCount(0);
  expect(reads.length).toBeGreaterThan(0);
  expect([...new Set(reads.map(read => read.path))]).toEqual(['/api/v1/dashboard/explorer/']);
  expect(writes).toEqual([]);
});

test('internal scope reload and roster retain the exact selected pharmacy', async ({ page }) => {
  let internalReads = 0;
  const { reads, writes } = await fixture(page, {
    reply: reads => {
      if (reads.at(-1).workspace !== 'internal') return [empty, 200];
      return ++internalReads === 1 ? [{ detail: 'Scoped synthetic outage' }, 503] : [populated, 200];
    },
  });
  await page.goto('/dashboard/pharmacist/overview');
  await page.locator('[data-worker-overview]').getByRole('region', { name: 'My shifts' }).waitFor();
  await page.getByRole('button', { name: /Select pharmacy workspace/ }).click();
  await page.getByRole('menu', { name: 'Available pharmacy workspaces' }).getByRole('menuitem', { name: /Harbourview/ }).click();
  const scope = page.locator('[data-worker-overview]');
  await expect(scope.getByText('We couldn’t load your overview.')).toBeVisible();
  await scope.getByRole('button', { name: 'Reload overview' }).click();
  await expect(scope.getByRole('region', { name: 'My shifts' })).toContainText('Confirmed work');
  await expect(scope.getByRole('button', { name: 'Browse community shifts' })).toBeVisible();
  expect(reads.filter(read => read.workspace === 'internal')).toEqual(
    Array(2).fill({ path: '/api/v1/dashboard/pharmacist/', workspace: 'internal', pharmacyId: '101' }),
  );
  await scope.getByRole('button', { name: 'Open my roster' }).click();
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/shifts\/roster\?pharmacy=101/);
  expect(writes).toEqual([]);
});

for (const [width, theme] of [[320, 'light'], [390, 'dark'], [1440, 'light']]) {
  test(`worker brand treatment stays compact and leaves confirmed work first at ${width} ${theme}`, async ({ page }) => {
    const { reads, writes } = await fixture(page, { width, theme });
    await page.goto('/dashboard/pharmacist/overview');
    const scope = page.locator('[data-worker-overview]');
    const masthead = scope.locator('[data-worker-masthead]');
    const tray = scope.locator('[data-worker-confirmed-tray]');
    const next = tray.getByRole('button', { name: /Harbourview.*Confirmed/ });
    const other = scope.getByRole('button', { name: /Rivergum Pharmacy Applied/ });
    await expect(masthead.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
    await expect(masthead.getByText('Welcome back, Morgan.', { exact: true })).toBeVisible();
    await expect(masthead.getByText('Public platform', { exact: true })).toBeVisible();
    await expect(next).toContainText('09:00–17:00');
    expect((await next.boundingBox()).y).toBeLessThan((await other.boundingBox()).y);
    expect((await next.boundingBox()).y).toBeLessThan(380);
    expect((await masthead.boundingBox()).height).toBeLessThan(120);
    expect(await masthead.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('linear-gradient');
    expect(await masthead.locator('svg').evaluate(el => el.closest('[aria-hidden]')?.getAttribute('aria-hidden'))).toBe('true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(reads).toEqual([{ path: '/api/v1/dashboard/pharmacist/', workspace: 'platform', pharmacyId: null }]);
    expect(writes).toEqual([]);
  });
}

const explorerPopulated = {
  ...populated,
  message: 'Explore pharmacy opportunities, availability and your next step.',
  community_shifts_count: 3,
  activity: [],
};

test('Explorer dashboard retries its public overview on a temporary outage', async ({ page }) => {
  const { reads, writes } = await fixture(page, {
    role: 'explorer',
    width: 320,
    reply: reads => reads.length === 1 ? [{ detail: 'Fixture unavailable' }, 503] : [explorerPopulated, 200],
  });
  await page.goto('/dashboard/explorer');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addStyleTag({ content: 'html { font-size: 130% !important; }' });
  const alert = page.getByRole('alert').filter({ hasText: 'We couldn’t load your overview.' });
  const retry = page.getByRole('button', { name: 'Reload overview', exact: true });
  await expect(alert).toBeVisible();
  expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  if (process.env.CT_OVERVIEW_AXE) {
    await page.addScriptTag({ path: process.env.CT_OVERVIEW_AXE });
    expect(await page.evaluate(async () => {
      const { violations } = await window.axe.run('[data-ct-state="error"]', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
      return violations.map(({ id }) => id);
    })).toEqual([]);
  }
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /Welcome back, Morgan/ })).toBeVisible();
  await expect(page.getByText('Public Opportunities', { exact: true })).toBeVisible();
  expect(reads).toEqual(Array(2).fill({ path: '/api/v1/dashboard/explorer/', workspace: null, pharmacyId: null }));
  expect(writes).toEqual([]);
});

test('Explorer denied overview has a real public shift destination and no futile retry', async ({ page }) => {
  const { reads, writes } = await fixture(page, {
    role: 'explorer',
    reply: () => [{ detail: 'Fixture denied' }, 403],
  });
  await page.goto('/dashboard/explorer');
  await expect(page.getByRole('alert').filter({ hasText: 'This overview isn’t available to your account.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload overview' })).toHaveCount(0);
  await expect(page.getByText('Public Opportunities', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Browse opportunities', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/explorer\/shifts\/public(?:[?#]|$)/);
  await expect(page.getByRole('heading', { name: 'Shift Centre', exact: true })).toBeVisible();
  expect(reads).toEqual([{ path: '/api/v1/dashboard/explorer/', workspace: null, pharmacyId: null }]);
  expect(writes).toEqual([]);
});

test('Explorer does not present a bare successful response as an empty dashboard', async ({ page }) => {
  const { reads, writes } = await fixture(page, {
    role: 'explorer',
    reply: reads => reads.length === 1 ? [{}, 200] : [{ ...empty, community_shifts_count: 0 }, 200],
  });
  await page.goto('/dashboard/explorer');
  await expect(page.getByRole('alert').filter({ hasText: 'We couldn’t load your overview.' })).toBeVisible();
  await expect(page.getByText('Public Opportunities', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reload overview', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Welcome back, Morgan/ })).toBeVisible();
  await expect(page.getByText('Public Opportunities', { exact: true })).toBeVisible();
  expect(reads).toEqual(Array(2).fill({ path: '/api/v1/dashboard/explorer/', workspace: null, pharmacyId: null }));
  expect(writes).toEqual([]);
});

for (const [role, paths] of [
  ['pharmacist', ['/dashboard/pharmacist', '/dashboard/pharmacist/overview']],
  ['otherstaff', ['/dashboard/otherstaff', '/dashboard/otherstaff/overview']],
]) {
  for (const path of paths) {
    test(`${path} keeps role-specific work and its branded masthead`, async ({ page }) => {
      const { reads, writes } = await fixture(page, { role, width: 390 });
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${path}/?(?:[?#]|$)`));
      const scope = page.locator('[data-worker-overview]');
      const masthead = scope.locator('[data-worker-masthead]');
      await expect(masthead.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
      await expect(scope.getByRole('region', { name: 'My shifts', exact: true })).toContainText(site);
      await expect(scope.getByRole('region', { name: 'Invoices', exact: true })).toContainText('$385.00');
      expect(await masthead.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('linear-gradient');
      expect(reads).toEqual([{ path: `/api/v1/dashboard/${role}/`, workspace: 'platform', pharmacyId: null }]);
      expect(writes).toEqual([]);
    });
  }
}

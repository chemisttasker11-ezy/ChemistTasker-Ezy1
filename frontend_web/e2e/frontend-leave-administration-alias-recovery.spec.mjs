import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const URL_PATH = '/dashboard/workforce/leave-balances';
const SCOPES = '/api/v1/workforce/leave-balance-administration/scopes/';
const RECORDS = '/api/v1/workforce/leave-balance-administration/';
const OWN = '/api/v1/workforce/leave-balances/';
const at = '2030-01-07T01:00:00Z';
const PHARMACY = { id: 101, name: 'Fixture Leave Pharmacy', timezone: 'Australia/Brisbane', capabilities: ['READ_BALANCES', 'CONFIGURE_POLICY'] };
const ownAccount = {
  account_id: 13, membership_id: 702, pharmacy_id: 101, pharmacy_name: 'Fixture Personal Pharmacy',
  worker_id: 4, worker_name: 'Fixture worker', account_code: 'ANNUAL', unit: 'hours', revision: 3,
  status: 'READY', as_of: at, opening_as_of: at, posted: '8.000000', approved_commitments: '0.000000', available: '8.000000', history: [],
};
const pageScopes = (pharmacies, next_cursor = null) => ({ pharmacies, next_cursor });
const sectionError = (page, text) => page.getByRole('alert').filter({ hasText: text });
const noAdmin = page => page.getByText(/No pharmacy currently authorizes leave administration/);
const privateEntitlement = page => page.getByText('Available: 8 hours', { exact: true });

test.use({ timezoneId: 'Australia/Sydney', reducedMotion: 'reduce' });

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Leave balance fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date(at));
  // The mocked sign-in already establishes the account; provide the matching
  // browser-session version expected by the local, read-only leave fixture.
  await page.addInitScript(() => localStorage.setItem('ct:cookie-session-version', 'fixture-leave-session'));
});

async function fixture(page, actor, readScopes, readOwn = route => json(route, [ownAccount])) {
  const trace = { scopes: [], records: [], own: [], writes: [] };
  await installApiFixture(page, actor, (route, { path, method, url }) => {
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      trace.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (method !== 'GET') return;
    if (path === SCOPES) {
      const cursor = url.searchParams.get('after');
      trace.scopes.push(cursor);
      return readScopes(route, trace.scopes.length, cursor);
    }
    if (path === OWN) {
      trace.own.push(url.search);
      return readOwn(route, trace.own.length);
    }
    if (path === RECORDS) {
      trace.records.push(url.searchParams.get('pharmacy_id'));
      return json(route, {
        pharmacy_id: 101, pharmacy_name: PHARMACY.name, timezone: PHARMACY.timezone, observed_at: at,
        capabilities: PHARMACY.capabilities, can_designate_administrators: false, next_membership_cursor: null,
        memberships: [], policies: [], accounts: [], certifications: [], sources: [], engagements: [],
      });
    }
  });
  return trace;
}

test('worker scope outage is not a no-access claim and personal entitlement stays available', async ({ page }, testInfo) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const trace = await fixture(page, roleUsers.pharmacist, async (route, count) => {
    if (count === 1) return json(route, {}, 503);
    await gate;
    return json(route, pageScopes([]));
  });
  try {
    await page.goto(URL_PATH);
    const error = sectionError(page, 'We couldn’t check pharmacy access.');
    await expect(error).toBeVisible();
    await expect(privateEntitlement(page)).toBeVisible();
    await expect(noAdmin(page)).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Authorized pharmacy' })).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 850 });
    await page.evaluate(async () => { document.documentElement.style.zoom = '1.3'; await document.fonts.ready; });
    const retry = error.getByRole('button', { name: 'Try again: check pharmacy access' });
    expect(await retry.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return rect.width >= 44 && rect.height >= 44 && rect.left >= 0 && rect.right <= window.innerWidth + 1;
    })).toBe(true);
    if (process.env.CT_AXE_SCRIPT) {
      await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
      const violations = await error.evaluate(async node => (await window.axe.run(node, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      })).violations.map(row => row.id));
      await testInfo.attach('leave-administration-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
      expect(violations).toEqual([]);
    }
    if (process.env.CT_WAVE129_LEAVE_ERROR_CAPTURE) {
      await error.screenshot({ path: process.env.CT_WAVE129_LEAVE_ERROR_CAPTURE, animations: 'disabled' });
    }
    await retry.focus();
    await expect(retry).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(retry).toBeFocused();
    await expect(retry).toHaveCSS('outline-style', 'solid');
    expect(await retry.evaluate(node => Number.parseFloat(getComputedStyle(node).outlineWidth))).toBeGreaterThan(1.3);
    await retry.press('Enter');
    await expect(noAdmin(page)).toHaveCount(0);
    await expect.poll(() => trace.scopes.length).toBe(2);
    release();
    await expect(noAdmin(page)).toBeVisible();
    await expect(privateEntitlement(page)).toBeVisible();
    await page.getByRole('link', { name: 'Open my leave requests' }).press('Enter');
    await expect(page).toHaveURL(url => url.pathname === '/dashboard/my-leave');
    await expect(page.getByRole('heading', { name: 'My Leave', exact: false })).toBeVisible();
    expect(trace.scopes).toEqual([null, null]);
    expect(trace.records).toEqual([]);
    expect(trace.writes).toEqual([]);
  } finally {
    release();
  }
});

test('owner’s previously authorised administration is disabled while rechecking and removed on denial', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const trace = await fixture(page, roleUsers.owner, async (route, count) => {
    if (count === 1) return json(route, pageScopes([PHARMACY]));
    await gate;
    return json(route, {}, 403);
  });
  try {
    await page.goto(URL_PATH);
    await expect(page.getByRole('heading', { name: PHARMACY.name })).toBeVisible();
    const record = page.getByRole('button', { name: 'Record operation' });
    await expect(record).toBeEnabled();
    await page.getByRole('button', { name: 'Refresh leave balances' }).first().press('Enter');
    await expect.poll(() => trace.scopes.length).toBe(2);
    await expect(record).toBeDisabled();
    release();
    const denial = sectionError(page, 'Your current account can’t open pharmacy leave administration.');
    await expect(denial).toBeVisible();
    await expect(record).toHaveCount(0);
    await expect(page.getByRole('heading', { name: PHARMACY.name })).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Authorized pharmacy' })).toHaveCount(0);
    await expect(noAdmin(page)).toHaveCount(0);
    await expect(privateEntitlement(page)).toBeVisible();
    await expect(denial.getByRole('link', { name: 'Open my leave requests' })).toHaveAttribute('href', '/dashboard/my-leave');
    expect(trace.scopes).toEqual([null, null]);
    expect(trace.records).toEqual(['101']);
    expect(trace.writes).toEqual([]);
  } finally {
    release();
  }
});

test('paging outage retries the exact cursor without switching the previously verified pharmacy', async ({ page }) => {
  const trace = await fixture(page, roleUsers.owner, (route, count, cursor) => {
    if (count === 1) return json(route, pageScopes([PHARMACY], 101));
    if (count === 2) return json(route, {}, 503);
    expect(cursor).toBe('101');
    return json(route, pageScopes([{ ...PHARMACY, id: 102, name: 'Fixture Secondary Pharmacy' }]));
  });
  await page.goto(URL_PATH);
  await expect(page.getByRole('heading', { name: PHARMACY.name })).toBeVisible();
  await page.getByRole('button', { name: 'Load more authorized pharmacies' }).press('Enter');
  const error = sectionError(page, 'We couldn’t load more authorised pharmacies.');
  await expect(error).toBeVisible();
  await expect(page.getByRole('heading', { name: PHARMACY.name })).toBeVisible();
  await error.getByRole('button', { name: 'Try again: check pharmacy access' }).press('Enter');
  await expect(error).toHaveCount(0);
  await expect(page.getByRole('heading', { name: PHARMACY.name })).toBeVisible();
  await page.getByRole('combobox', { name: 'Authorized pharmacy' }).press('Enter');
  await expect(page.getByRole('option', { name: 'Fixture Secondary Pharmacy' })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(trace.scopes).toEqual([null, '101', '101']);
  expect(trace.records).toEqual(['101']);
  expect(trace.writes).toEqual([]);
});

test('a personal read failure is not an authoritative empty decision and does not hide verified pharmacy access', async ({ page }) => {
  const trace = await fixture(page, roleUsers.owner, route => json(route, pageScopes([PHARMACY])),
    (route, count) => count === 1 ? json(route, {}, 503) : json(route, [ownAccount]));
  await page.goto(URL_PATH);
  const error = sectionError(page, 'We couldn’t load your own recorded balances.');
  await expect(error).toBeVisible();
  await expect(page.getByText(/An authoritative leave balance is not available yet/)).toHaveCount(1);
  // The one authoritative empty notice is for the selected pharmacy fixture,
  // not the personal section, which has a separately recoverable failure.
  await expect(page.getByRole('heading', { name: PHARMACY.name })).toBeVisible();
  await error.getByRole('button', { name: 'Try again: load my balances' }).press('Enter');
  await expect(privateEntitlement(page)).toBeVisible();
  await expect(error).toHaveCount(0);
  expect(trace.scopes).toEqual([null, null]);
  expect(trace.records).toEqual(['101']);
  expect(trace.writes).toEqual([]);
});

test('healthy owner alias retains the registered balance and optional payroll guidance', async ({ page }) => {
  const trace = await fixture(page, roleUsers.owner, route => json(route, pageScopes([PHARMACY])));
  await page.goto(URL_PATH);
  await expect(page.getByRole('heading', { name: PHARMACY.name })).toBeVisible();
  await expect(privateEntitlement(page)).toBeVisible();
  await expect(page.getByText(/Payroll connection is optional/)).toBeVisible();
  if (process.env.CT_WAVE129_LEAVE_CAPTURE) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({ path: process.env.CT_WAVE129_LEAVE_CAPTURE, animations: 'disabled' });
  }
  expect(trace.scopes).toEqual([null]);
  expect(trace.records).toEqual(['101']);
  expect(trace.writes).toEqual([]);
});

import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const baseline = process.env.CT_DETAIL_BASELINE === '1';
const axe = process.env.CT_DETAIL_AXE;
const detailId = 825;
const mainName = 'Synthetic Northbank Pharmacy';
const publicName = 'Synthetic Coastal Pharmacy';
const detailPath = `/api/v1/shifts/${detailId}/`;
const publicPath = '/api/v1/public-shifts/';
const detail = (id, name) => ({
  id, role_needed: 'TECHNICIAN', visibility: 'PLATFORM',
  eligibility: { eligible: true }, employment_type: 'LOCUM', fixed_rate: '65.00', rate_type: 'FIXED',
  pharmacy_detail: { id: 99 + id, name, suburb: 'Redcliffe', state: 'QLD', timezone: 'Australia/Brisbane' },
  slots: [{ id: id + 100, date: '2099-03-12', start_time: '09:00:00', end_time: '17:00:00', rate: '65.00' }],
});
const cases = [
  { role: 'otherstaff', width: 320, height: 820, scale: 165, theme: 'light' },
  { role: 'explorer', width: 1440, height: 900, scale: 100, theme: 'dark' },
];
const list = results => ({ results, count: results.length, next: null, previous: null });

async function open(page, baseURL, c, options = {}) {
  const { status = 200, held, malformed, ancillaryFailure } = options;
  const audit = { details: [], markers: [], public: [], writes: [] };
  await page.setViewportSize({ width: c.width, height: c.height });
  await page.clock.setFixedTime(new Date('2026-12-06T05:00:00Z'));
  await page.addInitScript(theme => localStorage.setItem('ct-theme-mode', theme), c.theme);
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin
    ? route.fallback() : route.abort());
  await installApiFixture(page, roleUsers[c.role], async (route, { path, method, url }) => {
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      audit.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === detailPath) {
      audit.details.push(path);
      if (audit.details.length > 1 && held) await held;
      return status === 200 || audit.details.length > 1
        ? json(route, detail(detailId, mainName))
        : json(route, { detail: 'Synthetic private failure detail' }, status);
    }
    if (path === publicPath) {
      audit.public.push(Object.fromEntries(url.searchParams));
      return json(route, list([detail(918, publicName)]));
    }
    if (/\/(shift-interests|shift-rejections)\/$/.test(path)) {
      audit.markers.push([path, url.searchParams.get('user') ?? url.searchParams.get('user_id')]);
      if (ancillaryFailure && path.endsWith('/shift-interests/')
        && audit.markers.filter(([marker]) => marker === path).length === 1)
        return json(route, { detail: 'Synthetic auxiliary record missing' }, 404);
      return json(route, list([]));
    }
    if (/\/(pharmacist|otherstaff)\/onboarding\/me\/$/.test(path))
      return json(route, { verified: true, ahpra_verified: true, role_type: 'TECHNICIAN' });
  });
  await page.goto(`/dashboard/${c.role}/shifts/${malformed ? 'invalid' : detailId}`, { waitUntil: 'domcontentloaded' });
  if (c.scale !== 100) await page.addStyleTag({ content: `html { font-size: ${c.scale}% !important; }` });
  return audit;
}

async function plate(page, info, name, subject) {
  if (!process.env.CT_DETAIL_CAPTURE) return;
  await page.evaluate(() => document.fonts.ready);
  if (subject) await subject.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
}
async function checkAxe(page, card) {
  if (!axe || baseline) return;
  await page.addScriptTag({ path: axe });
  expect(await card.evaluate(async elm => (await window.axe.run(elm, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  })).violations.map(v => v.id))).toEqual([]);
}

for (const c of cases) {
  test(`${c.role} unavailable or missing link has a same-role browse destination at ${c.width}`, async ({ page, baseURL }, info) => {
    const audit = await open(page, baseURL, c, { status: c.role === 'otherstaff' ? 403 : 404 });
    if (baseline) {
      await expect(page.getByText('Go Back', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Go Back', exact: true })).toHaveCount(0);
      await expect(page.getByText('Synthetic private failure detail')).toBeVisible();
      await plate(page, info, 'terminal');
    } else {
      const state = page.locator('[data-ct-state="empty"]').filter({ hasText: 'This shift is unavailable' });
      const button = state.getByRole('button', { name: 'Browse public shifts' });
      await expect(state.getByRole('heading', { name: 'This shift is unavailable', level: 2 })).toBeVisible();
      await expect(page.getByText('Synthetic private failure detail')).toHaveCount(0);
      await expect(state.getByRole('button', { name: 'Reload shift' })).toHaveCount(0);
      await checkAxe(page, state);
      await plate(page, info, 'terminal', state);
      await button.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(button).toBeFocused();
      await plate(page, info, 'terminal-keyboard', button);
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(new RegExp(`/dashboard/${c.role}/shifts/public(?:\\?|$)`));
      await expect(page.getByText(publicName, { exact: true }).first()).toBeVisible();
      expect(audit.public).toHaveLength(1);
      expect(audit.public[0].pharmacy).toBeUndefined();
    }
    expect(audit.details).toEqual([detailPath]);
    expect(audit.writes).toEqual([]);
  });

  test(`${c.role} outage retries the same shift once without activating an application at ${c.width}`, async ({ page, baseURL }, info) => {
    let release;
    const held = new Promise(resolve => { release = resolve; });
    const audit = await open(page, baseURL, c, { status: 503, held });
    try {
      if (baseline) {
        await expect(page.getByText('Request failed with status 503')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Reload shift' })).toHaveCount(0);
        await plate(page, info, 'retry');
        expect(audit.details).toEqual([detailPath]);
      } else {
        const state = page.locator('[data-ct-state="error"]').filter({ hasText: 'We couldn’t load this shift' });
        const button = state.getByRole('button', { name: 'Reload shift' });
        await expect(button).toBeVisible();
        await expect(page.getByText(/Synthetic private failure detail|Request failed with status/)).toHaveCount(0);
        await checkAxe(page, state);
        await plate(page, info, 'retry', state);
        await button.focus();
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        await expect(page.getByText('Checking this shift…', { exact: true })).toBeVisible();
        await expect(button).toBeFocused();
        expect(audit.details).toEqual([detailPath, detailPath]);
        release();
        await expect(page.getByText(mainName, { exact: true }).first()).toBeVisible();
        await expect(page.locator('[aria-label="Shift details"][tabindex="-1"]')).toBeFocused();
        await expect(page).toHaveURL(new RegExp(`/dashboard/${c.role}/shifts/${detailId}(?:\\?|$)`));
        expect(audit.public).toEqual([]);
      }
      expect(audit.writes).toEqual([]);
    } finally { release(); }
  });

  test(`${c.role} healthy exact shift details control at ${c.width}`, async ({ page, baseURL }, info) => {
    const audit = await open(page, baseURL, c);
    await expect(page.getByText(mainName, { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Shift Details', { exact: true }).first()).toBeVisible();
    await plate(page, info, 'healthy');
    expect(audit.details).toEqual([detailPath]);
    expect(audit.writes).toEqual([]);
  });
}

test('a malformed Other Staff shift link offers public shifts without a detail read', async ({ page, baseURL }, info) => {
  const audit = await open(page, baseURL, cases[0], { malformed: true });
  if (baseline) {
    await expect(page.getByText('Invalid shift identifier.')).toBeVisible();
    await plate(page, info, 'malformed');
  } else {
    await expect(page.getByRole('heading', { name: 'This shift is unavailable' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Browse public shifts' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reload shift' })).toHaveCount(0);
    await plate(page, info, 'malformed');
  }
  expect(audit.details).toEqual([]);
  expect(audit.writes).toEqual([]);
});

test('an auxiliary interest lookup 404 is not a terminal shift result', async ({ page, baseURL }, info) => {
  const audit = await open(page, baseURL, cases[0], { ancillaryFailure: true });
  if (baseline) {
    await expect(page.getByText('Synthetic auxiliary record missing')).toBeVisible();
  } else {
    const state = page.locator('[data-ct-state="error"]').filter({ hasText: 'We couldn’t load this shift' });
    const button = state.getByRole('button', { name: 'Reload shift' });
    await expect(button).toBeVisible();
    await expect(page.getByText('This shift is unavailable')).toHaveCount(0);
    await expect(page.getByText('Synthetic auxiliary record missing')).toHaveCount(0);
    await plate(page, info, 'auxiliary-error', state);
    await button.press('Enter');
    await expect(page.getByText(mainName, { exact: true }).first()).toBeVisible();
    expect(audit.details).toEqual([detailPath, detailPath]);
  }
  expect(audit.writes).toEqual([]);
});

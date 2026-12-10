import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const appPath = '/dashboard/pharmacist/availability';
const regular = { id: 1501, date: '2026-12-18', is_all_day: false, is_recurring: false, is_unavailable: false,
  start_time: '09:00:00', end_time: '15:00:00', notify_new_shifts: true, notes: 'Synthetic December cover preferred',
  recurring_days: [], recurring_end_date: null, updated_at: '2026-12-03T06:22:00Z' };
const dateOff = { id: 1502, date: '2026-12-22', is_all_day: true, is_recurring: false, is_unavailable: true,
  start_time: '00:00:00', end_time: '23:59:00', notify_new_shifts: false, notes: '', recurring_days: [],
  recurring_end_date: null, updated_at: '2026-12-03T06:23:00Z' };
const label = new Intl.DateTimeFormat('en-AU', { dateStyle: 'full', timeZone: 'UTC' });
const dayLabel = date => label.format(new Date(date + 'T12:00:00Z'));
const day = (calendar, date) => calendar.getByRole('button', { name: dayLabel(date), exact: true });
const before = process.env.CT_CALENDAR_BASELINE === '1';
const snapshots = process.env.CT_CALENDAR_SCREENSHOTS === '1';

async function mount(page, baseURL, theme) {
  const origin = new URL(baseURL).origin;
  const observations = { reads: [], writes: [], blocked: [], errors: [] };
  page.on('pageerror', error => observations.errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', request => {
    const url = new URL(request.request().url());
    if (url.origin === origin || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return request.fallback();
    observations.blocked.push(url.origin);
    return request.abort('blockedbyclient');
  });
  await installApiFixture(page, roleUsers.pharmacist, (request, { path, method, url }) => {
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      observations.writes.push({ path, method });
      return json(request, { detail: 'Fixture blocks all writes' }, 405);
    }
    if (path === '/api/v1/user-availability/') {
      observations.reads.push({ path, method, query: Object.fromEntries(url.searchParams) });
      return json(request, { count: 2, next: null, previous: null, results: [regular, dateOff] });
    }
    if (path.endsWith('/personal-calendar/busy/')) return json(request, { account_id: 4, busy: [] });
    if (path.endsWith('/personal-calendar/work/')) return json(request, { account_id: 4, work: [] });
  });
  // Register after installApiFixture: its broad API pattern also matches
  // Google's /maps/api/... scripts. This calendar coverage never calls Maps.
  await page.route(/^https:\/\/maps\.(?:googleapis\.com|gstatic\.com)\//, route => route.abort('blockedbyclient'));
  return observations;
}

async function capture(page, testInfo, calendar, state, options) {
  if (!snapshots) return;
  const { theme, width } = options;
  await page.evaluate(() => document.fonts.ready);
  await calendar.scrollIntoViewIfNeeded();
  const layout = await calendar.evaluate((element) => {
    const base = element.getBoundingClientRect();
    const calc = (node) => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return { x: rect.x - base.x, y: rect.y - base.y, w: rect.width, h: rect.height, ink: style.color,
        bg: style.backgroundColor, opacity: style.opacity, outline: style.outlineColor, outlineWidth: style.outlineWidth,
        focus: node === document.activeElement, pressed: node.getAttribute('aria-pressed') };
    };
    const buttons = element.querySelectorAll('button.MuiButton-root');
    const header = [...element.querySelectorAll('.MuiTypography-root')].find(node => node.textContent === 'December 2026');
    return { container: calc(element), header: calc(header), weekday: calc(element.querySelector('span.MuiTypography-caption')),
      nav: calc(element.querySelector('button.MuiIconButton-root')), normal: calc(buttons[2]), previous: calc(buttons[0]),
      next: calc(buttons[41]), selected: calc(buttons[8]), saved: calc(buttons[18]), preview: calc(buttons[21]),
      overflow: document.documentElement.scrollWidth - innerWidth };
  });
  let axe;
  if (!before && process.env.CT_CALENDAR_AXE_FILE && state === 'selected-focus') {
    await page.addScriptTag({ path: process.env.CT_CALENDAR_AXE_FILE });
    axe = await page.evaluate(async () => {
      const scan = await globalThis.axe.run('[aria-label="Availability calendar"]', {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      });
      return { violations: scan.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })),
        incomplete: scan.incomplete.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })) };
    });
    expect(axe.violations).toEqual([]);
  }
  await writeFile(testInfo.outputPath(state + '.json'), JSON.stringify({ theme, width, layout, axe }, null, 2));
  await calendar.screenshot({ path: testInfo.outputPath(state + '.png'), animations: 'disabled' });
  if (state === 'selected-focus') {
    await page.screenshot({ path: testInfo.outputPath(state + '-viewport.png'), animations: 'disabled' });
  }
}

for (const theme of ['light', 'dark']) for (const width of [320, 390, 1440]) {
  test(`availability calendar geometry and controls at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    const facts = await mount(page, baseURL, theme);
    await page.goto(appPath);
    const month = page.getByText('December 2026', { exact: true });
    await expect(month).toBeVisible();
    await expect(page.getByText(regular.notes)).toBeVisible();
    const calendar = before ? month.locator('xpath=../..') : page.getByRole('group', { name: 'Availability calendar' });
    const dates = calendar.locator('button.MuiButton-root');
    const input = page.getByLabel('Date', { exact: true });
    await expect(dates).toHaveCount(42);
    await expect(input).toHaveValue('');
    await calendar.scrollIntoViewIfNeeded();
    await capture(page, testInfo, calendar, 'base', { theme, width });

    await dates.nth(8).click();
    await expect(input).toHaveValue('2026-12-08');
    if (!before) await expect(dates.nth(8)).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(1, 130);
    await dates.nth(2).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(dates.nth(2)).toBeFocused();
    expect(await dates.nth(2).evaluate(node => node.matches(':focus-visible'))).toBe(true);
    if (snapshots) await page.waitForTimeout(350); // Show the actual settled old focus pulse, if any.
    if (!before) {
      await expect(dates.nth(2)).toHaveCSS('outline-width', '2px');
      await expect(dates.nth(2).locator('.MuiTouchRipple-ripplePulsate')).toHaveCount(0);
    }
    await capture(page, testInfo, calendar, 'selected-focus', { theme, width });
    await page.keyboard.press('Enter');

    if (before) {
      await expect(input).toHaveValue('2026-12-08');
    } else {
      await expect(day(calendar, '2026-12-02')).toHaveAttribute('aria-pressed', 'true');
      await expect(input).toHaveValue('2026-12-02');
      await page.keyboard.press('Space');
      await expect(day(calendar, '2026-12-02')).toHaveAttribute('aria-pressed', 'false');
      await expect(input).toHaveValue('2026-12-08');
      await day(calendar, '2026-12-08').click({ button: 'right' });
      await expect(input).toHaveValue('2026-12-08');
      await day(calendar, '2026-12-08').click();
      await expect(input).toHaveValue('');
      await day(calendar, '2026-11-30').click();
      await expect(input).toHaveValue('2026-11-30');
      await expect(month).toBeVisible();
      await day(calendar, '2026-11-30').click();
      await day(calendar, '2027-01-10').click();
      await expect(input).toHaveValue('2027-01-10');
      await day(calendar, '2027-01-10').click();

      const locations = await Promise.all(['2026-12-09', '2026-12-10', '2026-12-11'].map(date => day(calendar, date).boundingBox()));
      const move = ({ x, y, width: w, height }) => page.mouse.move(x + w / 2, y + height / 2);
      await move(locations[0]);
      await page.mouse.down();
      await move(locations[1]);
      await move(locations[2]);
      await page.mouse.up();
      for (const date of ['2026-12-09', '2026-12-10', '2026-12-11']) {
        await expect(day(calendar, date)).toHaveAttribute('aria-pressed', 'true');
      }
      await expect(input).toHaveValue('2026-12-09');
      await day(calendar, '2026-12-12').hover();
      await expect(day(calendar, '2026-12-12')).toHaveAttribute('aria-pressed', 'false');
      await expect(calendar.getByRole('button', { name: dayLabel('2026-12-18') + ', saved availability' })).toBeVisible();
      await expect(day(calendar, '2026-12-22')).toBeVisible();

      const previous = calendar.getByRole('button', { name: 'Previous month' });
      const next = calendar.getByRole('button', { name: 'Next month' });
      const arrows = await Promise.all([previous.boundingBox(), next.boundingBox()]);
      const dimensions = await dates.evaluateAll(nodes => nodes.map(node => ({ w: node.getBoundingClientRect().width, h: node.getBoundingClientRect().height })));
      for (const arrow of arrows) { expect(arrow.width).toBeGreaterThanOrEqual(44); expect(arrow.height).toBeGreaterThanOrEqual(44); }
      expect(dimensions.every(({ w, h }) => w >= (width >= 1440 ? 44 : 24) && h >= (width >= 1440 ? 44 : 38))).toBe(true);
      await previous.focus();
      await page.keyboard.press('Enter');
      await expect(calendar.getByText('November 2026', { exact: true })).toBeVisible();
      await expect(previous).toBeFocused();
      await next.click();
      await expect(month).toBeVisible();
      await expect(dates).toHaveCount(42);
      await expect(input).toHaveValue('2026-12-09');

      await page.getByRole('button', { name: 'Recurring availability' }).click();
      await page.getByLabel('Start date', { exact: true }).fill('2026-12-18');
      await page.getByLabel('End date', { exact: true }).fill('2026-12-28');
      await page.getByRole('button', { name: 'Mon', exact: true }).click();
      await expect(calendar.getByRole('button', { name: dayLabel('2026-12-21') + ', recurring preview' })).toBeVisible();
      await capture(page, testInfo, calendar, 'recurring', { theme, width });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(facts.reads).toEqual([{ path: '/api/v1/user-availability/', method: 'GET', query: { page: '1' } }]);
    expect(facts.writes).toEqual([]);
    expect(facts.errors).toEqual([]);
    expect([...new Set(facts.blocked)]).toEqual([]);
    if (snapshots) await writeFile(testInfo.outputPath('facts.json'), JSON.stringify(facts, null, 2));
  });
}

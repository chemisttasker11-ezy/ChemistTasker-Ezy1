import { writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const appPath = '/dashboard/my-hours?timesheet=81';
const historyPath = '/api/v1/workforce/my-hours/';
const detailPath = '/api/v1/workforce/timesheets/81/';
const correctionsPath = detailPath + 'correction-requests/';
const worker = { id: roleUsers.pharmacist.id, name: 'Casey Sample' };
const iso = date => date.toISOString().slice(0, 10);
const beforeDays = (date, days) => new Date(date.getTime() - days * 86400000);
const row = (id, date) => ({
  id, worker, pharmacy: { id: 101, name: id === 81 ? 'Harbour View Pharmacy' : 'Fictional North Bay Pharmacy' },
  membership_id: 702, period_id: id + 800, start_date: iso(date), end_date: iso(beforeDays(date, -6)), status: 'APPROVED',
  needs_rebuild: false, revision_number: 3, rostered_minutes: 450, worked_minutes: 405, reviewed_minutes: 405,
  planned_break_minutes: 30, approved_leave_minutes: 0, contracted_minutes: null, blocking_checks: 0,
  warning_checks: 0, generated_blocking_checks: 0, generated_warning_checks: 0, comments_count: 0,
});
const older = row(81, new Date('2025-11-17T00:00:00Z'));
const recent = Array.from({ length: 50 }, (_, i) => row(301 - i, beforeDays(new Date('2026-11-23T00:00:00Z'), i * 7)));
const detail = { ...older, period_status: 'OPEN', period_timezone: 'Australia/Brisbane', snapshot: {
  period: { start_date: older.start_date, end_date: older.end_date, timezone: 'Australia/Brisbane' }, pharmacy: older.pharmacy,
  days: [{ date: older.start_date, assignment_id: 1101, session_id: 515,
    rostered_start: older.start_date + 'T09:00:00+10:00', rostered_end: older.start_date + 'T16:30:00+10:00',
    actual_start: older.start_date + 'T09:00:00+10:00', actual_end: older.start_date + 'T16:15:00+10:00',
    worked_minutes: 405, planned_break_minutes: 30, recorded_break_minutes: 30 }], leave: [],
}, checks: [], comments: [], effective_blocking_checks: 0, effective_warning_checks: 0 };
const deferred = () => { let release; const pending = new Promise(resolve => { release = resolve; }); return { pending, release }; };
const region = page => page.getByRole('region', { name: 'Timesheet link' });
const retry = page => region(page).getByRole('button', { name: 'Retry timesheet link', exact: true });
const unavailable = page => page.getByRole('alert').filter({ hasText: 'That timesheet is not available in your own history.' });
const details = page => page.getByRole('button', { name: 'Review details', exact: true });
const close = page => page.getByRole('button', { name: 'Close timesheet' });
const read = { path: historyPath, method: 'GET', query: { history: '1' } };
const linkRead = { ...read, query: { history: '1', timesheet_id: '81' } };
const detailRead = { path: detailPath, method: 'GET', query: { own_only: '1' } };
const correctionRead = { path: correctionsPath, method: 'GET', query: {} };

async function mount(page, baseURL, theme, resolveLink) {
  const origin = new URL(baseURL).origin;
  const facts = { reads: [], writes: [], blocked: [], errors: [] };
  page.on('pageerror', error => facts.errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', request => {
    const url = new URL(request.request().url());
    if (url.origin === origin || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return request.fallback();
    facts.blocked.push(url.origin);
    return request.abort('blockedbyclient');
  });
  let chosenReads = 0, ownVerified = false;
  await installApiFixture(page, roleUsers.pharmacist, async (request, { path, method, url }) => {
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      facts.writes.push({ method, path });
      return json(request, { detail: 'Fixture permits no writes' }, 405);
    }
    const query = Object.fromEntries(url.searchParams);
    if (![historyPath, detailPath, correctionsPath].includes(path)) return;
    facts.reads.push({ path, method, query });
    if (path === historyPath) {
      if (query.timesheet_id) {
        const result = await resolveLink(++chosenReads);
        ownVerified = result === 'owned';
        if (result === 'owned' || result === 'missing') return json(request, { items: ownVerified ? [older] : [], next_cursor: null });
        return json(request, { detail: 'Synthetic unavailable response' }, result);
      }
      if (query.cursor) return json(request, { items: [], next_cursor: null });
      return json(request, { items: recent, next_cursor: 'fixture-opaque-history-cursor' });
    }
    if (!ownVerified) return json(request, { detail: 'Unproven fixture read.' }, 403);
    return path === detailPath ? json(request, detail) : json(request, { timesheet_id: 81, contexts: [], requests: [] });
  });
  return facts;
}

const prefrozen = process.env.CT_MY_HOURS_SCREENSHOTS === '1';
async function capture(page, testInfo, name, facts, scan = false) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (!prefrozen) return;
  await page.evaluate(() => document.fonts.ready);
  let axe, focus;
  if (scan && process.env.CT_MY_HOURS_AXE_FILE) {
    await page.addScriptTag({ path: process.env.CT_MY_HOURS_AXE_FILE });
    axe = await page.evaluate(async () => {
      const scan = await globalThis.axe.run('section[aria-label="Timesheet link"]', {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      });
      return { violations: scan.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })),
        incomplete: scan.incomplete.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })) };
    });
    expect(axe.violations).toEqual([]);
  }
  if (name === 'retry-keyboard' || name === 'retry-loading') focus = await (name === 'retry-keyboard' ? retry(page) : region(page)).evaluate(target => {
    const style = getComputedStyle(target);
    return { rect: target.getBoundingClientRect().toJSON(), foreground: style.color, outlineColor: style.outlineColor,
      outlineWidth: style.outlineWidth, outlineOffset: style.outlineOffset };
  });
  await writeFile(testInfo.outputPath(name + '.json'), JSON.stringify({ ...facts, overflow, axe, focus }, null, 2));
  await page.screenshot({ path: testInfo.outputPath(name + '.png'), animations: 'disabled' });
}

async function assertDetail(page) {
  await expect(page.getByRole('heading', { name: worker.name, exact: true })).toBeVisible();
  await expect(page.getByText('Version 3', { exact: true })).toBeVisible();
  await expect(page.getByText(/17 Nov 2025.*23 Nov 2025.*Harbour View Pharmacy/)).toBeVisible();
  await expect(page.getByText('7 h 30 min', { exact: true }).last()).toBeVisible();
  await expect(page.getByText('6 h 45 min', { exact: true }).last()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recalculate' })).toHaveCount(0);
}

const safe = facts => {
  expect(facts.writes).toEqual([]);
  expect(facts.errors).toEqual([]);
  expect(facts.blocked).toEqual([]);
};

for (const theme of ['light', 'dark']) for (const width of [390, 1440]) {
  test(`worker link retries only the chosen ID at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    const gate = deferred();
    const facts = await mount(page, baseURL, theme, async n => {
      if (n < 3) return 503;
      await gate.pending;
      return 'owned';
    });
    await page.goto(appPath);
    await expect(retry(page)).toBeInViewport({ ratio: 1 });
    expect((await retry(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
    await expect(close(page)).toHaveCount(0);
    await expect(details(page)).toHaveCount(50);
    await capture(page, testInfo, 'failed', facts, true);
    await retry(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(retry(page)).toBeFocused();
    await expect(retry(page)).toHaveCSS('outline-width', '2px');
    await expect(retry(page).locator('.MuiTouchRipple-ripplePulsate')).toHaveCount(0);
    await capture(page, testInfo, 'retry-keyboard', facts, true);
    await page.keyboard.press('Enter');
    await expect(retry(page)).toBeVisible();
    await expect(region(page)).toBeFocused();
    expect(facts.reads).toEqual([read, linkRead, linkRead]);
    await page.keyboard.press('Tab');
    await expect(retry(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(region(page).getByRole('status')).toHaveText('Checking this timesheet link…');
    await expect(region(page)).toBeFocused();
    await expect(region(page)).toHaveCSS('outline-width', '2px');
    await expect(details(page)).toHaveCount(50);
    await expect(close(page)).toHaveCount(0);
    await capture(page, testInfo, 'retry-loading', facts);
    gate.release();
    await assertDetail(page);
    await expect.poll(() => facts.reads.length).toBe(6);
    expect(facts.reads.slice(0, 4)).toEqual([read, linkRead, linkRead, linkRead]);
    expect(facts.reads.slice(4)).toEqual(expect.arrayContaining([detailRead, correctionRead]));
    await capture(page, testInfo, 'recovered-detail', facts);
    await close(page).click();
    await expect(region(page)).toBeFocused();
    await expect(details(page)).toHaveCount(50);
    await expect(page).toHaveURL(appPath);
    await page.keyboard.press('Tab');
    const reopen = region(page).getByRole('button', { name: 'Review linked timesheet', exact: true });
    await expect(reopen).toBeFocused();
    await capture(page, testInfo, 'return-to-history', facts);
    await page.keyboard.press('Enter');
    await assertDetail(page);
    await expect.poll(() => facts.reads.length).toBe(8);
    expect(facts.reads.slice(6)).toEqual(expect.arrayContaining([detailRead, correctionRead]));
    safe(facts);
  });

  for (const result of ['owned', 'missing', 403]) {
    test(`worker link ${result} control at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
      await page.setViewportSize({ width, height: 960 });
      const facts = await mount(page, baseURL, theme, async () => result);
      await page.goto(appPath);
      if (result === 'owned') {
        await assertDetail(page);
        await expect.poll(() => facts.reads.length).toBe(4);
        expect(facts.reads.slice(2)).toEqual(expect.arrayContaining([detailRead, correctionRead]));
      } else {
        await expect(unavailable(page)).toBeVisible();
        await expect(close(page)).toHaveCount(0);
        await expect(details(page)).toHaveCount(50);
        expect(facts.reads).toHaveLength(2);
      }
      expect(facts.reads.slice(0, 2)).toEqual([read, linkRead]);
      await expect(retry(page)).toHaveCount(0);
      await expect(page).toHaveURL(appPath);
      safe(facts);
      await capture(page, testInfo, result === 'owned' ? 'loaded' : result === 'missing' ? 'unavailable' : 'denied', facts);
    });
  }
}

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const evidence = process.env.CT_PERIOD_INLINE_EVIDENCE;
const routeURL = '/dashboard/workforce/timesheets?pharmacy_id=101';
const periodsURL = '/api/v1/workforce/timesheet-periods/';
const timesheetsURL = '/api/v1/workforce/timesheets/';
const pharmacy = { id: 101, name: 'Scope Pharmacy', timezone: 'Australia/Brisbane' };
const periods = [
  { id: 501, pharmacy_id: 101, start_date: '2026-11-09', end_date: '2026-11-22', status: 'OPEN' },
  { id: 502, pharmacy_id: 101, start_date: '2026-11-23', end_date: '2026-12-06', status: 'OPEN' },
  { id: 503, pharmacy_id: 101, start_date: '2026-10-26', end_date: '2026-11-08', status: 'OPEN' },
];

const timesheet = periodId => ({
  id: periodId + 100, period_id: periodId,
  worker: { id: periodId + 10, name: periodId === 501 ? 'Earlier Period Worker' : 'Selected Period Worker' },
  pharmacy, status: 'NEEDS_REVIEW',
  worked_minutes: 420, rostered_minutes: 450, reviewed_minutes: 0, contracted_minutes: null,
  approved_leave_minutes: 0, blocking_checks: 0, warning_checks: 0, comments_count: 0, needs_rebuild: false,
});
const manager = { ...roleUsers.admin, admin_assignments: roleUsers.admin.admin_assignments.map(row => ({
  ...row, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'],
})) };

test.use({ timezoneId: 'Australia/Brisbane', reducedMotion: 'reduce' });
async function capture(locator, width, state) {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await locator.evaluate(() => document.fonts.ready);
  await locator.screenshot({ path: path.join(evidence, `${width}-${state}.png`), animations: 'disabled' });
}

for (const width of [320, 1440]) {
  test(`selected pharmacy timesheet period outages and filters are recoverable without writes at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 960 });
    // Assets and synthetic API requests are only allowed through the local app fixture.
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin !== new URL(baseURL).origin) return route.abort();
      return route.fallback();
    });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    const reads = [], writes = [];
    let selectedFailed = false;
    await installApiFixture(page, manager, async (route, { method, path, url }) => {
      if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, [pharmacy]);
      if (!path.startsWith(periodsURL) && !path.startsWith(timesheetsURL)) return;
      if (method !== 'GET') {
        writes.push([method, path]);
        return json(route, { error: 'Mutations not allowed in this read-only fixture' }, 405);
      }
      if (path === periodsURL) {
        reads.push(['list-periods', Number(url.searchParams.get('pharmacy_id'))]);
        return json(route, periods);
      }
      const summaryMatch = path.match(/\/timesheet-periods\/(\d+)\/summary\/$/);
      if (summaryMatch) {
        const periodId = Number(summaryMatch[1]);
        reads.push(['summary', periodId]);
        return json(route, { period_id: periodId, pharmacy_id: 101, total_timesheets: Number(periodId !== 503), blocking_timesheets: 0,
          warning_checks: 0, pending_leave_requests: 0, open_sessions: 0, ready_timesheets: 0 });
      }
      if (path === timesheetsURL) {
        const periodId = Number(url.searchParams.get('period_id'));
        const search = url.searchParams.get('search');
        const status = url.searchParams.get('status');
        reads.push(['workers', periodId, search, status]);
        if (periodId === 502 && !selectedFailed) {
          selectedFailed = true;
          return json(route, { error: 'Synthetic selected-period failure' }, 503);
        }
        return json(route, periodId === 503 || search || status ? [] : [timesheet(periodId)]);
      }
    });

    await page.goto(routeURL);
    const workers = page.getByRole('region', { name: 'Workers' });
    const period = page.getByRole('combobox', { name: 'Period' });
    const search = workers.getByRole('textbox', { name: 'Search worker' });
    const status = workers.getByRole('combobox', { name: 'Status' });
    await expect(workers.getByRole('button', { name: /Review Earlier Period Worker/ })).toBeVisible();
    await period.click();
    await page.getByRole('option', { name: /23 Nov – 6 Dec 2026/ }).click();
    const outage = workers.getByRole('alert');
    await expect(outage).toContainText("We couldn't load these timesheets");
    await expect(workers.getByText('No timesheets match', { exact: true })).toHaveCount(0);
    await expect(workers.getByRole('button', { name: /Review Earlier Period Worker/ })).toHaveCount(0);
    await capture(workers, width, 'outage');
    const retry = workers.getByRole('button', { name: 'Try again' });
    expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const beforeRetry = reads.length;
    await retry.press('Enter');
    await expect(workers.getByRole('button', { name: /Review Selected Period Worker/ })).toBeVisible();
    expect(reads.slice(beforeRetry)).toEqual([['summary', 502], ['workers', 502, null, null]]);
    await expect(period).toContainText('23 Nov – 6 Dec 2026');
    await capture(workers, width, 'healthy');

    await search.fill('Someone else');
    await expect(workers.getByRole('status')).toContainText('No timesheets match');
    await status.click();
    await page.getByRole('option', { name: 'Approved', exact: true }).click();
    await expect.poll(() => reads.at(-1)).toEqual(['workers', 502, 'Someone else', 'APPROVED']);
    await expect(workers.getByRole('status')).toContainText('No timesheets match');
    await capture(workers, width, 'filtered');
    const clear = workers.getByRole('button', { name: 'Clear filters' });
    expect((await clear.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const beforeClear = reads.length;
    await clear.press('Space');
    await expect(search).toHaveValue('');
    await expect.poll(() => status.evaluate(node => node.parentElement.querySelector('input').value)).toBe('');
    await expect(workers.getByRole('button', { name: /Review Selected Period Worker/ })).toBeVisible();
    await expect(period).toContainText('23 Nov – 6 Dec 2026');
    expect(reads.slice(beforeClear)).toEqual([['summary', 502], ['workers', 502, null, null]]);

    await period.click();
    await page.getByRole('option', { name: /26 Oct – 8 Nov 2026/ }).click();
    await expect(workers.getByRole('status')).toContainText('No timesheets in this period yet');
    await expect(workers.getByRole('button')).toHaveCount(0);
    await capture(workers, width, 'known-empty');
    expect(reads.filter(([kind]) => kind === 'list-periods')).toEqual([['list-periods', 101]]);
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}

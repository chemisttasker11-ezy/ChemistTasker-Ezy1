import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const baseline = process.env.CT_TIMESHEET_SCOPE_BASELINE === '1';
const shots = process.env.CT_TIMESHEET_SCOPE_SHOTS;
const routeURL = '/dashboard/workforce/timesheets?pharmacy_id=101';
const base = '/api/v1/workforce/';
const catalogPath = `${base}timesheet-periods/`;
const workerPath = `${base}timesheets/`;
const east = { id: 101, name: 'Harbour Pharmacy', timezone: 'Australia/Sydney' };
const west = { id: 102, name: 'Hilltop Pharmacy', timezone: 'Australia/Brisbane' };
const periods = {
  501: { id: 501, pharmacy_id: 101, start_date: '2026-11-09', end_date: '2026-11-22', status: 'OPEN', timezone: east.timezone },
  502: { id: 502, pharmacy_id: 101, start_date: '2026-11-23', end_date: '2026-12-06', status: 'OPEN', timezone: east.timezone },
  601: { id: 601, pharmacy_id: 102, start_date: '2026-12-07', end_date: '2026-12-20', status: 'OPEN', timezone: west.timezone },
};
const periodName = { 501: /9 Nov – 22 Nov 2026/, 502: /23 Nov – 6 Dec 2026/, 601: /7 Dec – 20 Dec 2026/ };
const person = { 501: 'Earlier Worker', 502: 'Current Worker', 601: 'Hilltop Worker' };
const rosterManager = { ...roleUsers.admin,
  admin_assignments: [east, west].map((site, index) => ({
    id: 91 + index, pharmacy_id: site.id, pharmacy_name: site.name,
    admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'],
  })),
};
const health = (id) => ({
  period_id: id, pharmacy_id: periods[id].pharmacy_id, status: 'OPEN', total_timesheets: 1, blocking_timesheets: Number(id === 501),
  warning_checks: id === 501 ? 3 : id === 502 ? 7 : 9, pending_leave_requests: 0, open_sessions: 0, ready_timesheets: 0,
  start_date: periods[id].start_date, end_date: periods[id].end_date,
});
const row = (id, name = person[id]) => ({
  id: id + 1000, period_id: id, worker: { id: id + 700, name }, status: 'NEEDS_REVIEW', needs_rebuild: false,
  worked_minutes: 420, rostered_minutes: 480, reviewed_minutes: 0, contracted_minutes: null,
  approved_leave_minutes: 0, blocking_checks: 0, warning_checks: 0, comments_count: 0,
});
const deferred = () => {
  let resolve;
  const promise = new Promise(next => { resolve = next; });
  return { promise, resolve };
};

test.use({ timezoneId: 'Australia/Brisbane', reducedMotion: 'reduce', viewport: { width: 390, height: 925 } });

async function fixture(page, baseURL, overrides = {}) {
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin ? route.fallback() : route.abort());
  const reads = [], writes = [], errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  await installApiFixture(page, rosterManager, async (route, { method, path, url }) => {
    if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, [east, west]);
    if (!path.startsWith(base)) return;
    if (method !== 'GET') {
      writes.push([method, path]);
      return json(route, { error: 'Unexpected mutation in isolated worker list fixture' }, 405);
    }
    if (path === catalogPath) {
      const pharmacy = Number(url.searchParams.get('pharmacy_id'));
      reads.push(['catalog', pharmacy]);
      if (overrides.catalog) return overrides.catalog(route, pharmacy);
      return json(route, Object.values(periods).filter(period => period.pharmacy_id === pharmacy));
    }
    const summary = path.match(/\/timesheet-periods\/(\d+)\/summary\/$/);
    if (summary) {
      const id = Number(summary[1]);
      reads.push(['summary', id]);
      if (overrides.summary) return overrides.summary(route, id);
      return json(route, health(id));
    }
    if (path === workerPath) {
      const id = Number(url.searchParams.get('period_id'));
      const search = url.searchParams.get('search'), status = url.searchParams.get('status');
      reads.push(['workers', id, search, status]);
      if (overrides.workers) return overrides.workers(route, id, search, status);
      return json(route, search ? [] : [row(id)]);
    }
  });
  return { reads, writes, errors };
}

const pageParts = (page) => ({
  workers: page.getByRole('region', { name: 'Workers' }),
  summary: page.getByRole('list', { name: 'Period health' }),
  period: page.getByRole('combobox', { name: 'Period' }),
  lock: page.getByRole('button', { name: 'Lock period', exact: true }),
});
const selectPeriod = async (page, id) => {
  await pageParts(page).period.click();
  await page.getByRole('option', { name: periodName[id] }).click();
};
const capture = async (page, info, name) => {
  if (!shots) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(name), animations: 'disabled' });
};

test('a failed selected period never borrows the previous period summary or actions', async ({ page, baseURL }, info) => {
  await page.setViewportSize({ width: 320, height: 960 });
  const attempt = deferred();
  let selectedReads = 0;
  const { reads, writes, errors } = await fixture(page, baseURL, {
    workers: async (route, id) => {
      if (id === 502 && ++selectedReads === 1) {
        await attempt.promise;
        return json(route, { detail: 'Synthetic selected-period failure' }, 503);
      }
      return json(route, [row(id)]);
    },
  });
  await page.goto(routeURL);
  const { summary, workers, period, lock } = pageParts(page);
  await expect(summary).toContainText('3 checks to review');
  await selectPeriod(page, 502);
  await expect.poll(() => selectedReads).toBe(1);
  await expect(period).toContainText('23 Nov – 6 Dec 2026');
  if (!baseline) {
    await expect(summary).toHaveCount(0);
    await expect(workers.getByText('Loading timesheets', { exact: true })).toBeVisible();
    await expect(lock).toBeDisabled();
    await expect(workers.getByRole('button', { name: /Earlier Worker/ })).toHaveCount(0);
  }
  attempt.resolve();
  await expect(workers.getByRole('alert')).toContainText("We couldn't load these timesheets");
  await capture(page, info, 'period-failure-320.png');
  if (baseline) {
    await expect(summary).toContainText('3 checks to review');
    await expect(lock).toBeEnabled();
    expect(writes).toEqual([]);
    return;
  }
  await expect(summary).toHaveCount(0);
  await expect(workers.getByText('No timesheets in this period yet', { exact: true })).toHaveCount(0);
  await expect(lock).toBeDisabled();
  const before = reads.length;
  await workers.getByRole('button', { name: 'Try again', exact: true }).press('Enter');
  await expect(summary).toContainText('7 checks to review');
  await expect(workers.getByRole('button', { name: /Current Worker/ })).toBeVisible();
  await expect(lock).toBeEnabled();
  await expect(period).toContainText('23 Nov – 6 Dec 2026');
  expect(reads.slice(before)).toEqual([['summary', 502], ['workers', 502, null, null]]);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('late summary and worker responses from a previous period are ignored', async ({ page, baseURL }) => {
  test.skip(baseline, 'Final read-sequence check only');
  const previous = deferred();
  const { reads, writes, errors } = await fixture(page, baseURL, {
    summary: async (route, id) => { if (id === 501) await previous.promise; return json(route, health(id)); },
    workers: async (route, id) => { if (id === 501) await previous.promise; return json(route, [row(id)]); },
  });
  await page.goto(routeURL);
  await expect.poll(() => reads.filter(row => row[1] === 501)).toEqual([['summary', 501], ['workers', 501, null, null]]);
  await selectPeriod(page, 502);
  const { summary, workers } = pageParts(page);
  await expect(summary).toContainText('7 checks to review');
  await expect(workers.getByRole('button', { name: /Current Worker/ })).toBeVisible();
  const responded = [
    page.waitForResponse(resp => new URL(resp.url()).pathname.endsWith('/501/summary/')),
    page.waitForResponse(resp => new URL(resp.url()).searchParams.get('period_id') === '501'),
  ];
  previous.resolve();
  await Promise.all(responded);
  await page.waitForLoadState('networkidle');
  await expect(summary).not.toContainText('3 checks to review');
  await expect(workers.getByRole('button', { name: /Earlier Worker/ })).toHaveCount(0);
  await expect(workers.getByRole('button', { name: /Current Worker/ })).toBeVisible();
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('a late prior-pharmacy catalogue cannot change the selected pharmacy, period or reads', async ({ page, baseURL }) => {
  test.skip(baseline, 'Final pharmacy catalogue check only');
  const previous = deferred();
  const { reads, writes, errors } = await fixture(page, baseURL, {
    catalog: async (route, id) => {
      if (id === 101) await previous.promise;
      return json(route, Object.values(periods).filter(period => period.pharmacy_id === id));
    },
  });
  await page.goto(routeURL);
  const pharmacy = page.getByRole('combobox', { name: 'Pharmacy' });
  await expect.poll(() => reads).toEqual([['catalog', 101]]);
  await pharmacy.click();
  await page.getByRole('option', { name: west.name, exact: true }).click();
  const { summary, workers, period } = pageParts(page);
  await expect(summary).toContainText('9 checks to review');
  await expect(workers.getByRole('button', { name: /Hilltop Worker/ })).toBeVisible();
  const responded = page.waitForResponse(resp => new URL(resp.url()).searchParams.get('pharmacy_id') === '101');
  previous.resolve();
  await responded;
  await page.waitForLoadState('networkidle');
  await expect(period).toContainText('7 Dec – 20 Dec 2026');
  await expect(pharmacy).toContainText(west.name);
  expect(reads).toEqual([['catalog', 101], ['catalog', 102], ['summary', 601], ['workers', 601, null, null]]);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('filter failure keeps verified same-period health without stale filter rows; access loss clears it', async ({ page, baseURL }, info) => {
  test.skip(baseline, 'Final filter and access-state check only');
  await page.setViewportSize({ width: 1440, height: 920 });
  const filter = deferred(), denial = deferred();
  let filterReads = 0, denySummary = false;
  const { reads, writes, errors } = await fixture(page, baseURL, {
    summary: async (route, id) => {
      if (denySummary) {
        await denial.promise;
        return json(route, { detail: 'Synthetic access loss' }, 403);
      }
      return json(route, health(id));
    },
    workers: async (route, id, search) => {
      if (search === 'temporary' && ++filterReads === 1) {
        await filter.promise;
        return json(route, { detail: 'Synthetic filter read failure' }, 503);
      }
      if (search === 'no access') return json(route, { detail: 'Synthetic first read failure' }, 503);
      return json(route, search ? [] : [row(id)]);
    },
  });
  await page.goto(routeURL);
  const { summary, workers, period } = pageParts(page);
  const search = workers.getByRole('textbox', { name: 'Search worker' });
  await expect(summary).toContainText('3 checks to review');
  await expect(workers.getByRole('button', { name: /Earlier Worker/ })).toBeVisible();
  await search.fill('temporary');
  await expect.poll(() => filterReads).toBe(1);
  await expect(summary).toContainText('3 checks to review');
  await expect(workers.getByText('Loading timesheets', { exact: true })).toBeVisible();
  await expect(workers.getByRole('button', { name: /Earlier Worker/ })).toHaveCount(0);
  filter.resolve();
  await expect(workers.getByRole('alert')).toContainText("We couldn't load these timesheets");
  await expect(summary).toContainText('3 checks to review');
  await capture(page, info, 'same-period-filter-failure-1440.png');
  const before = reads.length;
  await workers.getByRole('button', { name: 'Try again', exact: true }).press('Enter');
  await expect(workers.getByRole('status')).toContainText('No timesheets match');
  expect(reads.slice(before)).toEqual([['summary', 501], ['workers', 501, 'temporary', null]]);
  await expect(period).toContainText('9 Nov – 22 Nov 2026');
  denySummary = true;
  await search.fill('no access');
  await expect(workers.getByRole('alert')).toContainText("We couldn't load these timesheets");
  await expect(summary).toContainText('3 checks to review');
  denial.resolve();
  await expect(summary).toHaveCount(0);
  await expect(pageParts(page).lock).toBeDisabled();
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('a response tagged with another pharmacy or period is not presented as current', async ({ page, baseURL }) => {
  test.skip(baseline, 'Final returned-scope check only');
  let mismatch = 'summary';
  const { writes, errors } = await fixture(page, baseURL, {
    summary: (route, id) => json(route, mismatch === 'summary' ? { ...health(id), pharmacy_id: 102 } : health(id)),
    workers: (route, id) => json(route, [mismatch === 'worker' ? row(502, 'Wrong worker') : row(id)]),
  });
  await page.goto(routeURL);
  const { summary, workers, lock } = pageParts(page);
  const alert = workers.getByRole('alert');
  const retry = workers.getByRole('button', { name: 'Try again', exact: true });
  await expect(alert).toContainText("We couldn't load these timesheets");
  await expect(summary).toHaveCount(0);
  mismatch = 'worker';
  await retry.press('Enter');
  await expect(alert).toContainText("We couldn't load these timesheets");
  await expect(workers.getByRole('button', { name: /Wrong worker/ })).toHaveCount(0);
  await expect(summary).toHaveCount(0);
  await expect(lock).toBeDisabled();
  mismatch = '';
  await retry.press('Enter');
  await expect(workers.getByRole('button', { name: /Earlier Worker/ })).toBeVisible();
  await expect(summary).toContainText('3 checks to review');
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

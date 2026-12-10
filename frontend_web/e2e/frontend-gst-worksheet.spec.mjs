import { test, expect } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const basUrl = '/dashboard/pharmacist/invoice?workspace=internal&pharmacy_id=101&tool=bas';
const baseline = process.env.CT_WORKSHEET_BASELINE === '1';
test.use({ locale: 'en-AU' });
const report = {
  start: '2026-07-01', end: '2026-12-03', basis: 'cash',
  G1: '1000.00', '1A': '100.00', '1B': '20.00', estimated_gst_net: '80.00',
  expenses_needing_evidence: [4], excluded_legacy_invoice_count: 3,
  lodgement_ready: false, warnings: ['One expense is missing a receipt.'],
};

async function fixture(page, { listsFail, reply = async (route, query) => json(route, { ...report, ...query }) }) {
  const reads = [], writes = [], worksheetQueries = [];
  await page.clock.setFixedTime(new Date('2026-12-03T03:00:00Z'));
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort());
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, url, method }) => {
    if (!path.includes('/finance/')) return;
    if (method !== 'GET') { writes.push(path); return json(route, { detail: 'Read-only fixture' }, 405); }
    if (path.endsWith('/finance/bas-worksheet/')) {
      const query = Object.fromEntries(url.searchParams);
      worksheetQueries.push(query);
      return reply(route, query);
    }
    reads.push(path);
    return listsFail ? json(route, { detail: 'Synthetic list outage' }, 503)
      : json(route, { results: [], count: 0, next: null, previous: null });
  });
  return { reads, writes, worksheetQueries };
}
async function capture(page, info, name, width) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if (process.env.CT_AXE_PATH) {
    await page.evaluate(source => { if (!window.axe) (0, eval)(source); }, await readFile(process.env.CT_AXE_PATH, 'utf8'));
    const { violations } = await page.evaluate(() => window.axe.run('main [role=tabpanel]', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    }));
    const results = violations.map(item => ({ id: item.id, impact: item.impact, nodes: item.nodes.map(node => node.target) }));
    await writeFile(info.outputPath(name + '-axe.json'), JSON.stringify(results, null, 2));
    if (!baseline) expect(results).toEqual([]);
  }
}

for (const [width, mode] of [[390, 'dark'], [1440, 'light']]) {
  test(`worksheet task and estimate at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 960 });
    await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), mode);
    const fx = await fixture(page, { listsFail: false });
    await page.goto(basUrl);
    await expect(page.getByRole('heading', { level: 1, name: baseline ? 'Invoices' : 'GST worksheet' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Calculate' })).toBeEnabled();
    if (!baseline) await expect(page.getByText('1 July 2026 to 3 Dec 2026', { exact: true })).toBeVisible();
    await capture(page, info, '01-ready', width);
    await page.getByRole('button', { name: 'Calculate' }).click();
    await expect(page.getByText('$80.00', { exact: true })).toBeVisible();
    await expect(page.getByText('One expense is missing a receipt.')).toBeVisible();
    await capture(page, info, '02-estimate', width);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download worksheet (CSV)' }).click();
    expect((await downloadPromise).suggestedFilename()).toBe('gst-worksheet-DRAFT.csv');
    expect(fx.worksheetQueries).toEqual([{ start: '2026-07-01', end: '2026-12-03', basis: 'cash' }]);
    if (!baseline) expect(fx.reads).toEqual([]);
    expect(fx.writes).toEqual([]);
  });
}

test('worksheet is independent of an unavailable invoice list and recovers from its own read error', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 960 });
  let calls = 0;
  const fx = await fixture(page, {
    listsFail: true,
    reply: async (route, query) => ++calls === 1
      ? json(route, { detail: 'Synthetic worksheet outage' }, 503)
      : json(route, { ...report, ...query }),
  });
  await page.goto(basUrl);
  if (baseline) {
    await expect(page.getByText("Your invoices didn't load", { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Calculate' })).toHaveCount(0);
    expect(fx.reads.length).toBe(4);
    await capture(page, info, 'related-list-outage', 390);
    return;
  }
  await expect(page.getByRole('button', { name: 'Calculate' })).toBeEnabled();
  await capture(page, info, 'related-list-outage', 390);
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByText("Couldn't calculate the worksheet. Your dates and GST basis are unchanged.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download worksheet (CSV)' })).toHaveCount(0);
  await expect(page.getByText('Synthetic worksheet outage')).toHaveCount(0);
  await capture(page, info, 'worksheet-outage', 390);
  await page.getByRole('button', { name: 'Try calculation again' }).press('Enter');
  await expect(page.getByText('$80.00', { exact: true })).toBeVisible();
  expect(fx.worksheetQueries).toEqual([
    { start: '2026-07-01', end: '2026-12-03', basis: 'cash' },
    { start: '2026-07-01', end: '2026-12-03', basis: 'cash' },
  ]);
  expect(fx.reads).toEqual([]);
  expect(fx.writes).toEqual([]);
});

test('changing the period discards an in-flight estimate and invalid dates do not read', async ({ page }) => {
  test.skip(baseline);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const fx = await fixture(page, {
    listsFail: false,
    reply: async (route, query) => ++calls === 1
      ? (await held, await json(route, { ...report, ...query, estimated_gst_net: '900.00' }))
      : json(route, { ...report, ...query }),
  });
  await page.goto(basUrl);
  await page.getByLabel('Period end').fill('2026-06-30');
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByText('End date must be on or after the start date.')).toBeVisible();
  await expect(page.getByLabel('Period end')).toBeFocused();
  expect(fx.worksheetQueries).toEqual([]);
  await page.getByLabel('Period end').fill('2026-09-30');
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect.poll(() => fx.worksheetQueries.length).toBe(1);
  await page.getByLabel('Period end').fill('2026-12-03');
  release();
  await expect(page.getByRole('button', { name: 'Calculate' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Download worksheet (CSV)' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByText('$80.00', { exact: true })).toBeVisible();
  await expect(page.getByText('$900.00')).toHaveCount(0);
  expect(fx.worksheetQueries.map(query => query.end)).toEqual(['2026-09-30', '2026-12-03']);
  expect(fx.reads).toEqual([]);
  expect(fx.writes).toEqual([]);
});

test('a rejected or mismatched worksheet cannot expose an export', async ({ page }) => {
  test.skip(baseline);
  let calls = 0;
  const fx = await fixture(page, {
    listsFail: false,
    reply: async (route, query) => {
      calls++;
      if (calls === 1) return json(route, { ...report, ...query, end: '2025-01-01' });
      if (calls === 2) return json(route, { detail: 'Synthetic authority refusal' }, 403);
      return json(route, { ...report, ...query });
    },
  });
  await page.goto(basUrl);
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByRole('button', { name: 'Try calculation again' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Download worksheet (CSV)' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Try calculation again' }).click();
  await expect(page.getByText('This account does not have access to calculate a GST worksheet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Calculate' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Download worksheet (CSV)' })).toHaveCount(0);
  await page.getByLabel('Period end').fill('2026-11-30');
  await expect(page.getByRole('button', { name: 'Calculate' })).toBeDisabled();
  expect(fx.worksheetQueries).toHaveLength(2);
  expect(fx.writes).toEqual([]);
});

test('matched worksheet service outage', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 960 });
  const fx = await fixture(page, {
    listsFail: false,
    reply: async route => json(route, { detail: 'Synthetic worksheet service outage' }, 503),
  });
  await page.goto(basUrl);
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByText(baseline
    ? 'Request failed with status 503'
    : "Couldn't calculate the worksheet. Your dates and GST basis are unchanged.", { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download worksheet (CSV)' })).toHaveCount(0);
  expect(fx.worksheetQueries).toHaveLength(1);
  expect(fx.writes).toEqual([]);
  await capture(page, info, 'same-service-outage', 390);
});

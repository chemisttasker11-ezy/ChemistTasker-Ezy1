import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.describe.configure({ retries: 0 });
test.use({ locale: 'en-US', timezoneId: 'Australia/Sydney', reducedMotion: 'reduce' });

const at = '2030-01-07T01:00:00Z';
const balance = { account_id: 13, membership_id: 702, pharmacy_id: 101, pharmacy_name: 'Smoke Pharmacy',
  worker_id: 4, worker_name: 'Synthetic worker', account_code: 'ANNUAL', unit: 'hours', revision: 3,
  status: 'READY', as_of: at, opening_as_of: at, posted: '8.000000', approved_commitments: '0.000000', available: '8.000000', history: [] };
const leave = { id: 31, pharmacy_name: 'Smoke Pharmacy', leave_type: 'ANNUAL',
  start_at: at, end_at: '2030-01-07T03:07:30Z', timezone: 'Australia/Brisbane', status: 'PENDING' };
const requestsPath = '/api/v1/workforce/leave/';
const balancesPath = '/api/v1/workforce/leave-balances/';
const notRecorded = 'An authoritative leave balance is not available yet. An unavailable balance does not mean zero entitlement.';
const emptyRequests = 'No leave requests yet.';

async function install(page, baseURL, reply) {
  const unexpected = [];
  const reads = [];
  const origin = new URL(baseURL).origin;
  await page.route('**/*', route => {
    const request = route.request();
    return new URL(request.url()).origin === origin ? route.continue() : route.abort();
  });
  await page.routeWebSocket('**/*', ws => ws.close());
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method, url }) => {
    if (url.origin !== origin) return route.abort();
    if (path.startsWith(requestsPath) || path.startsWith(balancesPath)) {
      if (method !== 'GET' || ![requestsPath, balancesPath].includes(path) || url.search) {
        unexpected.push([method, path, url.search]); return json(route, {}, 418);
      }
      reads.push(path);
      return reply(route, path);
    }
  });
  return { reads, unexpected };
}

async function capture(page, info, name) {
  if (!process.env.CT_MY_LEAVE_CAPTURE) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(name), animations: 'disabled' });
}

for (const width of [390, 1440]) {
  test(`leave balance outage has a same-account retry without suggesting no requests at ${width}px`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 920 });
    let balanceReads = 0;
    let release;
    const heldBalance = new Promise(resolve => { release = resolve; });
    const audit = await install(page, baseURL, async (route, path) => {
      if (path === requestsPath) return json(route, []);
      balanceReads += 1;
      if (balanceReads === 1) return json(route, { detail: 'Synthetic internal failure' }, 503);
      await heldBalance;
      return json(route, [balance]);
    });
    await page.goto('/dashboard/my-leave');
    await expect(page.getByRole('heading', { name: 'My leave', exact: true })).toBeVisible();
    if (process.env.CT_MY_LEAVE_BASELINE === '1') {
      await expect(page.getByText(notRecorded, { exact: true })).toBeVisible();
      await expect(page.getByText(/Request failed with status 503/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Refresh leave balances', exact: true })).toBeVisible();
      await capture(page, info, 'misleading-balance.png');
      return;
    }
    const crisis = page.getByRole('alert').filter({ hasText: 'We couldn’t load your leave' });
    await expect(crisis).toBeVisible();
    await expect(page.getByText(notRecorded, { exact: true })).toHaveCount(0);
    await expect(page.getByText(emptyRequests, { exact: true })).toHaveCount(0);
    await expect(page.getByText(/status 503|Synthetic internal failure/)).toHaveCount(0);
    expect(audit.reads.slice().sort()).toEqual([balancesPath, requestsPath]);
    const retry = crisis.getByRole('button', { name: 'Try again', exact: true });
    expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await retry.focus();
    await expect(retry).toBeFocused();
    await expect(retry).toHaveCSS('outline-width', '3px');
    await expect(retry).toHaveCSS('outline-offset', '-3px');
    await expect(retry).toHaveCSS('outline-color', 'rgb(66, 28, 173)');
    await capture(page, info, 'temporary-failure.png');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.CT_MY_LEAVE_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_MY_LEAVE_AXE_JS });
      expect(await crisis.evaluate(async node => (await window.axe.run(node, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id))).toEqual([]);
    }
    await retry.press('Enter');
    await expect(crisis.getByRole('button', { name: 'Checking leave…', exact: true })).toBeDisabled();
    await expect.poll(() => audit.reads.length).toBe(4);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.getByText(emptyRequests, { exact: true })).toHaveCount(0);
    release();
    await expect(page.getByText('Available: 8 hours', { exact: true })).toBeVisible();
    await expect(page.getByText(emptyRequests, { exact: true })).toBeVisible();
    expect(audit.reads.slice(2).sort()).toEqual([balancesPath, requestsPath]);
    expect(audit.unexpected).toEqual([]);
  });

  test(`known leave and balance keep the existing view at ${width}px`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 920 });
    const audit = await install(page, baseURL, (route, path) => json(route, path === requestsPath ? [leave] : [balance]));
    await page.goto('/dashboard/my-leave');
    await expect(page.getByText('Available: 8 hours', { exact: true })).toBeVisible();
    await expect(page.getByText(/^Smoke Pharmacy(?: · Annual leave)?$/)).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Cancel request', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Request leave', exact: true })).toBeEnabled();
    await expect(page.getByText(emptyRequests, { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await capture(page, info, 'healthy-leave.png');
    if (process.env.CT_MY_LEAVE_BASELINE !== '1') {
      await page.getByRole('button', { name: 'Request leave', exact: true }).press('Enter');
      const form = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Request leave', exact: true }) });
      await expect(form.getByRole('combobox', { name: 'Pharmacy', exact: true })).toBeVisible();
      await expect(form.getByRole('combobox', { name: 'Leave type', exact: true })).toBeVisible();
      await form.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    }
    expect(audit.unexpected).toEqual([]);
  });
}

test('withdraws a pending leave request only after confirmation', async ({ page, baseURL }) => {
  test.skip(process.env.CT_MY_LEAVE_BASELINE === '1', 'Confirmation is specific to the candidate.');
  const decisions = [];
  const audit = await install(page, baseURL, (route, path) => json(route, path === balancesPath ? [balance]
    : [{ ...leave, status: decisions.length ? 'CANCELLED' : 'PENDING' }]));
  await page.route(`**${requestsPath}${leave.id}/decision/`, route => {
    decisions.push(route.request().postDataJSON());
    return json(route, { id: leave.id, status: 'CANCELLED' });
  });
  await page.goto('/dashboard/my-leave');
  const cancel = page.getByRole('button', { name: 'Cancel request', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Withdraw this leave request?' });
  await cancel.click();
  await expect(dialog.getByText(/Smoke Pharmacy.*11:00 am to 1:07 pm/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep request' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cancel).toBeEnabled();
  expect(decisions).toEqual([]);

  await cancel.click();
  await dialog.getByRole('button', { name: 'Withdraw request' }).click();
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
  expect(decisions).toEqual([{ decision: 'CANCELLED', manager_note: 'Cancelled by worker' }]);
  expect(audit.unexpected).toEqual([]);
});

test('unauthorized balance refresh clears previous data and opens the actual worker dashboard', async ({ page, baseURL }, info) => {
  test.skip(process.env.CT_MY_LEAVE_BASELINE === '1', 'Denial checks are specific to the candidate.');
  let deny = false;
  const audit = await install(page, baseURL, (route, path) => path === balancesPath && deny
    ? json(route, { detail: 'Synthetic internal scope diagnosis' }, 403)
    : json(route, path === requestsPath ? [leave] : [balance]));
  await page.goto('/dashboard/my-leave');
  await expect(page.getByText('Available: 8 hours', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel request', exact: true })).toBeEnabled();
  deny = true;
  await page.getByRole('button', { name: 'Refresh leave balances', exact: true }).press('Enter');
  const unavailable = page.getByRole('alert').filter({ hasText: 'Leave access is unavailable' });
  await expect(unavailable).toBeVisible();
  await expect(page.getByText('Available: 8 hours', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/^Smoke Pharmacy(?: · Annual leave)?$/)).toHaveCount(0);
  await expect(page.getByText(/Synthetic internal scope diagnosis/)).toHaveCount(0);
  await expect(page.getByText(notRecorded, { exact: true })).toHaveCount(0);
  await expect(page.getByText(emptyRequests, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Request leave', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel request', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
  await capture(page, info, 'denied-leave.png');
  await unavailable.getByRole('link', { name: 'Open dashboard', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/overview(?:\?|$)/);
  await expect(page.getByRole('heading', { name: 'My leave', exact: true })).toHaveCount(0);
  expect(audit.reads.slice().sort()).toEqual([balancesPath, balancesPath, requestsPath, requestsPath]);
  expect(audit.unexpected).toEqual([]);
});

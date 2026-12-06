import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { financeApi, invoice } from './support/financeFixture.mjs';

const routePath = '/dashboard/pharmacist/invoice?workspace=internal&pharmacy_id=101&invoice=';
const userCases = [
  { width: 320, persona: 'pharmacist' },
  { width: 1440, persona: 'pharmacist' },
  { width: 390, persona: 'otherstaff' },
];

for (const { width, persona } of userCases) {
  test(`issued invoice link keeps its exact target through an outage at ${width}px (${persona})`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 960 });
    const reads = [], writes = [];
    let listReads = 0;
    const fallback = financeApi();
    await installApiFixture(page, roleUsers[persona], async (route, ctx) => {
      if (ctx.method !== 'GET' && ctx.path.includes('/finance/') && !ctx.path.endsWith('/preview/')) writes.push(ctx.path);
      if (ctx.path.endsWith('/finance/invoices/')) listReads++;
      if (ctx.path.endsWith('/finance/invoices/48/')) {
        reads.push(48);
        if (reads.length === 1) return json(route, { detail: 'Fixture diagnostic only' }, 503);
        return json(route, invoice(48, 'INV-0048'));
      }
      return fallback(route, ctx);
    });
    await page.goto(routePath.replace('/pharmacist/', `/${persona}/`) + '48');
    const feedback = page.getByRole('region', { name: 'Invoice link' });
    await expect(feedback.getByText('This invoice didn’t load', {exact:true})).toBeVisible();
    const retained = new URL(page.url());
    expect(retained.searchParams.get('pharmacy_id')).toBe('101');
    expect(retained.searchParams.get('invoice')).toBe('48');
    await expect(page.getByText('Fixture diagnostic only')).toHaveCount(0);
    const retry = feedback.getByRole('button', { name: 'Try again', exact: true });
    expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const feedbackBox = await feedback.boundingBox();
    expect(feedbackBox.x + feedbackBox.width).toBeLessThanOrEqual(width + 1);
    await feedback.screenshot({ path: info.outputPath('retry.png') });
    await page.screenshot({ path: info.outputPath('full-retry.png') });
    await retry.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Invoice INV-0048' })).toBeVisible();
    await expect(feedback).toHaveCount(0);
    expect(reads).toEqual([48, 48]);
    expect(listReads).toBe(1);
    expect(writes).toEqual([]);
  });
}

test('terminal or malformed invoice link goes back to the same workspace without replaying', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 900 });
  const reads = [];
  const fallback = financeApi();
  await installApiFixture(page, roleUsers.pharmacist, async (route, ctx) => {
    const match = ctx.path.match(/\/finance\/invoices\/([^/]+)\/$/);
    if (match && /^\d+$/.test(match[1])) {
      reads.push(match[1]);
      return json(route, { detail: 'Private fixture diagnostic' }, 403);
    }
    return fallback(route, ctx);
  });
  for (const id of ['0048', '48']) {
    await page.goto(routePath + id);
    const feedback = page.getByRole('region', { name: 'Invoice link' });
    await expect(feedback.getByRole('heading')).toHaveText(id === '48' ? 'Invoice unavailable' : 'This invoice link isn’t valid');
    await expect(feedback.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    const back = feedback.getByRole('button', { name: 'Back to invoices', exact: true });
    await expect(back).toBeVisible();
    expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await feedback.screenshot({ path: info.outputPath(id+'-terminal.png') });
    await back.press('Enter');
    await expect.poll(() => { const p = new URL(page.url()).searchParams; return [p.get('workspace'), p.get('pharmacy_id'), p.get('invoice')]; }).toEqual(['internal','101',null]);
    await expect(page.getByRole('heading', { name: 'Your invoices', exact: true })).toBeVisible();
  }
  expect(reads).toEqual(['48']);
});

test('a reply to an older retry cannot replace a newer invoice on the same page', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let reads = 0;
  const fallback = financeApi();
  await installApiFixture(page, roleUsers.pharmacist, async (route, ctx) => {
    if (!ctx.path.endsWith('/finance/invoices/48/')) return fallback(route, ctx);
    reads++;
    if (reads === 1) return json(route, {}, 503);
    await held;
    return json(route, invoice(48, 'INV-0048'));
  });
  await page.goto(routePath + '48');
  const feedback = page.getByRole('region', { name: 'Invoice link' });
  await feedback.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(feedback.getByRole('heading')).toHaveText('Checking your invoice…');
  await expect.poll(() => reads).toBe(2);
  await page.evaluate((next) => {
    history.pushState({}, '', next);
    dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, routePath + '42');
  const invoice42 = page.getByRole('heading', { level: 1, name: 'Invoice INV-0042' });
  await expect(invoice42).toBeVisible();
  const response = page.waitForResponse(r => r.url().endsWith('/finance/invoices/48/'));
  release();
  await response;
  await expect(invoice42).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Invoice INV-0048' })).toHaveCount(0);
  await expect(feedback).toHaveCount(0);
});

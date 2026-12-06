import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { financeApi } from './support/financeFixture.mjs';
import { reviewApi, reviewInvoice } from './support/reviewFixture.mjs';

const invoiceRoute = '/dashboard/booking-cancellation-invoice';
const casesRoute = '/dashboard/booking-cancellations';
const returnLabel = 'Return to cancellation cases';
const receivedList = rows => ({ results: rows, count: rows.length, next: null, previous: null });

async function wire(page, persona, override) {
  const fallback = persona === 'owner' ? reviewApi() : financeApi();
  const calls = [];
  await page.route('**/*', route => {
    const { hostname } = new URL(route.request().url());
    return hostname === '127.0.0.1' || hostname === 'localhost' ? route.continue() : route.abort();
  });
  await installApiFixture(page, roleUsers[persona], async (route, ctx) => {
    if (/\/(finance|booking-cancellations)\//.test(ctx.path)) {
      calls.push([ctx.method, ctx.path]);
      // The composer may request a read-only calculation. Block every mutation.
      if (ctx.method !== 'GET' && !ctx.path.endsWith('/invoices/preview/')) {
        await route.abort();
        return true;
      }
    }
    if (ctx.path.endsWith('/booking-cancellations/')) return json(route, {
      bookings: [], cases: [], reliability: { qualifying_incidents: 0, warning_active: false, pending_reviews: 0 },
    });
    return await override?.(route, ctx) ?? fallback(route, ctx);
  });
  return calls;
}

async function checkReturned(page) {
  await expect(page).toHaveURL(url => url.pathname === casesRoute && !url.searchParams.has('invoice'));
  await expect(page.getByRole('heading', { name: 'Cancellations and incidents' })).toBeVisible();
  await expect(page.getByText('Choose a valid cancellation invoice.')).toHaveCount(0);
}
function noWrites(calls) {
  expect(calls.filter(([method, path]) => method !== 'GET' && !path.endsWith('/invoices/preview/'))).toEqual([]);
}
async function capture(page, info, label) {
  await page.screenshot({ path: info.outputPath(label), animations: 'disabled' });
}

test('issued invoice can return to historical cases without removing its target from the invoice page', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const calls = await wire(page, 'pharmacist');
  await page.goto(invoiceRoute + '?invoice=41&workspace=issued');
  const heading = page.getByRole('heading', { level: 1, name: 'Invoice INV-0041' });
  await expect(heading).toBeVisible();
  await capture(page, info, 'issued-open.png');
  // Use the old label on the baseline to capture the actual broken destination.
  const back = page.getByRole('button', { name: /^(Return to cancellation cases|Back to invoices)$/ });
  await back.press('Enter');
  await expect(page.getByText('Choose a valid cancellation invoice.').or(page.getByRole('heading', { name: 'Cancellations and incidents' }))).toBeVisible();
  await capture(page, info, 'issued-return.png');
  await checkReturned(page);
  noWrites(calls);
});

test('an unavailable received revision keeps its link and offers a real return to cases', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const calls = await wire(page, 'owner');
  await page.goto(invoiceRoute + '?invoice=88&workspace=received');
  const notice = page.getByText(/Cancellation invoice isn’t available|Choose a valid cancellation invoice/);
  await expect(notice).toBeVisible();
  await capture(page, info, 'missing-received.png');
  await expect(page).toHaveURL(/invoice=88/);
  const recovery = page.getByRole('region', { name: 'Cancellation invoice link' });
  await expect(recovery.getByRole('heading')).toHaveText('Cancellation invoice isn’t available');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Review INV-0041/ })).toHaveCount(0);
  const returnButton = recovery.getByRole('button', { name: returnLabel });
  expect((await returnButton.boundingBox()).height).toBeGreaterThanOrEqual(44);
  if (process.env.CT_AXE_PATH) {
    await page.addScriptTag({ path: process.env.CT_AXE_PATH });
    const report = await page.evaluate(() => window.axe.run('section[aria-label="Cancellation invoice link"]'));
    expect(report.violations.map(violation => violation.id)).toEqual([]);
  }
  await returnButton.press('Enter');
  await checkReturned(page);
  expect(calls.filter(([, path]) => path.includes('/finance/'))).toEqual([['GET', '/api/v1/finance/received-invoices/']]);
  noWrites(calls);
});

test('authorized received cancellation invoice closes to cases rather than an invalid invoice link', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const calls = await wire(page, 'owner');
  await page.goto(invoiceRoute + '?invoice=41&workspace=received&pharmacy_id=101');
  const review = page.getByRole('dialog', { name: 'INV-0041', exact: true });
  await expect(review).toBeVisible();
  await capture(page, info, 'received-open.png');
  await review.getByRole('button', { name: 'Close', exact: true }).press('Enter');
  await checkReturned(page);
  await capture(page, info, 'received-return.png');
  expect(new URL(page.url()).searchParams.get('pharmacy_id')).toBe('101');
  noWrites(calls);
});

test('received cancellation link stays put through an outage and only opens the requested revision', async ({ page }) => {
  let reads = 0;
  const calls = await wire(page, 'owner', (route, ctx) => {
    if (!ctx.path.endsWith('/finance/received-invoices/')) return;
    if (++reads === 1) return json(route, { detail: 'Synthetic diagnostic' }, 503);
    return json(route, receivedList([{ ...reviewInvoice, id: 42, invoice_id: 42, number: 'INV-0042' }, reviewInvoice]));
  });
  await page.goto(invoiceRoute + '?invoice=41&workspace=received');
  await expect(page.getByRole('heading', { name: "Received invoices didn't load" })).toBeVisible();
  await expect(page.getByText('Cancellation invoice isn’t available')).toHaveCount(0);
  await expect(page).toHaveURL(/invoice=41/);
  await page.getByRole('button', { name: 'Reload received invoices' }).press('Enter');
  await expect(page.getByRole('dialog', { name: 'INV-0041', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'INV-0042', exact: true })).toHaveCount(0);
  expect(reads).toBe(2);
  noWrites(calls);
});

test('denial and malformed cancellation link never show a substitute invoice or attempt an invalid read', async ({ page }) => {
  const calls = await wire(page, 'owner', (route, ctx) => ctx.path.endsWith('/finance/received-invoices/')
    ? json(route, { detail: 'Synthetic private diagnostic' }, 403) : undefined);
  await page.goto(invoiceRoute + '?invoice=41&workspace=received');
  await expect(page.getByRole('heading', { name: 'You can’t access these invoices' })).toBeVisible();
  await expect(page.getByText('Synthetic private diagnostic')).toHaveCount(0);
  await expect(page.getByText('Cancellation invoice isn’t available')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  for (const query of ['invoice=41&invoice=42&workspace=received', 'invoice=41&workspace=issued&workspace=received', 'invoice=41&workspace=internal']) {
    await page.goto(invoiceRoute + '?' + query);
    await expect(page.getByText('Choose a valid cancellation invoice.')).toBeVisible();
  }
  expect(calls).toEqual([['GET', '/api/v1/finance/received-invoices/']]);
});


test('return from an edited cancellation invoice requires explicit discard without a second unguarded exit', async ({ page }) => {
  const calls = await wire(page, 'pharmacist');
  await page.goto(invoiceRoute + '?invoice=41&workspace=issued');
  await expect(page.getByRole('heading', { level: 1, name: 'Invoice INV-0041' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Return to cancellation/ })).toHaveCount(0);
  const notes = page.getByRole('textbox', { name: 'Notes to customer' });
  await notes.fill('Not saved to the fixture');
  const back = page.getByRole('button', { name: returnLabel });
  await back.press('Enter');
  const discard = page.getByRole('dialog', { name: 'Discard your changes?' });
  await expect(discard).toBeVisible();
  await discard.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
  await expect(notes).toHaveValue('Not saved to the fixture');
  await expect(page).toHaveURL(/invoice=41/);
  await back.press('Enter');
  await discard.getByRole('button', { name: 'Discard changes' }).press('Enter');
  await checkReturned(page);
  noWrites(calls);
});

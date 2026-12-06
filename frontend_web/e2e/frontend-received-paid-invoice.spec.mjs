import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi, reviewInvoice } from './support/reviewFixture.mjs';

const fixtureSite = { id: 101, name: 'Synthetic Pharmacy' };
const received = '/api/v1/finance/received-invoices/';
const scene = '/dashboard/owner/invoice?workspace=internal&pharmacy_id=101&invoice=41';
const approved = {
  ...reviewInvoice, version: 2, status: 'sent', review_status: 'APPROVED_FOR_PAYMENT',
  payload: {
    ...reviewInvoice.payload, issuer_name: 'Synthetic Invoice Worker', bank_account_name: 'Fixture account, not a real payee',
    bsb: '000-000', account_number: '00000000', invoice_date: '2026-10-11', due_date: '2027-10-25',
  },
  calculation: { ...reviewInvoice.calculation, subtotal: '812.34', payable: '812.34', sales_gross: '812.34' },
  paid: '0.00', balance: '812.34',
};
const paid = { ...approved, status: 'paid', paid: '812.34', balance: '0.00' };

async function open(page, bill, { width = 390, revision } = {}) {
  const owner = {
    ...roleUsers.owner, pharmacies: [fixtureSite],
    memberships: [{ ...roleUsers.owner.memberships[0], pharmacy_name: fixtureSite.name }],
  };
  const reads = [], writes = [], external = [];
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('ct-theme-mode', 'light'));
  await page.route('**/*', route => {
    const { hostname } = new URL(route.request().url());
    if (hostname === '127.0.0.1' || hostname === 'localhost') return route.continue();
    external.push(hostname);
    return route.abort();
  });
  const fallback = reviewApi();
  await installApiFixture(page, owner, async (route, ctx) => {
    if (ctx.path.endsWith('/pharmacies/')) return json(route, [fixtureSite]);
    if (ctx.path.includes('/finance/') && ctx.method !== 'GET') {
      writes.push(ctx.path);
      return route.abort();
    }
    if (ctx.path === received) {
      reads.push(ctx.path);
      return json(route, { results: [bill], count: 1, next: null, previous: null });
    }
    if (revision && ctx.path === received + '41/revisions/1/') {
      reads.push(ctx.path);
      return json(route, revision);
    }
    return fallback(route, ctx);
  });
  await page.goto(scene);
  const drawer = page.getByRole('dialog', { name: 'INV-0041', exact: true });
  await expect(drawer).toBeVisible();
  return {
    drawer,
    assertReads(expected = [received]) {
      expect(reads).toEqual(expected);
      expect(writes).toEqual([]);
      expect(external).toEqual([]);
    },
  };
}

async function record(page, drawer, name, bounds) {
  const out = process.env.CT_PAID_INVOICE_SCREENSHOTS;
  if (!out) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(out, name + '-top.png'), animations: 'disabled' });
  await bounds.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(out, name + '-bank.png'), animations: 'disabled' });
  expect(await drawer.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
}

async function assertPaid(drawer, balance = '0.00') {
  await expect(drawer.getByText('Paid', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Invoice total', { exact: true })).toBeVisible();
  await expect(drawer.getByText(/From Synthetic Invoice Worker/)).not.toContainText('Due');
  await expect(drawer.getByText('Original due date', { exact: true }).locator('xpath=following-sibling::dd')).toHaveText('25 Oct 2027');
  await expect(drawer.getByText('Total payable', { exact: true })).toHaveCount(0);
  const payment = drawer.getByRole('region', { name: 'Payment recorded' });
  await expect(payment.getByText('Amount paid', { exact: true }).locator('xpath=following-sibling::dd')).toHaveText('$812.34');
  await expect(payment.getByText('Remaining balance', { exact: true }).locator('xpath=following-sibling::dd')).toHaveText('$' + balance);
  await expect(payment.getByRole('heading', { name: 'Bank details for your records' })).toBeVisible();
  await expect(payment.getByText('Fixture account, not a real payee', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Pay to' })).toHaveCount(0);
  await expect(drawer.getByText('Amount due', { exact: true })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: /^Copy (account|bsb)/i })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Mark as paid', exact: true })).toBeDisabled();
  await expect(drawer.getByRole('button', { name: 'Approve for payment', exact: true })).toBeDisabled();
  await expect(drawer.getByRole('button', { name: 'Ask for changes', exact: true })).toBeEnabled();
  return payment;
}

for (const width of [320, 390, 1440]) {
  test(`current paid received invoice records rather than requests payment at ${width}px`, async ({ page }) => {
    const { drawer, assertReads } = await open(page, paid, { width });
    const payment = await assertPaid(drawer);
    await record(page, drawer, 'paid-' + width, payment);
    if (process.env.CT_AXE_PATH) {
      await page.addScriptTag({ path: process.env.CT_AXE_PATH });
      const ids = await payment.evaluate(el => window.axe.run(el, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      }).then(res => res.violations.map(item => item.id)));
      expect(ids).toEqual([]);
    }
    assertReads();
  });
}

for (const width of [390, 1440]) {
  test(`approved but unpaid received invoice still provides payment details at ${width}px`, async ({ page }) => {
    const { drawer, assertReads } = await open(page, approved, { width });
    const payTo = drawer.getByRole('region', { name: 'Pay to' });
    await expect(payTo.getByText('$812.34', { exact: true })).toBeVisible();
    await expect(payTo.getByRole('button', { name: 'Copy account number' })).toBeEnabled();
    await expect(drawer.getByRole('button', { name: 'Mark as paid', exact: true })).toBeEnabled();
    await record(page, drawer, 'approved-' + width, payTo.getByRole('button', { name: 'Copy account number' }));
    assertReads();
  });
}

test('outstanding part-paid received invoices keep their recorded amount due', async ({ page }) => {
  const partial = { ...approved, paid: '100.00', balance: '712.34' };
  const first = await open(page, partial);
  const payTo = first.drawer.getByRole('region', { name: 'Pay to' });
  await expect(payTo.getByText('$712.34', { exact: true })).toBeVisible();
  await expect(payTo.getByRole('button', { name: 'Copy account number' })).toBeEnabled();
  first.assertReads();
});

test('approval alone and a zero balance do not show Payment recorded', async ({ page }) => {
  const noAmount = {
    ...approved, calculation: { ...approved.calculation, subtotal: '0.00', payable: '0.00', sales_gross: '0.00' },
    balance: '0.00',
  };
  const { drawer, assertReads } = await open(page, noAmount);
  await expect(drawer.getByText('Approved', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Payment recorded' })).toHaveCount(0);
  await expect(drawer.getByRole('region', { name: 'Pay to' }).getByText('$0.00', { exact: true })).toBeVisible();
  assertReads();
});

test('a paid displayed document uses the supplied balance rather than inventing zero', async ({ page }) => {
  const { drawer, assertReads } = await open(page, { ...paid, balance: '12.34' });
  await assertPaid(drawer, '12.34');
  assertReads();
});

test('a selected historical paid revision stays archived and returns to the current paid document', async ({ page }) => {
  const older = { ...paid, version: 1, is_current: false, payload: { ...paid.payload, bank_account_name: 'Earlier fixture account' } };
  const current = {
    ...paid, revisions: [{ version: 1, invoice_status: 'paid', created_at: '2026-10-10T04:00:00Z', calculation: older.calculation }],
  };
  const { drawer, assertReads } = await open(page, current, { revision: older });
  await assertPaid(drawer);
  await drawer.getByRole('button', { name: 'View revision 1' }).press('Enter');
  await expect(drawer.getByText('Revision 1 is read-only.', { exact: false })).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Bank details on this revision' }).getByText('Earlier fixture account')).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Payment recorded' })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: /^Copy (account|bsb)/i })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Download this revision', exact: true })).toBeEnabled();
  await drawer.getByRole('button', { name: 'Show current invoice', exact: true }).press('Enter');
  await assertPaid(drawer);
  assertReads([received, received + '41/revisions/1/']);
});

test('the last sent paid revision stays archived while a newer unsent version exists', async ({ page }) => {
  const { drawer, assertReads } = await open(page, { ...paid, is_current: false, current_version: 3, has_unsent_revision: true });
  await expect(drawer.getByText("The contractor saved a newer version but hasn't sent it yet.", { exact: false })).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Bank details on this revision' })).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Payment recorded' })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Ask for changes', exact: true })).toBeDisabled();
  assertReads();
});

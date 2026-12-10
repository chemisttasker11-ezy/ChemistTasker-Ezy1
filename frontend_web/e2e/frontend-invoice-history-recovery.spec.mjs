import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi, reviewInvoice } from './support/reviewFixture.mjs';

test('J08: invoice history verifies the selected revision and is read-only until returning to the current invoice', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 960 });
  let revisionReads = 0;
  const writes = [], pdfReads = [];
  const older = { ...reviewInvoice, version: 1, is_current: false, review_status: 'APPROVED_FOR_PAYMENT',
    payload: { ...reviewInvoice.payload, bank_account_name: 'Archived fixture account' },
    calculation: { ...reviewInvoice.calculation, payable: '55.00' } };
  const current = { ...reviewInvoice, version: 2,
    revisions: [{ version: 1, invoice_status: 'sent', created_at: '2026-10-11T04:00:00Z', calculation: older.calculation }] };
  const fallback = reviewApi();
  await installApiFixture(page, roleUsers.owner, async (route, ctx) => {
    if (!ctx.path.includes('/finance/')) return fallback(route, ctx);
    if (ctx.method !== 'GET') writes.push([ctx.method, ctx.path]);
    if (ctx.path.endsWith('/finance/received-invoices/')) return json(route, { results: [current], count: 1, next: null, previous: null });
    if (ctx.path.endsWith('/finance/received-invoices/41/revisions/1/')) {
      revisionReads += 1;
      return json(route, revisionReads === 1 ? { ...older, version: 3 } : older);
    }
    if (ctx.path.endsWith('/finance/received-invoices/41/revisions/1/pdf/')) {
      pdfReads.push(ctx.path);
      await route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4\n% Synthetic fixture only' });
      return true;
    }
    return fallback(route, ctx);
  });
  await page.goto('/dashboard/owner/invoice?invoice=41');
  const approve = page.getByRole('button', { name: 'Approve for payment', exact: true });
  await expect(approve).toBeEnabled();
  const drawer = page.getByRole('dialog', { name: 'INV-0041', exact: true });
  const historyButton = drawer.getByRole('button', { name: 'Go to revision history', exact: true });
  await historyButton.press('Enter');
  await expect(drawer.getByRole('region', { name: 'Invoice revision history' })).toBeFocused();
  const open = page.getByRole('button', { name: 'View revision 1', exact: true });
  await open.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: "This invoice revision couldn't be verified." }).last()).toBeVisible();
  await expect(page.getByText('Revision 3 is read-only.', { exact: false })).toHaveCount(0);
  await expect(approve).toBeEnabled();

  await open.press('Enter');
  await expect(page.getByText('Revision 1 is read-only.', { exact: false })).toBeVisible();
  const summary = drawer.getByRole('paragraph').filter({ hasText: /From Smoke Worker/ });
  await expect(summary).toContainText('$55.00');
  await expect(summary).toContainText('Original due date 25 Oct 2026');
  await expect(drawer.getByText('Approved', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('heading', { name: 'INV-0041', exact: true })).toBeFocused();
  expect(await drawer.evaluate(node => node.scrollTop)).toBe(0);
  await expect(drawer.getByText('Archived fixture account', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Invoice total on this revision', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Amount due', { exact: true })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Copy account name', exact: true })).toHaveCount(0);
  await expect(approve).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mark as paid', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ask for changes', exact: true })).toHaveCount(0);
  const pdf = page.getByRole('button', { name: 'Download this revision', exact: true });
  await expect(pdf).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), pdf.press('Enter')]);
  expect(download.suggestedFilename()).toBe('INV-0041-v1.pdf');
  expect(pdfReads).toEqual(['/api/v1/finance/received-invoices/41/revisions/1/pdf/']);

  await page.getByRole('button', { name: 'Show current invoice', exact: true }).press('Enter');
  await expect(approve).toBeEnabled();
  await expect(summary).toContainText('$100.00');
  await expect(summary).not.toContainText('Original due date');
  await expect(drawer.getByText('Approved', { exact: true })).toHaveCount(0);
  await expect(drawer.getByRole('heading', { name: 'INV-0041', exact: true })).toBeFocused();
  await expect(drawer.getByText('Amount due', { exact: true })).toBeVisible();
  expect(revisionReads).toBe(2);
  expect(writes).toEqual([]);
});

test('J08: leaving a revision loading view keeps the next invoice current', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 960 });
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let requested = false;
  const older = { ...reviewInvoice, version: 1, is_current: false };
  const first = { ...reviewInvoice, version: 2, revisions: [{
    version: 1, invoice_status: 'sent', created_at: '2026-10-11T04:00:00Z', calculation: older.calculation,
  }] };
  const second = { ...reviewInvoice, id: 42, number: 'INV-0042',
    payload: { ...reviewInvoice.payload, issuer_name: 'Second contractor' }, revisions: [] };
  const fallback = reviewApi();
  await installApiFixture(page, roleUsers.owner, async (route, ctx) => {
    if (ctx.path.endsWith('/finance/received-invoices/')) return json(route, { results: [first, second], count: 2, next: null, previous: null });
    if (ctx.path.endsWith('/finance/received-invoices/41/revisions/1/')) {
      requested = true;
      await held;
      return json(route, older);
    }
    return fallback(route, ctx);
  });
  await page.goto('/dashboard/owner/invoice');
  await page.getByRole('button', { name: /^Review INV-0041 from / }).click();
  await page.getByRole('button', { name: 'View revision 1', exact: true }).click();
  await expect.poll(() => requested).toBe(true);
  await page.goBack();
  await expect(page).not.toHaveURL(/invoice=41/);
  const receipt = page.waitForResponse(r => r.url().endsWith('/finance/received-invoices/41/revisions/1/'));
  release();
  await receipt;
  const reviewSecond = page.getByRole('button', { name: 'Review INV-0042 from Second contractor' });
  await expect(reviewSecond).toBeEnabled();
  await reviewSecond.click();
  await expect(page.getByRole('heading', { name: 'INV-0042', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve for payment', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Download this revision', exact: true })).toHaveCount(0);
});


test('J08: clearing a search keeps the chosen invoice status and restores keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const paid = { ...reviewInvoice, id: 42, number: 'INV-0042', status: 'paid',
    payload: { ...reviewInvoice.payload, issuer_name: 'Paid contractor' } };
  const writes = [];
  let listReads = 0;
  const fallback = reviewApi();
  await installApiFixture(page, roleUsers.owner, async (route, ctx) => {
    if (ctx.path.includes('/finance/') && ctx.method !== 'GET') writes.push(ctx.path);
    if (ctx.path.endsWith('/finance/received-invoices/')) {
      listReads += 1;
      return json(route, { results: [reviewInvoice, paid], count: 2, next: null, previous: null });
    }
    return fallback(route, ctx);
  });
  await page.goto('/dashboard/owner/invoice?workspace=internal&pharmacy_id=101');
  const paidTab = page.getByRole('tab', { name: /^Paid / });
  await paidTab.press('Enter');
  await expect(page.getByRole('button', { name: 'View INV-0042 from Paid contractor' })).toBeVisible();
  const search = page.getByRole('textbox', { name: 'Search', exact: true });
  await search.fill('Not on an invoice');
  await page.getByRole('button', { name: 'Clear search', exact: true }).press('Enter');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(paidTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Review INV-0041 from Smoke Worker' })).toHaveCount(0);
  expect(listReads).toBe(1);
  expect(writes).toEqual([]);
});

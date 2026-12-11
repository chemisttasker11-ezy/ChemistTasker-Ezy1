import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

async function openAccountPanel(page) {
  // Register after the API fixture so its broad **/api/** matcher cannot
  // release Google's /maps/api/... scripts. These tests never use Places.
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname),
    route => route.abort('blockedbyclient'));
  await page.goto('/dashboard/pharmacist/onboarding');
  // Places changing the optional address field's height can move this
  // below-the-fold action between pointer-down and pointer-up.
  await expect(page.getByText('Google Maps failed to load.', { exact: true })).toBeVisible();
  return page.getByRole('heading', { name: 'Pause or delete your account', exact: true }).locator('..');
}

const active = {
  state: 'ACTIVE', can_participate: true, waiting_days: 30, financial_retention_years: 7,
  paused_at: null, requested_at: null, deletion_due_at: null, erased_at: null, cleanup_pending: false,
  booking_obligations: [], cancellation_path: '/dashboard/booking-cancellations', detail: 'Your account is active.',
};
const pending = {
  ...active, state: 'DELETION_PENDING', can_participate: false,
  requested_at: '2030-01-01T05:00:00Z', deletion_due_at: '2030-01-31T05:00:00Z',
};

test('an interrupted deletion can be checked without resending or falsely confirming the request', async ({ page }) => {
  let reads = 0;
  const writes = [];
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method }) => {
    if (!path.endsWith('/account/')) return undefined;
    if (method === 'GET') {
      reads++;
      if (reads === 1) return json(route, active);
      if (reads === 2) return json(route, { detail: 'Account status is temporarily unavailable.' }, 503);
      return json(route, pending);
    }
    writes.push({ method, body: route.request().postDataJSON() });
    return json(route, { detail: 'Request interrupted before the result reached this screen.' }, 503);
  });

  const panel = await openAccountPanel(page);
  await panel.getByRole('button', { name: 'I prefer to delete my account', exact: true }).click();
  await page.getByRole('textbox', { name: 'Reason for leaving' }).fill('Synthetic account lifecycle review');
  await page.getByRole('textbox', { name: 'Type DELETE to request deletion' }).fill('DELETE');
  const deletion = page.getByRole('button', { name: 'Request deletion in 30 days', exact: true });
  await deletion.click();

  const statusError = panel.getByText("We couldn't check your account status. Check it again before making a change.", { exact: true });
  await expect(statusError).toBeVisible();
  await expect(page.getByText(/Your deletion request is saved\./)).toHaveCount(0);
  await expect(deletion).toHaveCount(0);
  const checkStatus = page.getByRole('button', { name: 'Check account status', exact: true });
  await checkStatus.focus();
  await page.keyboard.press('Enter');
  await expect(statusError).toBeVisible();
  await expect(deletion).toHaveCount(0);
  expect(writes).toHaveLength(1);
  await checkStatus.click();
  await expect(page.getByText(/Your deletion request is saved\./)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel deletion and keep my account', exact: true })).toBeVisible();
  expect(reads).toBe(3);
  expect(writes).toEqual([{ method: 'DELETE', body: { reason: 'Synthetic account lifecycle review', pause_offered: true } }]);
});

const obligation = { kind: 'BOOKING', assignment_id: 21, shift_id: 22, pharmacy_id: 101 };
const accountWithBooking = { ...active, booking_obligations: [obligation] };
const rosterOnly = { ...active, booking_obligations: [{ ...obligation, kind: 'INTERNAL_ROSTER' }] };
const blocked = { code: 'account_bookings_outstanding', detail: 'Resolve your confirmed bookings through the normal cancellation workflow before requesting deletion.',
  booking_obligations: [obligation], cancellation_path: '/dashboard/booking-cancellations' };

for (const width of [390, 1440]) test(`known booking blocker gives a next step before collecting deletion details at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 850 : 1000 });
  let reads = 0;
  const writes = [];
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method }) => {
    if (!path.endsWith('/account/')) return undefined;
    if (method === 'GET') return json(route, ++reads === 1 ? accountWithBooking : rosterOnly);
    writes.push(method);
    return json(route, blocked, 409);
  });

  const panel = await openAccountPanel(page);
  if (process.env.CT_ACCOUNT_BASELINE) {
    await panel.getByRole('button', { name: 'I prefer to delete my account' }).click();
    await expect(panel.getByRole('textbox', { name: 'Reason for leaving' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Request deletion in 30 days' })).toBeDisabled();
  } else {
    await expect(panel.getByText('Resolve confirmed bookings first', { exact: true })).toBeVisible();
    await expect(panel.getByRole('textbox', { name: 'Reason for leaving' })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'I prefer to delete my account' })).toHaveCount(0);
    const review = panel.getByRole('button', { name: 'Review cancellations' });
    expect((await review.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const axe = process.env.CT_P4_AXE_JS;
    if (axe) {
      await page.addScriptTag({ path: axe });
      const violations = await panel.evaluate(async root => (await window.axe.run(root, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })));
      expect(violations).toEqual([]);
    }
  }
  await page.evaluate(() => document.fonts.ready);
  if (process.env.CT_ACCOUNT_VISUAL_DIR) {
    const phase = process.env.CT_ACCOUNT_BASELINE ? 'before' : 'after';
    await panel.screenshot({ path: `${process.env.CT_ACCOUNT_VISUAL_DIR}/closure-${width}-${phase}.png`, animations: 'disabled' });
    // Compare the same first-glance viewport below the sticky masthead.
    await panel.evaluate(root => {
      root.scrollIntoView({ block: 'start', behavior: 'instant' });
      let container = root.parentElement;
      while (container && !(container.scrollHeight > container.clientHeight && /auto|scroll/.test(getComputedStyle(container).overflowY))) {
        container = container.parentElement;
      }
      (container ?? window).scrollBy({ top: -116, behavior: 'instant' });
    });
    await page.screenshot({ path: `${process.env.CT_ACCOUNT_VISUAL_DIR}/viewport-${width}-${phase}.png`, animations: 'disabled' });
  }
  if (process.env.CT_ACCOUNT_BASELINE) return;
  if (width === 1440) {
    const review = panel.getByRole('button', { name: 'Review cancellations' });
    await review.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/dashboard\/booking-cancellations$/);
  } else {
    await panel.getByRole('button', { name: 'Check if I can request deletion' }).click();
    await expect(panel.getByText(/internal roster assignment/)).toBeVisible();
    await panel.getByRole('button', { name: 'I prefer to delete my account' }).click();
    await expect(panel.getByText(/financial records remain for seven years/)).toBeVisible();
    await expect(panel.getByRole('textbox', { name: 'Reason for leaving' })).toBeVisible();
    expect(reads).toBe(2);
  }
  expect(writes).toEqual([]);
});

test('a booking created during deletion review interrupts the form without sending again', async ({ page }) => {
  let reads = 0;
  const writes = [];
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method }) => {
    if (!path.endsWith('/account/')) return undefined;
    if (method === 'GET') { reads++; return json(route, active); }
    writes.push(method);
    return json(route, blocked, 409);
  });
  const panel = await openAccountPanel(page);
  await panel.getByRole('button', { name: 'I prefer to delete my account' }).click();
  const reason = panel.getByRole('textbox', { name: 'Reason for leaving' });
  await reason.fill('Synthetic private reason');
  await panel.getByRole('textbox', { name: 'Type DELETE to request deletion' }).fill('DELETE');
  await panel.getByRole('button', { name: 'Request deletion in 30 days' }).click();
  await expect(panel.getByText('Resolve confirmed bookings first', { exact: true })).toBeVisible();
  await expect(reason).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Review cancellations' })).toBeFocused();
  await panel.getByRole('button', { name: 'Check if I can request deletion' }).click();
  await expect(reason).toHaveValue('Synthetic private reason');
  await expect(panel.getByRole('textbox', { name: 'Type DELETE to request deletion' })).toHaveValue('');
  expect(reads).toBe(2);
  expect(writes).toEqual(['DELETE']);
});

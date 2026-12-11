import { test, expect } from '@playwright/test';
import { syntheticKioskReceipt, submitSyntheticKioskPin } from './support/syntheticKioskReceipt.mjs';
import { standaloneKioskUrl } from './support/kioskEntry.mjs';

for (const [label, width, height] of [['terminal', 1280, 800], ['enlarged', 640, 640]]) {
  test(`${label === 'enlarged' ? 'An' : 'A'} ${label} kiosk shows local clock and break receipts without claiming server approval`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height });
    const { worker, blocked } = await syntheticKioskReceipt(page, standaloneKioskUrl(baseURL).origin, [
      { action: 'CLOCKED_IN', queued: true, confirmError: true },
      { action: 'BREAK_START', queued: false, recovered: true },
    ]);
    await page.goto(standaloneKioskUrl(baseURL).href);
    if (label === 'enlarged') await page.addStyleTag({ content: 'html { font-size: 150% }' });
    const staffInput = page.locator('input[placeholder="Staff email or ID"]');
    await submitSyntheticKioskPin(page, 'Confirm clock in');
    const receipt = page.getByRole('region', { name: 'Clock-in saved on this kiosk' });
    const receiptStatus = receipt.getByRole('status');
    await expect(receiptStatus).toContainText('Waiting to send to ChemistTasker.');
    await expect(receiptStatus).toContainText(worker.split(/\s+/)[0]);
    await expect(receiptStatus).toContainText('Recorded time: Fri, 4 Dec 2026, 3:59 pm AEST');
    await expect(receiptStatus).not.toContainText(/confirmed by|accepted by/i);
    await expect(receipt).toBeFocused();
    await expect(staffInput).toHaveValue('');
    const bounds = await receipt.boundingBox();
    await expect(page.getByRole('heading', { name: 'Use your staff PIN', includeHidden: true })).toBeHidden();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      const findings = await receipt.evaluate(async node => (await window.axe.run(node, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id));
      expect(findings).toEqual([]);
    }
    await page.screenshot({ path: testInfo.outputPath(`${label}-queued-clock-in.png`), animations: 'disabled' });
    const done = receipt.getByRole('button', { name: 'Dismiss attendance receipt' });
    const doneBounds = await done.boundingBox();
    expect(doneBounds.width).toBeGreaterThanOrEqual(44);
    expect(doneBounds.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Tab');
    await expect(done).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(receipt).toHaveCount(0);
    await expect(staffInput).toBeFocused();
    await expect(page.getByText(worker.split(/\s+/)[0], { exact: true })).toHaveCount(0);

    await page.getByRole('group', { name: 'Staff breaks' }).getByRole('button', { name: 'Paid break (10 min)' }).click();
    await submitSyntheticKioskPin(page, 'Confirm start break');
    const recovered = page.getByRole('region', { name: 'Earlier break start found' });
    await expect(recovered).toContainText('This confirms the kiosk’s copy only.');
    await expect(recovered).not.toContainText('Waiting to send to ChemistTasker.');
    await page.screenshot({ path: testInfo.outputPath(`${label}-recovered-break.png`), animations: 'disabled' });
    await expect.poll(() => page.evaluate(() => window.syntheticReceiptAudit)).toEqual([
      { command: 'prepare', action: 'CLOCK_IN' },
      { command: 'capture', action: 'CLOCK_IN', breakKind: null },
      { command: 'confirm receipt' },
      { command: 'prepare', action: 'BREAK_START' },
      { command: 'capture', action: 'BREAK_START', breakKind: 'PAID' },
      { command: 'confirm receipt' },
    ]);
    expect(blocked).toEqual([]);
  });
}

test('unknown desktop capture does not display a stale receipt or automatically retry', async ({ page, baseURL }) => {
  const { blocked } = await syntheticKioskReceipt(page, standaloneKioskUrl(baseURL).origin, [
    { action: 'CLOCKED_IN', queued: true },
    { error: 'Internal disk write response interrupted' },
  ]);
  await page.goto(standaloneKioskUrl(baseURL).href);
  await submitSyntheticKioskPin(page, 'Confirm clock in');
  await expect(page.getByRole('region', { name: 'Clock-in saved on this kiosk' })).toBeVisible();
  await page.getByRole('group', { name: 'Staff breaks' }).getByRole('button', { name: 'Unpaid break (30 min)' }).click();
  await submitSyntheticKioskPin(page, 'Confirm start break');
  await expect(page.getByRole('alert').filter({ hasText: 'Ask your manager to check attendance before entering it again.' })).toBeVisible();
  await expect(page.getByText('Internal disk write response interrupted')).toHaveCount(0);
  await expect(page.getByRole('region', { name: /clock-in saved|break start saved/i })).toHaveCount(0);
  expect(await page.evaluate(() => window.syntheticReceiptAudit.filter(x => x.command !== 'prepare'))).toEqual([
    { command: 'capture', action: 'CLOCK_IN', breakKind: null },
    { command: 'confirm receipt' },
    { command: 'capture', action: 'BREAK_START', breakKind: 'UNPAID' },
  ]);
  expect(blocked).toEqual([]);
});

test('server-backed browser clock distinguishes confirmed from provisional cover', async ({ page, baseURL }) => {
  const { blocked, browserWrites } = await syntheticKioskReceipt(page, standaloneKioskUrl(baseURL).origin, [
    { action: 'CLOCKED_IN', started_at: '2026-12-04T05:59:00Z', worker_name: 'Synthetic worker', is_provisional: true },
    { action: 'CLOCKED_OUT', ended_at: '2026-12-04T05:59:00Z', worker_name: 'Synthetic worker', is_provisional: false },
    { status: 503, error: 'Synthetic internal upstream error' },
  ], { desktop: false });
  await page.goto(standaloneKioskUrl(baseURL).href);
  for (const label of ['Clock-in recorded for review', 'Clock-out confirmed']) {
    await submitSyntheticKioskPin(page, 'Confirm clock in / out');
    const receipt = page.getByRole('region', { name: label });
    await expect(receipt.getByRole('status')).toContainText('3:59 pm AEST');
    if (label.includes('review')) await expect(receipt).toContainText('Your manager must approve this cover');
    else await expect(receipt).not.toContainText('Your manager must approve this cover');
    await expect(receipt).not.toContainText('Waiting to send');
    await receipt.getByRole('button', { name: 'Dismiss attendance receipt' }).click();
  }
  await submitSyntheticKioskPin(page, 'Confirm clock in / out');
  await expect(page.getByRole('alert').filter({ hasText: 'Ask your manager to check attendance before entering it again.' })).toBeVisible();
  await expect(page.getByText('Synthetic internal upstream error')).toHaveCount(0);
  await expect(page.getByRole('region', { name: /clock-(?:in|out) (?:confirmed|recorded)/i })).toHaveCount(0);
  expect(browserWrites).toEqual(['POST', 'POST', 'POST']);
  expect(blocked).toEqual([]);
});

for (const [width, height, zoom] of [[1280, 800, '100%'], [640, 640, '150%']]) {
  test(`an unattended kiosk receipt clears its staff name and returns focus at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height });
    const { worker, blocked, browserWrites } = await syntheticKioskReceipt(page, standaloneKioskUrl(baseURL).origin, [
      { action: 'CLOCKED_IN', queued: true },
    ]);
    await page.clock.install({ time: new Date('2026-12-04T06:00:00Z') });
    await page.goto(standaloneKioskUrl(baseURL).href);
    await page.addStyleTag({ content: `html { font-size: ${zoom} }` });
    await submitSyntheticKioskPin(page, 'Confirm clock in');
    const receipt = page.getByRole('region', { name: 'Clock-in saved on this kiosk' });
    await expect(receipt).toBeFocused();
    await expect(receipt).toContainText(worker.split(/\s+/)[0]);
    await page.clock.fastForward(6100);
    await expect(receipt).toHaveCount(0);
    await expect(page.getByText(worker.split(/\s+/)[0], { exact: true })).toHaveCount(0);
    const staff = page.getByRole('textbox', { name: 'Staff email or ID' });
    await expect(staff).toBeFocused();
    await expect(staff).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Confirm clock in', exact: true })).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath(`kiosk-ready-after-privacy-timeout-${width}.png`), animations: 'disabled' });
    expect(await page.evaluate(() => window.syntheticReceiptAudit)).toEqual([
      { command: 'prepare', action: 'CLOCK_IN' },
      { command: 'capture', action: 'CLOCK_IN', breakKind: null },
      { command: 'confirm receipt' },
    ]);
    expect(browserWrites).toEqual([]);
    expect(blocked).toEqual([]);
  });
}

for (const [width, height, rootText] of [[1280, 800, '100%'], [640, 640, '150%']]) {
  test(`an unconfirmed PIN clock shows a visible response beside Confirm at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { blocked, browserWrites } = await syntheticKioskReceipt(page, standaloneKioskUrl(baseURL).origin, [
      { error: 'Synthetic internal delivery interruption' },
    ]);
    await page.goto(standaloneKioskUrl(baseURL).href);
    await page.addStyleTag({ content: `html { font-size: ${rootText} }` });
    const form = page.getByRole('region', { name: 'Staff PIN', exact: true });
    const confirm = form.getByRole('button', { name: 'Confirm clock in', exact: true });
    await expect(form.getByRole('heading', { name: 'Use your staff PIN' })).toBeVisible();
    await expect(confirm).toBeDisabled();
    await confirm.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`counter-ready-${width}.png`), animations: 'disabled' });
    await form.getByLabel('Staff email or ID').fill('synthetic.staff@example.test');
    for (const digit of '1234') await form.getByRole('button', { name: digit, exact: true }).click();
    await confirm.scrollIntoViewIfNeeded();
    await confirm.press('Enter');
    const alert = form.getByRole('alert');
    await expect(alert).toContainText('Ask your manager to check attendance before entering it again.');
    await expect(form.getByText('Synthetic internal delivery interruption')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Clock-in saved on this kiosk' })).toHaveCount(0);
    await expect(form.getByLabel('Staff PIN, 4 digits entered')).toBeVisible();
    await expect(confirm).toBeEnabled();
    const bounds = await alert.boundingBox();
    const action = await confirm.boundingBox();
    const metrics = { responseTop: Math.round(bounds.y), responseBottom: Math.round(bounds.y + bounds.height), confirmBottom: Math.round(action.y + action.height), gapFromConfirm: Math.round(action.y - bounds.y - bounds.height), viewportHeight: height };
    console.log(`PIN response at ${width}px:`, JSON.stringify(metrics));
    await page.screenshot({ path: testInfo.outputPath(`counter-error-${width}.png`), animations: 'disabled' });
    expect(await page.evaluate(() => window.syntheticReceiptAudit)).toEqual([
      { command: 'prepare', action: 'CLOCK_IN' },
      { command: 'capture', action: 'CLOCK_IN', breakKind: null },
    ]);
    expect(browserWrites).toEqual([]);
    expect(blocked).toEqual([]);
    expect(metrics.responseTop).toBeGreaterThanOrEqual(0);
    expect(metrics.responseBottom).toBeLessThanOrEqual(height);
    expect(metrics.gapFromConfirm).toBeGreaterThanOrEqual(0);
    expect(metrics.gapFromConfirm).toBeLessThanOrEqual(24);
    expect(metrics.confirmBottom).toBeLessThanOrEqual(height);
    await expect(confirm).toHaveAccessibleDescription(/Ask your manager to check attendance/);
    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      const findings = await alert.evaluate(async node => (await window.axe.run(node, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id));
      expect(findings).toEqual([]);
    }
  });
}

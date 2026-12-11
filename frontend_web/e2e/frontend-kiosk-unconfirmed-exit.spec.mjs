import { test, expect } from '@playwright/test';
import { syntheticKioskReceipt, submitSyntheticKioskPin } from './support/syntheticKioskReceipt.mjs';
import { standaloneKioskUrl } from './support/kioskEntry.mjs';

for (const [width, height, textSize] of [[320, 800, '150%'], [1280, 800, '100%']]) {
  test(`desktop kiosk can clear an unconfirmed staff action without repeating it at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { origin, href } = standaloneKioskUrl(baseURL);
    const { blocked, browserWrites } = await syntheticKioskReceipt(page, origin, [
      { error: 'Synthetic internal delivery interruption' },
      { action: 'CLOCKED_IN', queued: true },
    ]);
    await page.goto(href);
    await page.addStyleTag({ content: `html { font-size: ${textSize} }` });
    const form = page.getByRole('region', { name: 'Staff PIN', exact: true });
    const identifier = form.getByRole('textbox', { name: 'Staff email or ID' });
    const ready = form.getByRole('button', { name: 'Confirm clock in', exact: true });
    const clear = form.getByRole('button', { name: 'Clear my details', exact: true });
    const snapshot = async (label) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: testInfo.outputPath(`${label}-${width}.png`), animations: 'disabled' });
    };

    await expect(ready).toBeDisabled();
    await expect(clear).toHaveCount(0);
    await snapshot('counter-healthy');
    await form.getByRole('group', { name: 'Staff breaks' }).getByRole('button', { name: 'Paid break (10 min)', exact: true }).click();
    await submitSyntheticKioskPin(page, 'Confirm start break');
    const warning = form.getByRole('alert').filter({ hasText: 'Attendance not confirmed' });
    await expect(warning).toContainText('Ask your manager to check attendance before entering it again.');
    await expect(form.getByText('Synthetic internal delivery interruption')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Break start saved on this kiosk' })).toHaveCount(0);
    await expect(identifier).toHaveValue('synthetic.staff@example.test');
    await expect(form.getByLabel('Staff PIN, 4 digits entered')).toBeVisible();
    await snapshot('counter-unconfirmed');
    if (process.env.CT_KIOSK_CHARACTERIZE_BASELINE === '1') {
      await expect(clear).toHaveCount(0);
      return;
    }

    await expect(clear).toBeVisible();
    await clear.scrollIntoViewIfNeeded();
    const box = await clear.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    await expect(clear).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await snapshot('counter-unconfirmed-action');
    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      const findings = await clear.locator('..').evaluate(async node => (await window.axe.run(node, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id));
      expect(findings).toEqual([]);
    }

    // Tab from Confirm to the secondary exit; it must never trigger another capture.
    const confirm = form.getByRole('button', { name: 'Confirm start break', exact: true });
    await confirm.focus();
    await page.keyboard.press('Tab');
    await expect(clear).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(identifier).toBeFocused();
    await expect(identifier).toBeInViewport();
    await expect(identifier).toHaveValue('');
    await expect(form.getByLabel('Staff PIN, 0 digits entered')).toBeVisible();
    await expect(warning).toHaveCount(0);
    await expect(clear).toHaveCount(0);
    await expect(ready).toBeDisabled();
    expect(await page.evaluate(() => window.syntheticReceiptAudit)).toEqual([
      { command: 'prepare', action: 'BREAK_START' },
      { command: 'capture', action: 'BREAK_START', breakKind: 'PAID' },
    ]);

    // A new, explicitly entered action still follows the same local queued receipt path.
    await submitSyntheticKioskPin(page, 'Confirm clock in');
    const receipt = page.getByRole('region', { name: 'Clock-in saved on this kiosk' });
    await expect(receipt).toContainText('Waiting to send to ChemistTasker.');
    await expect(receipt).not.toContainText(/confirmed by|accepted by/i);
    await expect.poll(() => page.evaluate(() => window.syntheticReceiptAudit)).toEqual([
      { command: 'prepare', action: 'BREAK_START' },
      { command: 'capture', action: 'BREAK_START', breakKind: 'PAID' },
      { command: 'prepare', action: 'CLOCK_IN' },
      { command: 'capture', action: 'CLOCK_IN', breakKind: null },
      { command: 'confirm receipt' },
    ]);
    expect(browserWrites).toEqual([]);
    expect(blocked).toEqual([]);
  });
}

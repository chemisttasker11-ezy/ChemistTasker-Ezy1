import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const isBaseline = process.env.CT_OWNER_PIN_BASELINE === '1';
const ownerAttendance = '/dashboard/owner/attendance';
const pinPath = '/api/v1/attendance/worker/pin/update/';
const pharmacies = [{ id: 101, name: 'Smoke Pharmacy' }];

async function mockOwner(page, firstUnavailable = false, trueEmpty = false, malformed = false) {
  const reads = [], writes = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
  await installApiFixture(page, roleUsers.owner, async (route, { path, method }) => {
    if (path !== pinPath) return;
    if (method !== 'GET') { writes.push(method); return json(route, {}, 400); }
    reads.push(path);
    if (malformed && reads.length === 1) return json(route, { pharmacies: { unavailable: true } });
    return firstUnavailable && reads.length === 1
      ? json(route, { detail: 'Synthetic pharmacy list interruption' }, 503)
      : json(route, { pharmacies: trueEmpty ? [] : pharmacies });
  });
  await page.goto(ownerAttendance);
  await expect(page).toHaveURL(new RegExp(ownerAttendance + '$'));
  await expect(page.getByRole('heading', { name: 'My attendance' })).toBeVisible();
  const trigger = page.getByRole('button', { name: 'Change PIN' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Change kiosk PIN' });
  return { reads, writes, dialog, trigger };
}

for (const [width, scale] of [[320, 175], [390, 100]]) {
  test(`owner PIN read failure has a direct, read-only recovery at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 750 });
    const { reads, writes, dialog, trigger } = await mockOwner(page, true);
    if (scale !== 100) await page.addStyleTag({ content: `html { font-size: ${scale}% !important; }` });
    const alert = dialog.getByRole('alert');
    await expect(alert).toContainText(isBaseline ? 'Unable to load your pharmacies.' : 'Unable to load the pharmacy list.');
    await expect(alert).not.toContainText('Synthetic');
    await expect(dialog.getByLabel(/New PIN/)).toHaveCount(0);
    await expect(dialog.getByText(/accepted staff membership/)).toHaveCount(0);
    const retry = dialog.getByRole('button', { name: 'Try again', exact: true });
    await page.screenshot({ path: info.outputPath(`owner-pin-failed-${width}.png`), animations: 'disabled' });
    if (isBaseline) {
      await expect(retry).toHaveCount(0);
      await expect(alert).toContainText('Close this dialog and try again.');
    } else {
      await expect(retry).toBeVisible();
      await expect(retry).toBeInViewport({ ratio: 1 });
      const bounds = await retry.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.width).toBeGreaterThanOrEqual(44);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(await alert.locator('.MuiAlert-message').evaluate(el =>
        el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      if (process.env.CT_OWNER_PIN_AXE) {
        await page.addScriptTag({ path: process.env.CT_OWNER_PIN_AXE });
        const ids = await dialog.evaluate(async (el) => (await window.axe.run(el, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })).violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })));
        expect(ids).toEqual([]);
      }
      await retry.press('Enter');
      await expect(dialog.getByText('Smoke Pharmacy', { exact: true })).toBeVisible();
      await expect(dialog.getByLabel(/New PIN/)).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Save PIN' })).toBeDisabled();
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(reads).toEqual(Array(isBaseline ? 1 : 2).fill(pinPath));
    expect(writes).toEqual([]);
  });
}

test('owner PIN genuine empty still leads to existing staff invitations', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { reads, writes, dialog } = await mockOwner(page, false, true);
  await expect(dialog.getByText(/accepted staff membership/)).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'invitations', exact: true })).toHaveAttribute('href', '/dashboard/admin-invitations');
  await expect(dialog.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Save PIN' })).toHaveCount(0);
  expect(reads).toEqual([pinPath]);
  expect(writes).toEqual([]);
});

test('owner PIN incomplete response never looks like a verified empty list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { reads, writes, dialog } = await mockOwner(page, false, false, true);
  const invites = dialog.getByRole('link', { name: 'invitations', exact: true });
  if (isBaseline) {
    await expect(invites).toBeVisible();
  } else {
    await expect(dialog.getByRole('alert')).toContainText('Unable to load the pharmacy list.');
    await expect(invites).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Try again' }).click();
    await expect(dialog.getByText('Smoke Pharmacy', { exact: true })).toBeVisible();
  }
  expect(reads).toEqual(Array(isBaseline ? 1 : 2).fill(pinPath));
  expect(writes).toEqual([]);
});

test('owner PIN successful desktop dialog preserves the existing control', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { reads, writes, dialog } = await mockOwner(page);
  await expect(dialog.getByText('Smoke Pharmacy', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel(/New PIN/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save PIN' })).toBeDisabled();
  await page.screenshot({ path: info.outputPath('owner-pin-ready-1440.png'), animations: 'disabled' });
  expect(reads).toEqual([pinPath]);
  expect(writes).toEqual([]);
});

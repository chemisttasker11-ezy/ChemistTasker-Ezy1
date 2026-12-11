import { expect, test } from '@playwright/test';
import { resolve, sep } from 'node:path';

const origin = process.env.PLAYWRIGHT_KIOSK_ORIGIN;
const dist = process.env.CT_KIOSK_STATIC_DIRECTORY;
test.skip(!origin || !dist, 'Requires the isolated standalone kiosk acceptance build');

for (const [width, textSize] of [[640, '150%'], [1280, '100%']]) {
  test(`manager access can recover from an unavailable PIN check at ${width}px`, async ({ page }, info) => {
    const base = new URL(origin);
    expect(base.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const blocked = [], runtimeErrors = [];
    page.on('pageerror', error => runtimeErrors.push(error.message));
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setFixedTime('2026-12-04T06:00:00Z');
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      const file = resolve(dist, `.${url.pathname}`);
      if (url.origin === base.origin && req.method() === 'GET' && !url.pathname.startsWith('/api/') &&
        file.startsWith(resolve(dist) + sep)) return route.fulfill({ path: file });
      blocked.push([req.method(), url.pathname]);
      return route.abort();
    });
    await page.addInitScript(({ textSize }) => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = textSize; });
      const status = { paired: true, public_signing_key: 'synthetic-pair', installation_id: 'synthetic-terminal',
        pharmacy_id: 101, pharmacy_name: 'Banksia Commons Community Pharmacy', pharmacy_timezone: 'Australia/Brisbane' };
      window.managerSetupCalls = [];
      window.__TAURI_INTERNALS__ = { invoke: async (command, args) => {
        switch (command) {
          case 'kiosk_status': return status;
          case 'fetch_online_qr': return { ...status, qr_token: 'synthetic-qr', expires_at: new Date(Date.now() + 45000).toISOString(), refresh_interval_seconds: 45 };
          case 'verify_dashboard_pin': {
            window.managerSetupCalls.push('verify');
            if (args.pin === '111111') return false;
            if (args.pin !== '123456') throw Error('Unexpected fixture PIN');
            if (window.managerSetupCalls.length === 2) {
              await new Promise(resolve => { window.releasePinCheck = resolve; });
              throw Error('synthetic native diagnostic');
            }
            return true;
          }
          case 'pending_count': window.managerSetupCalls.push('count'); return 0;
          default: window.managerSetupCalls.push(command); throw Error('Unexpected fixture command');
        }
      } };
    }, { textSize });

    await page.goto(new URL('/kiosk.html', origin).href);
    await page.getByRole('button', { name: 'Kiosk settings' }).click();
    const dialog = page.getByRole('dialog', { name: 'Manager access' });
    const pin = dialog.getByLabel('Dashboard PIN', { exact: true });
    const unlock = dialog.getByRole('button', { name: 'Unlock settings', exact: true });
    const settings = page.getByRole('dialog', { name: 'Kiosk Terminal Settings' });
    await expect(pin).toBeFocused();
    await page.screenshot({ path: info.outputPath('healthy-unlock.png'), animations: 'disabled' });
    await pin.fill('111111');
    await pin.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText('Dashboard PIN is incorrect.');
    await expect(pin).toHaveAttribute('aria-invalid', 'true');
    await expect(settings).toHaveCount(0);

    await pin.fill('123456');
    await pin.press('Enter');
    await expect.poll(() => page.evaluate(() => window.managerSetupCalls)).toEqual(['verify', 'verify']);
    await expect(pin).toBeDisabled();
    await expect(settings).toHaveCount(0);
    await page.evaluate(() => window.releasePinCheck());
    const error = dialog.getByRole('alert');
    if (process.env.CT_KIOSK_CHARACTERIZE_BASELINE === '1') {
      await expect(error).toContainText('synthetic native diagnostic');
      return;
    }
    await expect(error).toHaveText('Kiosk settings couldn’t be checked. Try unlocking again.');
    await expect(pin).not.toHaveAttribute('aria-invalid', 'true');
    await expect(pin).toHaveValue('123456');
    await expect(unlock).toBeEnabled();
    await expect(settings).toHaveCount(0);
    const box = await unlock.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    await expect(unlock).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('unavailable-unlock.png'), animations: 'disabled' });
    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      expect(await dialog.evaluate(async node => (await window.axe.run(node, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id))).toEqual([]);
    }
    await pin.focus();
    await pin.press('Tab'); // Cancel.
    await page.keyboard.press('Tab'); // Retry.
    await expect(unlock).toBeFocused();
    await unlock.press('Enter');
    await expect(settings).toBeVisible();
    await expect(settings.getByRole('status')).toContainText('No attendance events waiting to upload.');
    expect(await page.evaluate(() => window.managerSetupCalls)).toEqual(['verify', 'verify', 'verify', 'count']);
    expect(blocked).toEqual([]);
    expect(runtimeErrors).toEqual([]);
  });
}

test('a locked dashboard PIN says so instead of suggesting an immediate retry', async ({ page }) => {
  const base = new URL(origin);
  const blocked = [], runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(error.message));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    const file = resolve(dist, `.${url.pathname}`);
    if (url.origin === base.origin && req.method() === 'GET' && !url.pathname.startsWith('/api/') &&
      file.startsWith(resolve(dist) + sep)) return route.fulfill({ path: file });
    blocked.push([req.method(), url.pathname]);
    return route.abort();
  });
  await page.addInitScript(() => {
    const status = { paired: true, public_signing_key: 'synthetic-pair', installation_id: 'synthetic-terminal',
      pharmacy_id: 101, pharmacy_name: 'Banksia Commons Community Pharmacy', pharmacy_timezone: 'Australia/Brisbane' };
    window.managerSetupCalls = [];
    window.__TAURI_INTERNALS__ = { invoke: async (command) => {
      switch (command) {
        case 'kiosk_status': return status;
        case 'fetch_online_qr': return { ...status, qr_token: 'synthetic-qr', expires_at: new Date(Date.now() + 45000).toISOString(), refresh_interval_seconds: 45 };
        // Tauri rejects with the command's Err(String) as-is: lib.rs verify_dashboard_pin_from after 5 failures.
        case 'verify_dashboard_pin': window.managerSetupCalls.push('verify'); throw 'Dashboard access is temporarily locked';
        default: window.managerSetupCalls.push(command); throw Error('Unexpected fixture command');
      }
    } };
  });

  await page.goto(new URL('/kiosk.html', origin).href);
  await page.getByRole('button', { name: 'Kiosk settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Manager access' });
  const pin = dialog.getByLabel('Dashboard PIN', { exact: true });
  await pin.fill('123456');
  await pin.press('Enter');
  const error = dialog.getByRole('alert');
  await expect(error).toHaveText('Too many incorrect PINs. Manager access is locked for up to 15 minutes.');
  await expect(error).not.toContainText(/try unlocking again/i);
  await expect(pin).toHaveValue('');
  await expect(dialog.getByRole('button', { name: 'Unlock settings', exact: true })).toBeDisabled();
  await expect(page.getByRole('dialog', { name: 'Kiosk Terminal Settings' })).toHaveCount(0);
  expect(await page.evaluate(() => window.managerSetupCalls)).toEqual(['verify']);
  expect(blocked).toEqual([]);
  expect(runtimeErrors).toEqual([]);
});

import { expect, test } from '@playwright/test';
import { resolve, sep } from 'node:path';

const origin = process.env.PLAYWRIGHT_KIOSK_ORIGIN;
const assets = process.env.CT_KIOSK_STATIC_DIRECTORY && resolve(process.env.CT_KIOSK_STATIC_DIRECTORY);
test.skip(!origin || !assets, 'Requires the isolated standalone kiosk acceptance build');

for (const [width, textSize] of [[640, '150%'], [1280, '100%']]) {
  test(`a partial kiosk upload checks the residual queue without replay at ${width}px`, async ({ page }, info) => {
    const url = new URL('/kiosk.html', origin);
    expect(url.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const blocked = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setFixedTime('2026-12-04T06:00:00Z');
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => {
      const request = route.request();
      const target = new URL(request.url());
      const file = resolve(assets, `.${target.pathname}`);
      if (target.origin === url.origin && request.method() === 'GET' &&
        !target.pathname.startsWith('/api/') && file.startsWith(assets + sep)) {
        return route.fulfill({ path: file });
      }
      blocked.push([request.method(), target.pathname]);
      return route.abort();
    });

    await page.addInitScript(({ textSize }) => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = textSize; });
      const status = {
        paired: true, public_signing_key: 'synthetic-partial-pair', installation_id: 'synthetic-partial-terminal',
        pharmacy_id: 101, pharmacy_name: 'Banksia Commons Community Pharmacy', pharmacy_timezone: 'Australia/Brisbane',
      };
      const audit = {
        events: ['readback-needs-review', 'residual-waiting'], uploads: [], calls: [], unexpected: [],
      };
      window.partialUploadAudit = audit;
      let reads = 0;
      window.__TAURI_INTERNALS__ = { invoke: async (command, args) => {
        switch (command) {
          case 'kiosk_status': return status;
          case 'fetch_online_qr':
            return { ...status, qr_token: 'synthetic-partial-qr', expires_at: new Date(Date.now() + 45000).toISOString(), refresh_interval_seconds: 45 };
          case 'verify_dashboard_pin':
            audit.calls.push('verify');
            return args.pin === '901234';
          case 'pending_count':
            audit.calls.push('count');
            reads++;
            if (reads === 2) throw new Error('Synthetic local queue diagnostic');
            if (reads === 3) return new Promise(resolve => {
              window.releaseResidualCount = () => resolve(audit.events.length);
            });
            return audit.events.length;
          case 'sync_now': {
            const expected = audit.uploads.length === 0 ? 'readback-needs-review' : 'residual-waiting';
            if (audit.events[0] !== expected) {
              audit.unexpected.push('Sync attempted with the wrong head or an empty queue');
              throw new Error('Unexpected upload attempt');
            }
            audit.calls.push('sync');
            const event_id = audit.events.shift();
            audit.uploads.push(event_id);
            return { results: [{ event_id, result: event_id === 'readback-needs-review' ? 'needs_review' : 'accepted' }] };
          }
          default:
            audit.unexpected.push(command);
            throw new Error('Unexpected bridge command: ' + command);
        }
      } };
    }, { textSize });

    await page.goto(url.href);
    const kioskSettings = page.getByRole('button', { name: 'Kiosk settings' });
    const unlock = page.getByRole('dialog', { name: 'Manager access' });
    const pin = unlock.getByLabel('Dashboard PIN', { exact: true });
    const settings = page.getByRole('dialog', { name: 'Kiosk Terminal Settings' });
    const queueStatus = settings.getByRole('status');
    const sync = settings.getByRole('button', { name: 'Sync Now', exact: true });
    const check = settings.getByRole('button', { name: 'Check waiting records', exact: true });
    const cancel = settings.getByRole('button', { name: 'Cancel', exact: true });
    const disconnect = settings.getByRole('button', { name: 'Disconnect Device' });
    const audit = () => page.evaluate(() => window.partialUploadAudit);
    const enterSettings = async () => {
      await kioskSettings.press('Enter');
      await expect(pin).toHaveValue('');
      await pin.fill('901234');
      await pin.press('Enter');
      await expect(settings).toBeVisible();
    };
    const screenshot = async name => {
      await page.evaluate(() => document.fonts.ready);
      await settings.screenshot({ path: info.outputPath(name), animations: 'disabled' });
    };
    const checkVisible = async locator => {
      await expect(locator).toBeInViewport({ ratio: 1 });
      const rect = await locator.boundingBox();
      expect(rect.width).toBeGreaterThanOrEqual(44);
      expect(rect.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (process.env.CT_KIOSK_AXE_JS) {
        if (!await page.evaluate(() => Boolean(window.axe))) await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
        expect(await settings.evaluate(async node => (await window.axe.run(node, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
        })).violations.map(({ id }) => id))).toEqual([]);
      }
    };

    await expect(page.locator('svg title').filter({ hasText: 'Attendance QR code' })).toHaveCount(1);
    await enterSettings();
    await expect(queueStatus).toHaveText('2 attendance events waiting to sync.');
    await expect(disconnect).toBeDisabled();

    await sync.press('Enter');
    const reviewMessage = settings.getByText('1 attendance event needs manager review and did not count as attendance yet.', { exact: true });
    await expect(reviewMessage).toBeVisible();
    await expect(queueStatus).toHaveText('Waiting attendance records couldn’t be checked.');
    await expect(settings).not.toContainText(/Synthetic local queue diagnostic|accepted by ChemistTasker/);
    await expect(disconnect).toBeDisabled();
    await expect(check).toBeFocused();
    await checkVisible(check);
    await screenshot('partial-upload-queue-unavailable.png');

    await check.press('Enter');
    await page.waitForFunction(() => typeof window.releaseResidualCount === 'function');
    await expect(check).toBeDisabled();
    await expect(cancel).toBeDisabled();
    await expect(disconnect).toBeDisabled();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(settings).toBeVisible();
    expect(await audit()).toEqual({
      events: ['residual-waiting'], uploads: ['readback-needs-review'],
      calls: ['verify', 'count', 'sync', 'count', 'count'], unexpected: [],
    });

    await page.evaluate(() => window.releaseResidualCount());
    await expect(queueStatus).toHaveText('1 attendance event waiting to sync.');
    await expect(reviewMessage).toBeVisible();
    await expect(disconnect).toBeDisabled();
    await expect(sync).toBeFocused();
    await checkVisible(sync);
    await screenshot('one-verified-record-remains.png');
    expect((await audit()).uploads).toEqual(['readback-needs-review']);

    await page.keyboard.press('Shift+Tab');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(settings).toHaveCount(0);
    await expect(kioskSettings).toBeFocused();
    expect((await audit()).events).toEqual(['residual-waiting']);

    await enterSettings();
    await expect(queueStatus).toHaveText('1 attendance event waiting to sync.');
    await expect(disconnect).toBeDisabled();
    expect((await audit()).uploads).toEqual(['readback-needs-review']);

    await sync.press('Enter');
    await expect(queueStatus).toHaveText('No attendance events waiting to upload.');
    await expect(settings).toContainText('1 attendance event accepted by ChemistTasker in this sync.');
    await expect(disconnect).toBeEnabled();
    expect(await audit()).toEqual({
      events: [], uploads: ['readback-needs-review', 'residual-waiting'],
      calls: ['verify', 'count', 'sync', 'count', 'count', 'verify', 'count', 'sync', 'count'], unexpected: [],
    });
    expect(errors).toEqual([]);
    expect(blocked).toEqual([]);
  });
}

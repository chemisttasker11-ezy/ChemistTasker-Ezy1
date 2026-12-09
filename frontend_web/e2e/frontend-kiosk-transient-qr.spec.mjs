import { test, expect } from '@playwright/test';
import { standaloneKioskUrl } from './support/kioskEntry.mjs';

const pharmacy = 'Banksia Commons Community Pharmacy';

for (const { width, height, text } of [
  { width: 320, height: 900, text: '150%' },
  { width: 1280, height: 900, text: '100%' },
]) {
  test(`paired kiosk gives staff and locums distinct ways forward when its online QR is unavailable at ${width}px`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime('2026-12-04T06:00:00Z');
    const unexpectedNetwork = [];
    const { origin, href } = standaloneKioskUrl(baseURL);
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin && route.request().method() === 'GET' && !url.pathname.startsWith('/api/')) return route.continue();
      unexpectedNetwork.push(url.pathname);
      return route.abort();
    });
    await page.routeWebSocket('**/*', ws => ws.close());
    await page.addInitScript(({ pharmacy, text }) => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = text; });
      window.terminalCalls = [];
      window.qrReady = true;
      window.__TAURI_INTERNALS__ = { invoke: async command => {
        window.terminalCalls.push(command);
        if (command === 'kiosk_status') return {
          paired: true, installation_id: 'synthetic-paired-terminal', pharmacy_name: pharmacy,
          pharmacy_id: 101, pharmacy_timezone: 'Australia/Brisbane',
        };
        if (command === 'fetch_online_qr') {
          if (!window.qrReady) throw 'Synthetic temporary QR interruption';
          return {
            qr_token: 'synthetic-staff-recovery-qr', expires_at: new Date(Date.now() + 45000).toISOString(),
            refresh_interval_seconds: 45, pharmacy_id: 101, pharmacy_name: pharmacy,
          };
        }
        if (command === 'pending_count') return 0;
        throw new Error('Unexpected synthetic bridge call: ' + command);
      } };
    }, { pharmacy, text });

    const scan = page.getByRole('region', { name: 'Scan in the ChemistTasker app' });
    const qr = scan.locator('svg title').filter({ hasText: 'Attendance QR code' });
    const retry = scan.getByRole('button', { name: 'Retry QR code' });
    const jump = scan.getByRole('button', { name: 'Go to staff PIN' });
    const help = scan.locator('summary');
    const staff = page.getByRole('textbox', { name: 'Staff email or ID' });
    const captures = process.env.CT_KIOSK_QR_CAPTURE;
    const screenshot = async name => {
      if (captures) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true, animations: 'disabled' });
      }
    };

    await page.goto(href);
    await expect(page.getByRole('heading', { name: pharmacy })).toBeVisible();
    await expect(qr).toHaveCount(1);
    await expect(jump).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    await screenshot('online-ready');

    // New page start with the same paired terminal and a temporary QR-only fault.
    // No staff credentials, simulated attendance or pairing requests are sent.
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => { window.qrReady = false; });
    });
    await page.reload();
    await expect(scan.getByRole('heading', { name: 'Code unavailable' })).toBeVisible();
    await expect(qr).toHaveCount(0);
    await expect(retry).toBeEnabled();
    await help.click();
    await screenshot('online-no-code');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await expect(jump).toBeVisible();
    await expect(scan.getByText('If you don’t have a staff membership here, try the QR code when it returns or tell your manager.', { exact: false })).toBeVisible();
    await expect(scan.getByText('try the QR code when it returns or tell your manager.', { exact: false }).last()).toContainText('Your manager must approve your work before you’re paid.');
    await expect(scan.getByText('Synthetic temporary QR interruption', { exact: false })).toHaveCount(0);
    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      const violations = await scan.evaluate(async node => (await window.axe.run(node, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(n => n.target) })));
      await info.attach('one-scan-region-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
      expect(violations).toEqual([]);
    }
    await jump.focus();
    await page.keyboard.press('Enter');
    await expect(staff).toBeFocused();
    expect(await page.evaluate(() => window.terminalCalls)).toEqual(['kiosk_status', 'fetch_online_qr']);
    await page.evaluate(() => { window.qrReady = true; });
    await retry.press('Enter');
    await expect(qr).toHaveCount(1);
    await expect(jump).toHaveCount(0);
    await expect(scan.getByText('If you don’t have a staff membership here, scan the QR code in the mobile app.', { exact: false })).toBeVisible();
    const invokes = await page.evaluate(() => window.terminalCalls);
    // Successful QR reads refresh the desktop pharmacy clock through a status read.
    expect(invokes).toEqual(['kiosk_status', 'fetch_online_qr', 'fetch_online_qr', 'kiosk_status']);
    expect(unexpectedNetwork).toEqual([]);
    await info.attach('synthetic-scope', { body: JSON.stringify({ invokes, unexpectedNetwork, width, text }), contentType: 'application/json' });
  });
}

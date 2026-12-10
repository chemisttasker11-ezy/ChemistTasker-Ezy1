import { test, expect } from '@playwright/test';

import { standaloneKioskUrl } from './support/kioskEntry.mjs';
const pharmacy = 'Banksia Commons Community Pharmacy';
const caseData = {
  paired: { paired: true, public_signing_key: 'synthetic-key', installation_id: 'synthetic-installation',
    pharmacy_id: 101, pharmacy_name: pharmacy, pharmacy_timezone: 'Australia/Brisbane' },
  unpaired: { paired: false, public_signing_key: 'synthetic-key', installation_id: null,
    pharmacy_id: null, pharmacy_name: null, pharmacy_timezone: null },
};
const syntheticError = 'Synthetic terminal-store error: local fixture I/O while checking registration.';

async function mount(page, origin, { width, result, recovery = false }) {
  const network = [], pageErrors = [];
  await page.setViewportSize({ width, height: width === 390 ? 960 : 800 });
  await page.clock.setFixedTime(new Date('2026-12-04T06:00:00Z'));
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && route.request().method() === 'GET' && !url.pathname.startsWith('/api/')) return route.continue();
    network.push({ method: route.request().method(), path: url.pathname, origin: url.origin });
    return route.abort();
  });
  await page.addInitScript(({ recovery, result, terminal, failure }) => {
    if (recovery) {
      // This browser-only credential must not stand in for a native status check.
      localStorage.setItem('ctk_kiosk_device_token', 'fixture-browser-token');
      localStorage.setItem('ctk_kiosk_pharmacy_id', '999');
      localStorage.setItem('ctk_kiosk_pharmacy_name', 'Previous browser site');
    }
    window.fixtureInvokes = [];
    window.fixtureStatusAttempts = [];
    window.__TAURI_INTERNALS__ = { invoke: async command => {
      window.fixtureInvokes.push(command);
      if (command === 'kiosk_status') {
        if (recovery && window.fixtureStatusAttempts.length < 2) {
          const attempt = window.fixtureStatusAttempts.length;
          await new Promise(resolve => { window.fixtureStatusAttempts.push(resolve); });
          if (attempt === 0) throw failure;
        }
        return terminal[result];
      }
      if (command === 'fetch_online_qr' && result === 'paired') return {
        qr_token: 'synthetic-kiosk-startup-control',
        expires_at: new Date(Date.now() + 45000).toISOString(),
        refresh_interval_seconds: 45, pharmacy_id: terminal.paired.pharmacy_id,
        pharmacy_name: terminal.paired.pharmacy_name,
      };
      throw Error(`Blocked unexpected synthetic native operation: ${command}`);
    } };
  }, { recovery, result, terminal: caseData, failure: syntheticError });
  return { network, pageErrors };
}

const actions = page => ({
  setup: page.getByRole('heading', { name: 'Set up your pharmacy terminal' }),
  pairCode: page.getByRole('textbox', { name: 'Pairing code', exact: true }),
  pairingQr: page.locator('svg title').filter({ hasText: 'Open terminal linking' }),
  staffQr: page.locator('svg title').filter({ hasText: 'Attendance QR code' }),
  staff: page.getByRole('textbox', { name: 'Staff email or ID' }),
  settings: page.getByRole('button', { name: 'Kiosk settings' }),
  retry: page.getByRole('button', { name: 'Check terminal status', exact: true }),
});

async function assertNoAccess(ui) {
  await expect(ui.setup).toHaveCount(0);
  await expect(ui.pairCode).toHaveCount(0);
  await expect(ui.pairingQr).toHaveCount(0);
  await expect(ui.staffQr).toHaveCount(0);
  await expect(ui.staff).toHaveCount(0);
  await expect(ui.settings).toHaveCount(0);
}

async function capture(page, info, name, facts, scan = false) {
  const invokes = await page.evaluate(() => window.fixtureInvokes);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(facts.network).toEqual([]);
  expect(facts.pageErrors).toEqual([]);
  expect(invokes.every(cmd => cmd === 'kiosk_status' || cmd === 'fetch_online_qr')).toBe(true);
  if (!process.env.CT_KIOSK_STARTUP_CAPTURE) return;
  if (scan && process.env.CT_KIOSK_AXE_JS) {
    if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
    const violations = await page.evaluate(async () => (await window.axe.run('main', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })));
    await info.attach(name + '-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
    expect(violations).toEqual([]);
  }
  await info.attach(name + '-receipt', { body: JSON.stringify({ ...facts, invokes, overflow }, null, 2), contentType: 'application/json' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
}

for (const width of [390, 1280]) {
  test(`desktop startup checks status before pairing or staff actions at ${width}px`, async ({ page, baseURL }, info) => {
    const result = width === 390 ? 'unpaired' : 'paired';
    const { origin, href } = standaloneKioskUrl(baseURL);
    const facts = await mount(page, origin, { width, result, recovery: true });
    const ui = actions(page);
    const invokes = () => page.evaluate(() => window.fixtureInvokes);
    await page.goto(href);
    await expect(page.getByRole('heading', { name: 'Checking this terminal' })).toBeVisible();
    await expect(ui.retry).toHaveCount(0);
    await assertNoAccess(ui);
    await expect.poll(invokes).toEqual(['kiosk_status']);
    await capture(page, info, 'pending', facts, true);

    await page.evaluate(() => window.fixtureStatusAttempts[0]());
    await expect(page.getByRole('alert')).toContainText('Terminal status unavailable');
    await expect(page.getByText(syntheticError)).toHaveCount(0);
    await expect(page.getByText('Previous browser site')).toHaveCount(0);
    await assertNoAccess(ui);
    await expect(ui.retry).toBeVisible();
    await capture(page, info, 'unavailable', facts, true);

    await page.keyboard.press('Tab');
    await expect(ui.retry).toBeFocused();
    await expect(ui.retry).toHaveCSS('outline-width', '2px');
    await expect(ui.retry.locator('.MuiTouchRipple-ripplePulsate')).toHaveCount(0);
    await capture(page, info, 'keyboard', facts, true);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Checking this terminal' })).toBeVisible();
    await expect(ui.retry).toHaveCount(0);
    await assertNoAccess(ui);
    await expect.poll(invokes).toEqual(['kiosk_status', 'kiosk_status']);
    await capture(page, info, 'retry-pending', facts);

    await page.evaluate(() => window.fixtureStatusAttempts[1]());
    if (result === 'unpaired') {
      await expect(ui.setup).toBeVisible();
      await expect(ui.pairCode).toBeEditable();
      await expect(ui.pairingQr).toHaveCount(1);
      await expect(ui.staff).toHaveCount(0);
      expect(await invokes()).toEqual(['kiosk_status', 'kiosk_status']);
      await capture(page, info, 'recovered-setup', facts);
    } else {
      await expect(page.getByRole('heading', { level: 1, name: pharmacy })).toBeVisible();
      await expect(ui.staffQr).toHaveCount(1);
      await expect(ui.staff).toBeVisible();
      await expect(ui.setup).toHaveCount(0);
      // Once verified, the existing staff surface gets its normal mocked QR and pharmacy clock status.
      await expect.poll(invokes).toEqual(['kiosk_status', 'kiosk_status', 'fetch_online_qr', 'kiosk_status']);
      await capture(page, info, 'recovered-staff', facts);
    }
  });

  for (const result of ['unpaired', 'paired']) {
    test(`healthy desktop ${result} comparator at ${width}px`, async ({ page, baseURL }, info) => {
      const { origin, href } = standaloneKioskUrl(baseURL);
      const facts = await mount(page, origin, { width, result });
      const ui = actions(page);
      await page.goto(href);
      if (result === 'paired') {
        await expect(page.getByRole('heading', { level: 1, name: pharmacy })).toBeVisible();
        await expect(ui.staffQr).toHaveCount(1);
        await expect(ui.staff).toBeVisible();
        await expect(ui.setup).toHaveCount(0);
      } else {
        await expect(ui.setup).toBeVisible();
        await expect(ui.pairCode).toBeEditable();
        await expect(ui.staff).toHaveCount(0);
      }
      await capture(page, info, 'healthy-' + result, facts);
    });
  }
}

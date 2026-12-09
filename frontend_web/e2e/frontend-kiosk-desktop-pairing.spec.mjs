import { expect, test } from '@playwright/test';
import { standaloneKioskUrl } from './support/kioskEntry.mjs';

const pharmacy = 'Banksia Commons Community Pharmacy';
const rejectedCode = '{"error":"Invalid or expired pairing code. Please request a new code from the owner\u0027s mobile app."}';
const wrongTerminalCode = '{"error":"This code was authorized for a different terminal type. Request a new code for this terminal."}';
const unknownError = 'Synthetic terminal connection error: fixture internal I/O path';
const name = 'Dispensary counter';

async function mount(page, baseURL, { compact }) {
  await page.setViewportSize(compact ? { width: 320, height: 860 } : { width: 1280, height: 900 });
  await page.clock.setFixedTime(new Date('2026-12-06T02:00:00Z'));
  const pageErrors = [], unexpectedRequests = [];
  const { origin, href } = standaloneKioskUrl(baseURL);
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.origin === origin && method === 'GET' && !url.pathname.startsWith('/api/')) return route.continue();
    unexpectedRequests.push({ origin: url.origin, method, path: url.pathname });
    return route.abort();
  });
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.addInitScript(({ pharmacy, compact }) => {
    if (compact) {
      const style = document.createElement('style');
      style.textContent = 'html { font-size: 125%; }';
      document.addEventListener('DOMContentLoaded', () => document.head.append(style), { once: true });
    }
    window.calls = [];
    window.pairingAttempts = [];
    window.terminalPaired = false;
    const status = () => ({
      public_signing_key: 'synthetic-signing-key', paired: window.terminalPaired,
      installation_id: window.terminalPaired ? 'synthetic-installation' : null,
      pharmacy_id: window.terminalPaired ? 101 : null,
      pharmacy_name: window.terminalPaired ? pharmacy : null,
      pharmacy_timezone: window.terminalPaired ? 'Australia/Brisbane' : null,
    });
    window.__TAURI_INTERNALS__ = { invoke: async (cmd, args) => {
      window.calls.push(cmd);
      if (cmd === 'kiosk_status') return status();
      if (cmd === 'pair_device') {
        return new Promise((resolve, reject) => {
          window.pairingAttempts.push({
            args,
            reject,
            connect: () => { window.terminalPaired = true; resolve(status()); },
          });
        });
      }
      if (cmd === 'fetch_online_qr' && window.terminalPaired) {
        return { qr_token: 'synthetic-staff-qr', expires_at: new Date(Date.now() + 45000).toISOString(),
          refresh_interval_seconds: 45, pharmacy_id: 101, pharmacy_name: pharmacy };
      }
      throw new Error('Unexpected fixture command: ' + cmd);
    } };
  }, { pharmacy, compact });
  await page.goto(href);
  await expect(page.getByText('Set up your pharmacy terminal', { exact: true })).toBeVisible();
  return { pageErrors, unexpectedRequests };
}

const pairingCode = page => page.getByRole('textbox', { name: 'Pairing code', exact: true });
const submit = page => page.getByRole('button', { name: 'Connect terminal', exact: true });
const terminalName = page => page.getByRole('textbox', { name: 'Terminal name', exact: true });
const count = page => page.evaluate(() => window.pairingAttempts.length);
const rejected = (page, index, error) => page.evaluate(({ index, error }) => window.pairingAttempts[index].reject(error), { index, error });

async function fill(page, code) {
  await pairingCode(page).fill(code);
  await terminalName(page).fill(name);
  await page.getByLabel('Dashboard PIN', { exact: true }).fill('901234');
  await page.getByLabel('Confirm PIN', { exact: true }).fill('901233');
  await expect(page.getByText('PINs do not match')).toBeVisible();
  await expect(submit(page)).toBeDisabled();
  expect(await count(page)).toBe(0);
  await page.getByLabel('Confirm PIN', { exact: true }).fill('901234');
}

async function check(page, info, label, audit, captureRegion) {
  const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(horizontalOverflow).toBeLessThanOrEqual(0);
  if (audit && process.env.CT_KIOSK_AXE_JS) {
    if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
    const results = await page.evaluate(async () => (await window.axe.run({
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })));
    await info.attach(label + '-axe', { body: JSON.stringify(results), contentType: 'application/json' });
    expect(results).toEqual([]);
  }
  if (!process.env.CT_DESKTOP_PAIR_CAPTURE) return;
  await page.evaluate(() => document.fonts.ready);
  await (captureRegion || page).screenshot({ path: info.outputPath(label + '.png'), animations: 'disabled' });
}

async function assertQuiet(page, facts) {
  expect(facts.pageErrors).toEqual([]);
  expect(facts.unexpectedRequests).toEqual([]);
  expect(await page.evaluate(() => window.calls.every(command =>
    ['kiosk_status', 'pair_device', 'fetch_online_qr'].includes(command)))).toBe(true);
}

for (const compact of [true, false]) {
  const device = compact ? '320px / 125% text' : '1280px desktop';

  test(`healthy desktop setup stays ready without pairing at ${device}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, { compact });
    await expect(pairingCode(page)).toBeEditable();
    await expect(page.locator('svg title').filter({ hasText: 'Open terminal linking' })).toHaveCount(1);
    await expect(submit(page)).toBeDisabled();
    expect(await count(page)).toBe(0);
    await check(page, info, 'healthy', process.env.CT_PAIR_BASELINE !== '1');
    await assertQuiet(page, facts);
  });

  test(`desktop setup can recover a rejected pairing code and open the confirmed terminal at ${device}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, { compact });
    await fill(page, '123456');
    await page.getByLabel('Confirm PIN', { exact: true }).press('Enter');
    await expect.poll(() => count(page)).toBe(1);
    await expect(page.getByRole('button', { name: 'Connecting…' })).toBeDisabled();
    await expect(page.getByText('Terminal connected')).toHaveCount(0);
    await page.locator('form').evaluate(form => form.requestSubmit());
    expect(await count(page)).toBe(1);

    await rejected(page, 0, compact ? rejectedCode : wrongTerminalCode);
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('That pairing code can’t be used');
    await expect(alert).not.toContainText('{"error"');
    await expect(alert).toBeFocused();
    await expect(pairingCode(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(submit(page)).toBeDisabled();
    await page.locator('form').evaluate(form => form.requestSubmit());
    expect(await count(page)).toBe(1);
    await expect(terminalName(page)).toHaveValue(name);
    await expect(page.getByLabel('Confirm PIN', { exact: true })).toHaveValue('901234');
    await check(page, info, 'expired-code', true, alert);

    const showQr = alert.getByRole('button', { name: 'Show setup QR code' });
    await showQr.focus();
    await page.keyboard.press('Enter');
    const qrHeading = page.getByRole('heading', { name: /Scan with the owner's phone/ });
    await expect(qrHeading).toBeFocused();
    await expect(qrHeading).toBeInViewport();
    await expect(page.locator('svg').filter({ has: page.locator('title', { hasText: 'Open terminal linking' }) })).toBeInViewport({ ratio: 0.9 });
    await check(page, info, 'qr-recovery', false);
    expect(await count(page)).toBe(1);
    await pairingCode(page).fill('654321');
    await expect(alert).toHaveCount(0);
    await expect(pairingCode(page)).toHaveAttribute('aria-invalid', 'false');
    await submit(page).click();
    await expect.poll(() => count(page)).toBe(2);
    expect(await page.evaluate(() => {
      const [first, second] = window.pairingAttempts.map(({ args }) => args);
      return first.pairingCode === '123456' && second.pairingCode === '654321'
        && first.deviceName === second.deviceName && first.dashboardPin === second.dashboardPin
        && first.apiBaseUrl === second.apiBaseUrl && first.appVersion === second.appVersion;
    })).toBe(true);
    await page.evaluate(() => window.pairingAttempts[1].connect());
    const open = page.getByRole('button', { name: 'Open attendance terminal' });
    await expect(page.getByRole('heading', { name: 'Terminal connected' })).toBeVisible();
    await expect(page.getByText(pharmacy, { exact: true })).toBeVisible();
    await expect(open).toBeFocused();
    await expect(page.getByRole('textbox', { name: 'Staff email or ID' })).toHaveCount(0);
    await check(page, info, 'confirmed', true);

    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: pharmacy, level: 1 })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Staff email or ID' })).toBeVisible();
    await expect(page.locator('svg title').filter({ hasText: 'Attendance QR code' })).toHaveCount(1);
    await check(page, info, 'staff-arrival', true);
    await assertQuiet(page, facts);
  });

  test(`unconfirmed desktop connection retries the same input without raw bridge text at ${device}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, { compact });
    await fill(page, '123456');
    await submit(page).click();
    await expect.poll(() => count(page)).toBe(1);
    await rejected(page, 0, unknownError);
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Connection not confirmed');
    await expect(alert).not.toContainText(unknownError);
    await expect(pairingCode(page)).toHaveValue('123456');
    await expect(pairingCode(page)).toHaveAttribute('aria-invalid', 'false');
    await expect(page.getByText('Terminal connected')).toHaveCount(0);
    await check(page, info, 'not-confirmed', true, alert);

    await page.getByRole('button', { name: 'Try connecting again' }).click();
    await expect.poll(() => count(page)).toBe(2);
    expect(await page.evaluate(() => JSON.stringify(window.pairingAttempts[0].args) === JSON.stringify(window.pairingAttempts[1].args))).toBe(true);
    await page.evaluate(() => window.pairingAttempts[1].connect());
    await expect(page.getByRole('button', { name: 'Open attendance terminal' })).toBeFocused();
    await assertQuiet(page, facts);
  });
}

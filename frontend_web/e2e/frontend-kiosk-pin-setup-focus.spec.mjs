import { test, expect } from '@playwright/test';

const entry = process.env.PLAYWRIGHT_KIOSK_ENTRY || '/kiosk';
const isBaseline = process.env.CT_KIOSK_PIN_FOCUS_BASELINE === '1';
const capture = process.env.CT_KIOSK_PIN_FOCUS_CAPTURE === '1';
const axePath = process.env.CT_KIOSK_AXE_JS;
const pharmacy = 'Synthetic Counter Pharmacy';
const pinStatus = '/api/v1/attendance/kiosk/worker-pin/status/';
const qrPath = '/api/v1/attendance/kiosk/qr/';
const csrfPath = '/api/v1/users/csrf/';
// The hermetic Vite runner serves the API same-origin (/api/v1); this loopback
// origin is still accepted for external builds that set VITE_API_URL to it. It is
// never fetched: exact fixture requests are fulfilled here and all others blocked.
const viteFixtureApi = 'http://127.0.0.1:8000';

for (const width of [320, 1280]) {
  test(`browser kiosk PIN setup advances real keyboard focus at ${width}px`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 960 });
    await page.clock.setFixedTime('2026-12-04T06:00:00Z');
    await page.addInitScript(name => {
      localStorage.setItem('ct:signed-out', '1');
      localStorage.setItem('ctk_kiosk_device_token', 'fixture-terminal');
      localStorage.setItem('ctk_kiosk_pharmacy_id', '101');
      localStorage.setItem('ctk_kiosk_pharmacy_name', name);
    }, pharmacy);
    const calls = [], blocked = [];
    const kioskOrigin = new URL(baseURL).origin;
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', async route => {
      const request = route.request();
      const { origin, pathname } = new URL(request.url());
      if (origin === kioskOrigin && !pathname.startsWith('/api/v1/') && request.method() === 'GET') {
        return route.continue();
      }
      if ((origin !== kioskOrigin && origin !== viteFixtureApi) || ![qrPath, csrfPath, pinStatus].includes(pathname)) {
        blocked.push({ origin, pathname, method: request.method() });
        return route.abort();
      }
      const cors = {
        'Access-Control-Allow-Origin': kioskOrigin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'content-type, x-client-platform, x-csrftoken, x-device-token',
      };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const reply = body => route.fulfill({ status: 200, json: body, headers: cors });
      if (pathname === qrPath && request.method() === 'POST') {
        return reply({
          qr_token: 'synthetic-counter-qr', refresh_interval_seconds: 45,
          expires_at: '2026-12-04T06:00:45Z', pharmacy_id: 101,
          pharmacy_name: pharmacy, pharmacy_timezone: 'Australia/Brisbane',
        });
      }
      if (pathname === csrfPath && request.method() === 'GET') {
        return reply({ csrfToken: 'synthetic-request-token' });
      }
      if (pathname === pinStatus && request.method() === 'POST') {
        calls.push([request.method(), pathname, request.postDataJSON()]);
        return reply({
          status: 'NEEDS_SETUP', worker_name: 'Example Staff',
          masked_email: 's***@example.test', code_already_sent: true,
        });
      }
      blocked.push({ pathname, method: request.method() });
      return route.abort();
    });

    await page.goto(entry);
    await expect(page.getByRole('heading', { level: 1, name: pharmacy })).toBeVisible();
    await expect(page.locator('svg title', { hasText: 'Attendance QR code' })).toHaveCount(1);
    if (width === 320) await page.addStyleTag({ content: 'html {font-size: 150% !important}' });
    await page.evaluate(() => document.fonts.ready);

    const staffPin = page.getByRole('region', { name: 'Staff PIN' });
    if (capture) await staffPin.screenshot({ path: info.outputPath('staff-ready.png'), animations: 'disabled' });
    await staffPin.getByRole('textbox', { name: 'Staff email or ID' }).fill('151');
    await staffPin.getByRole('button', { name: 'Set up PIN' }).press('Enter');

    const otp = staffPin.getByLabel('6-Digit Verification Code', { exact: true });
    const newPin = staffPin.getByLabel('New PIN (4-6 digits)', { exact: true });
    const confirm = staffPin.getByLabel('Confirm PIN', { exact: true });
    await expect(otp).toBeVisible();
    if (isBaseline) {
      await expect(otp).not.toBeFocused();
      await otp.focus();
      await page.keyboard.press('Tab');
      // The old UI claims “New PIN” is active even though typing still goes into the code.
      await expect(otp).toBeFocused();
      await expect(staffPin.getByText('New PIN', { exact: true })).toBeVisible();
      if (capture) await staffPin.screenshot({ path: info.outputPath('setup-after-keyboard-tab.png'), animations: 'disabled' });
    } else {
      await expect(otp).toBeFocused();
      await page.keyboard.type('123456');
      await expect(otp).toHaveValue('123456');
      await expect(otp).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(newPin).toBeFocused();
      await expect(newPin).toBeInViewport({ ratio: 1 });
      for (const field of [otp, newPin, confirm]) {
        const geometry = await field.evaluate(input => {
          const fieldStyle = getComputedStyle(input);
          const placeholderStyle = getComputedStyle(input, '::placeholder');
          const canvas = document.createElement('canvas').getContext('2d');
          canvas.font = `${placeholderStyle.fontWeight} ${placeholderStyle.fontSize} ${placeholderStyle.fontFamily}`;
          canvas.letterSpacing = placeholderStyle.letterSpacing === 'normal' ? '0px' : placeholderStyle.letterSpacing;
          return { text: canvas.measureText(input.placeholder).width,
            space: input.clientWidth - parseFloat(fieldStyle.paddingLeft) - parseFloat(fieldStyle.paddingRight) };
        });
        expect(geometry.text).toBeLessThanOrEqual(geometry.space);
      }
      if (capture) {
        // Match empty controls across before/after; no secrets or real staff data in captures.
        await otp.fill('');
        await newPin.focus();
        await staffPin.screenshot({ path: info.outputPath('setup-after-keyboard-tab.png'), animations: 'disabled' });
        await newPin.focus();
      }
      await page.keyboard.type('2468');
      await expect(newPin).toHaveValue('2468');
      await page.keyboard.press('Enter');
      await expect(confirm).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(newPin).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(otp).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(newPin).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(confirm).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(staffPin.getByRole('button', { name: '1', exact: true })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(confirm).toHaveValue('1');
      await staffPin.getByRole('button', { name: '2', exact: true }).click();
      await expect(confirm).toHaveValue('12');
      await expect(newPin).toHaveValue('2468');
      await expect(staffPin.getByRole('button', { name: 'Save PIN & Clock In' })).toBeDisabled();

      if (axePath) {
        await page.addScriptTag({ path: axePath });
        const report = await staffPin.evaluate(node => window.axe.run(node, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        }).then(({ violations }) => violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) }))));
        await info.attach('scoped-pin-setup-axe', { body: JSON.stringify(report), contentType: 'application/json' });
        expect(report).toEqual([]);
      }
      await staffPin.getByRole('button', { name: 'Back', exact: true }).press('Enter');
      await expect(staffPin.getByRole('heading', { name: 'Use your staff PIN' })).toBeVisible();
      await expect(staffPin.getByRole('textbox', { name: 'Staff email or ID' })).toBeFocused();
      await expect(confirm).toHaveCount(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(calls).toEqual([['POST', pinStatus, { identifier: '151', reset: false, resend: false }]]);
    expect(blocked).toEqual([]);
  });
}

import { test, expect } from '@playwright/test';
import { json } from './support/apiFixture.mjs';
import { standaloneKioskUrl } from './support/kioskEntry.mjs';

const captures = process.env.CT_KIOSK_BREAK_CAPTURE === '1';
const baseline = process.env.CT_KIOSK_BREAK_BASELINE === '1';
const axePath = process.env.CT_KIOSK_AXE_JS;
const qr = {
  qr_token: 'synthetic-counter-qr', refresh_interval_seconds: 45, pharmacy_id: 101,
  pharmacy_name: 'Synthetic Counter Pharmacy', pharmacy_timezone: 'Australia/Brisbane',
};
const staff = {
  worker_id: 151, worker_name: 'Alex Example', email: '', role: 'Pharmacist',
  started_at: '2026-12-04T05:00:00Z', session_id: 711, is_on_break: false,
  break_started_at: null, break_elapsed_seconds: 0, has_pin: true,
};

async function browserCounter(page, baseURL, width, firstLookup = async route => json(route, { staff: [staff] })) {
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime('2026-12-04T06:00:00Z');
  await page.addInitScript(() => {
    localStorage.setItem('ctk_kiosk_device_token', 'synthetic-terminal');
    localStorage.setItem('ctk_kiosk_pharmacy_id', '101');
    localStorage.setItem('ctk_kiosk_pharmacy_name', 'Synthetic Counter Pharmacy');
  });
  const calls = [];
  let response = firstLookup;
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname.endsWith('/attendance/kiosk/qr/')) {
      return json(route, { ...qr, expires_at: new Date(Date.now() + 45000).toISOString() });
    }
    if (pathname.endsWith('/attendance/kiosk/active-staff/')) {
      calls.push([request.method(), request.headers()['x-device-token']]);
      return response(route);
    }
    if (pathname.endsWith('/users/csrf/')) return json(route, { csrfToken: 'synthetic-request-token' });
    throw Error(`Unexpected API path: ${pathname}`);
  });
  await page.goto(standaloneKioskUrl(baseURL).href);
  await expect(page.getByRole('heading', { name: qr.pharmacy_name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Scan in the ChemistTasker app' })).toBeVisible();
  if (width === 320) await page.addStyleTag({ content: 'html {font-size: 150% !important}' });
  return { calls, next: fn => { response = fn; } };
}

async function capture(page, info, name) {
  if (!captures) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(`${name}.png`), animations: 'disabled' });
}

for (const width of [320, 1280]) {
  test(`kiosk browser staff-list failure is not an empty pharmacy at ${width}px`, async ({ page, baseURL }, info) => {
    const fx = await browserCounter(page, baseURL, width, async route => json(route, { error: 'PRIVATE_COUNTER_DIAGNOSTIC' }, 503));
    const lunch = page.getByRole('button', { name: 'Lunch (30 min)', exact: true });
    await lunch.press('Enter');
    const dialog = page.getByRole('dialog');
    if (baseline) {
      await expect(dialog.getByText('PRIVATE_COUNTER_DIAGNOSTIC')).toBeVisible();
      await expect(dialog.getByText('No staff members are currently clocked in at this pharmacy.')).toBeVisible();
      await capture(page, info, 'counter-unavailable');
      return;
    }
    const alert = dialog.getByRole('alert');
    await expect(alert).toContainText('Couldn’t load clocked-in staff');
    await expect(alert).toContainText('No break was recorded');
    await expect(dialog.getByText('PRIVATE_COUNTER_DIAGNOSTIC')).toHaveCount(0);
    await expect(dialog.getByText('No staff members are currently clocked in at this pharmacy.')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Confirm', exact: false })).toHaveCount(0);
    const reload = dialog.getByRole('button', { name: 'Reload staff list' });
    expect((await reload.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await expect(reload).toBeInViewport({ ratio: 1 });
    await expect(alert).toBeInViewport({ ratio: 1 });
    if (axePath) {
      await page.addScriptTag({ path: axePath });
      const violations = await alert.evaluate(node => window.axe.run(node, {
        runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa'] },
      }).then(result => result.violations.map(v => v.id)));
      expect(violations).toEqual([]);
    }
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await capture(page, info, 'counter-unavailable');

    let release;
    const hold = new Promise(resolve => { release = resolve; });
    fx.next(async route => { await hold; return json(route, { staff: [staff] }); });
    await reload.press('Enter');
    await expect(dialog.getByRole('status')).toContainText('Checking who is clocked in');
    await expect(dialog.getByText(staff.worker_name)).toHaveCount(0);
    release();
    await expect(dialog.getByText(staff.worker_name)).toBeVisible();
    expect(fx.calls).toEqual(Array(2).fill(['POST', 'synthetic-terminal']));
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    await expect(lunch).toBeFocused();

    fx.next(async route => json(route, { error: 'PRIVATE_DENIAL' }, 401));
    await lunch.press('Enter');
    await expect(dialog.getByRole('alert')).toContainText('Breaks aren’t available here');
    await expect(dialog.getByText(staff.worker_name)).toHaveCount(0);
    await expect(dialog.getByText('PRIVATE_DENIAL')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Reload staff list' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Back to kiosk' })).toBeInViewport({ ratio: 1 });
    await capture(page, info, 'counter-denied');
    await dialog.getByRole('button', { name: 'Back to kiosk' }).press('Enter');
    await expect(lunch).toBeFocused();

    fx.next(async route => json(route, { staff: [] }));
    await lunch.press('Enter');
    await expect(dialog.getByRole('status')).toContainText('No staff members are currently clocked in');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Back to kiosk' }).press('Enter');
    await expect(lunch).toBeFocused();
    expect(fx.calls).toEqual(Array(4).fill(['POST', 'synthetic-terminal']));
  });

  test(`kiosk browser healthy break chooser control at ${width}px`, async ({ page, baseURL }, info) => {
    const fx = await browserCounter(page, baseURL, width);
    await page.getByRole('button', { name: 'Lunch (30 min)', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(staff.worker_name)).toBeVisible();
    await capture(page, info, 'counter-healthy');
    const start = dialog.getByRole('button', { name: 'Start Unpaid Lunch', exact: true });
    await start.press('Enter');
    await expect(dialog.getByText(/Enter your 4–6 digit PIN/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Confirm', exact: false })).toBeDisabled();
    expect(fx.calls).toEqual([['POST', 'synthetic-terminal']]);
  });
}

test('kiosk discards an earlier lookup that finishes after the break dialog is reopened', async ({ page, baseURL }) => {
  test.skip(baseline, 'the preceding baseline capture documents the two visual states');
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const fx = await browserCounter(page, baseURL, 320, async route => {
    await hold;
    return json(route, { staff: [{ ...staff, worker_name: 'Earlier Example' }] });
  });
  const lunch = page.getByRole('button', { name: 'Lunch (30 min)', exact: true });
  const dialog = page.getByRole('dialog');
  try {
    await lunch.press('Enter');
    await expect(dialog.getByRole('status')).toContainText('Checking who is clocked in');
    await expect.poll(() => fx.calls.length).toBe(1);
    await page.keyboard.press('Escape');
    await expect(lunch).toBeFocused();
    fx.next(async route => json(route, { staff: [staff] }));
    await lunch.press('Enter');
    await expect(dialog.getByText(staff.worker_name)).toBeVisible();
    const oldResponse = page.waitForResponse(response =>
      response.url().endsWith('/attendance/kiosk/active-staff/'));
    release();
    await oldResponse;
    await expect(dialog.getByText('Earlier Example')).toHaveCount(0);
    await expect(dialog.getByText(staff.worker_name)).toBeVisible();
    expect(fx.calls).toEqual(Array(2).fill(['POST', 'synthetic-terminal']));
  } finally {
    release();
  }
});

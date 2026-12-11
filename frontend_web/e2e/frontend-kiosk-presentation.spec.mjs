import { test, expect } from '@playwright/test';
import { json } from './support/apiFixture.mjs';
import { standaloneKioskUrl } from './support/kioskEntry.mjs';

const pharmacy = 'Burleigh Waters Community Pharmacy and Wellness Centre';
const qrCode = {
  qr_token: 'synthetic-attendance-qr',
  refresh_interval_seconds: 45,
  pharmacy_id: 101,
  pharmacy_name: pharmacy,
  pharmacy_timezone: 'Australia/Brisbane',
};

async function scanToPin(page, identifier) {
  const goToPin = page.getByRole('button', { name: 'Go to staff PIN', exact: true });
  await goToPin.press('Enter');
  await expect(identifier).toBeFocused();
  await expect(identifier).toBeInViewport({ ratio: 1 });
}

test('kiosk browser QR failure offers retry and an offline kiosk hides its previous code', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 960 });
  await page.addInitScript((name) => {
    localStorage.setItem('ctk_kiosk_device_token', 'synthetic-browser-terminal');
    localStorage.setItem('ctk_kiosk_pharmacy_id', '101');
    localStorage.setItem('ctk_kiosk_pharmacy_name', name);
  }, pharmacy);
  let serveQr = false;
  await page.route('**/api/v1/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith('/attendance/kiosk/qr/')) {
      return serveQr
        ? json(route, { ...qrCode, expires_at: new Date(Date.now() + 45000).toISOString() })
        : json(route, { error: 'Temporary QR service interruption' }, 503);
    }
    if (pathname.endsWith('/attendance/kiosk/active-staff/')) return json(route, { staff: [] });
    return json(route, { csrfToken: 'synthetic-request-token' });
  });

  // Preserve the dashboard browser-route check even when desktop tests use the standalone build.
  await page.goto(process.env.PLAYWRIGHT_KIOSK_ENTRY || '/kiosk');
  await expect(page.getByRole('heading', { level: 1, name: pharmacy })).toBeVisible();
  const settings = page.getByRole('button', { name: 'Kiosk settings' });
  await expect(settings).toBeVisible();
  const box = await settings.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  const retry = page.getByRole('button', { name: 'Retry QR code' });
  await expect(page.getByRole('heading', { name: 'Code unavailable' })).toBeVisible();
  await expect(retry).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Use your staff PIN below, or try a new code.');
  await expect(page.getByRole('status')).not.toContainText('Tell your manager');
  const code = page.locator('svg').filter({ has: page.locator('title', { hasText: 'Attendance QR code' }) });
  await expect(code).toHaveCount(0);
  await expect(page.getByText('Code refreshes in')).toHaveCount(0);
  const identifier = page.getByRole('textbox', { name: 'Staff email or ID' });
  await scanToPin(page, identifier);
  const help = page.locator('summary', { hasText: 'Help for locums and new staff' });
  await expect(help).toBeVisible();
  await expect(page.getByText('A booking alone gives no kiosk PIN.', { exact: false })).not.toBeVisible();
  await retry.focus();
  await page.keyboard.press('Tab');
  await expect(help).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('A booking alone gives no kiosk PIN.', { exact: false })).toBeVisible();
  await expect(page.getByText('Accept your staff invitation in the app', { exact: false })).toBeVisible();
  await expect(page.getByText('Your manager must approve your work before you’re paid.', { exact: false })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('A booking alone gives no kiosk PIN.', { exact: false })).not.toBeVisible();
  await page.keyboard.press('Tab');
  await expect(identifier).toBeFocused();
  await identifier.fill('alex.morgan@example.test');
  await expect(identifier).toBeVisible();
  await expect(page.locator('label', { hasText: 'Staff email or ID' })).toBeVisible();
  await retry.focus();
  await retry.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('kiosk-qr-unavailable-phone.png'), fullPage: true });

  serveQr = true;
  await retry.press('Enter');
  await expect(code).toBeVisible();
  await expect(page.getByText('Code refreshes in')).toHaveCount(0);
  const headingBox = await page.getByRole('heading', { level: 1, name: pharmacy }).boundingBox();
  expect(headingBox.width).toBeGreaterThanOrEqual(120);
  await page.screenshot({ path: testInfo.outputPath('kiosk-qr-ready-phone.png'), fullPage: true });
  await expect(page.getByRole('heading', { name: 'Scan in the ChemistTasker app' })).toBeVisible();
  await expect(identifier).toHaveValue('alex.morgan@example.test');
  await expect(identifier).toBeInViewport({ ratio: 1 });
  const confirmPin = page.getByRole('button', { name: 'Confirm clock in / out' });
  const lunchBreak = page.getByRole('button', { name: 'Lunch (30 min)' });
  expect((await confirmPin.boundingBox()).y).toBeLessThan((await lunchBreak.boundingBox()).y);
  await lunchBreak.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Start Unpaid Lunch Break (30 Mins)');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.context().setOffline(true);
  await expect(page.getByRole('heading', { name: 'This kiosk is offline' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('You can’t clock in or out until this kiosk reconnects. Tell your manager.');
  await expect(identifier).toHaveCount(0);
  await expect(confirmPin).toHaveCount(0);
  await expect(code).toHaveCount(0);
  await expect(page.getByText('Code refreshes in')).toHaveCount(0);
  await expect(retry).toHaveCount(0);
});

test('kiosk desktop frontend distinguishes a revoked terminal and opens manager settings', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(({ pharmacy_id, pharmacy_name, pharmacy_timezone }) => {
    window.__TAURI_INTERNALS__ = {
      invoke: async (command) => {
        if (command === 'kiosk_status') return { paired: true, installation_id: 'synthetic-desktop-terminal', pharmacy_id, pharmacy_name, pharmacy_timezone };
        if (command === 'fetch_online_qr') throw 'KIOSK_REVOKED: This terminal was disconnected.';
        if (command === 'pending_count') return 0;
        throw new Error(`Unexpected synthetic bridge command: ${command}`);
      },
    };
  }, qrCode);
  await page.goto(standaloneKioskUrl(baseURL).href);
  await expect(page.getByRole('heading', { level: 1, name: pharmacy })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Kiosk needs a manager' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('You can’t clock in or out here. Tell your manager.');
  await expect(page.getByText('Code refreshes in')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry QR code' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('kiosk-revoked-desktop.png') });
  await expect(page.getByRole('textbox', { name: 'Staff email or ID' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open manager settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Manager access' })).toBeVisible();
});

test('kiosk desktop ready shows the full PIN keypad and keeps every break action selectable', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.setFixedTime('2026-12-04T06:00:00Z');
  await page.addInitScript((qr) => {
    window.__TAURI_INTERNALS__ = {
      invoke: async (command) => {
        if (command === 'kiosk_status') return { ...qr, paired: true, installation_id: 'synthetic-desktop-terminal' };
        if (command === 'fetch_online_qr') return { ...qr, expires_at: new Date(Date.now() + 45000).toISOString() };
        if (command === 'pending_count') return 0;
        throw new Error(`Unexpected synthetic bridge command: ${command}`);
      },
    };
  }, qrCode);
  await page.goto(standaloneKioskUrl(baseURL).href);
  await expect(page.locator('svg').filter({ has: page.locator('title', { hasText: 'Attendance QR code' }) })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Use your staff PIN' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Staff email or ID' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Confirm clock in', exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Delete last digit' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath('kiosk-staff-ready-1280.png'), animations: 'disabled' });
  const breaks = page.getByRole('group', { name: 'Staff breaks' });
  for (const name of ['Paid break (10 min)', 'Unpaid break (30 min)', 'End break']) {
    const action = breaks.getByRole('button', { name, exact: true });
    await expect(action).toBeInViewport({ ratio: 1 });
    await action.click();
    await expect(action).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: name === 'End break' ? 'Confirm end break' : 'Confirm start break' })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Clock Out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm clock out' })).toBeVisible();
});

test('kiosk hides an expired QR while a replacement is pending and does not imply a staff PIN is guaranteed', async ({ page, baseURL }) => {
  const issuedAt = new Date('2030-01-02T00:00:00.000Z');
  await page.setViewportSize({ width: 390, height: 960 });
  await page.clock.install({ time: issuedAt });
  await page.addInitScript((qr) => {
    window.__TAURI_INTERNALS__ = {
      invoke: async (command) => {
        if (command === 'kiosk_status') return { ...qr, paired: true, installation_id: 'synthetic-desktop-terminal' };
        if (command === 'pending_count') return 0;
        if (command === 'fetch_online_qr') {
          if (!window.syntheticQrIssued) {
            window.syntheticQrIssued = true;
            return { ...qr, expires_at: new Date(Date.now() + 3000).toISOString() };
          }
          return new Promise(() => { /* leave the replacement request pending */ });
        }
        throw new Error(`Unexpected synthetic bridge command: ${command}`);
      },
    };
  }, qrCode);
  await page.goto(standaloneKioskUrl(baseURL).href);

  const code = page.locator('svg').filter({ has: page.locator('title', { hasText: 'Attendance QR code' }) });
  await expect(code).toBeVisible();
  await page.clock.fastForward(4000);
  await expect(code).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Preparing your code' })).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.getByRole('heading', { name: 'This kiosk is offline' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('If you have a staff PIN for this kiosk, use it here.');
  await expect(page.getByRole('textbox', { name: 'Staff email or ID' })).toBeVisible();
});

test('kiosk staff receipt claims a new entry is waiting only when the saved receipt is queued', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((qr) => {
    let captures = 0;
    window.__TAURI_INTERNALS__ = {
      invoke: async (command) => {
        if (command === 'kiosk_status') return { ...qr, paired: true, installation_id: 'synthetic-desktop-terminal' };
        if (command === 'fetch_online_qr') return { ...qr, expires_at: new Date(Date.now() + 45000).toISOString() };
        if (command === 'pending_count') return 0;
        if (command === 'prepare_capture_request') return 'synthetic-capture-request';
        if (command === 'confirm_capture_receipt') return undefined;
        if (command === 'capture_pin_attendance') {
          captures++;
          return {
            action: 'CLOCKED_IN', worker_name: 'Alex Morgan', worker_id: 101, recovered: false,
            event: { event_id: `synthetic-event-${captures}`, queued: captures === 1, captured_at: new Date().toISOString() },
          };
        }
        throw new Error(`Unexpected synthetic bridge command: ${command}`);
      },
    };
  }, qrCode);
  await page.goto(standaloneKioskUrl(baseURL).href);
  const id = page.getByRole('textbox', { name: 'Staff email or ID' });
  const confirm = page.getByRole('button', { name: 'Confirm clock in', exact: true });
  const receipt = page.getByRole('status').filter({ hasText: 'Clock-in saved on this kiosk' });
  for (const queued of [true, false]) {
    await id.fill('alex.morgan@example.test');
    for (const digit of '1234') await page.getByRole('button', { name: digit, exact: true }).click();
    await confirm.click();
    await expect(receipt).toContainText(queued ? 'Waiting to send to ChemistTasker.' : 'Staff: Alex Morgan');
    if (!queued) {
      await expect(receipt).not.toContainText('Waiting to send to ChemistTasker');
      await expect(receipt).toContainText('This confirms the kiosk’s copy only.');
    }
  }
});

for (const [width, height] of [[1280, 800], [390, 960], [320, 850]]) {
  test(`manager can safely retry an unconfirmed kiosk upload at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime('2026-12-04T06:00:00Z');
    const { origin, href } = standaloneKioskUrl(baseURL);
    const blocked = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
      blocked.push(url.pathname);
      return route.abort();
    });
    await page.addInitScript((qr) => {
      let queued = 2;
      const calls = [];
      window.kioskSyncAudit = calls;
      window.__TAURI_INTERNALS__ = {
        invoke: async (command, args) => {
          calls.push(command);
          if (command === 'kiosk_status') return {
            paired: true, installation_id: 'synthetic-desktop-terminal',
            pharmacy_id: qr.pharmacy_id, pharmacy_name: qr.pharmacy_name, pharmacy_timezone: qr.pharmacy_timezone,
          };
          if (command === 'fetch_online_qr') throw 'KIOSK_REVOKED: This synthetic terminal was disconnected.';
          if (command === 'verify_dashboard_pin') return args.pin === '123456';
          if (command === 'pending_count') return queued;
          if (command === 'sync_now') {
            if (calls.filter((call) => call === 'sync_now').length === 1) {
              throw 'error sending request for url (http://127.0.0.1:8000/api/v1/attendance/kiosk/sync/batch/)';
            }
            return new Promise((resolve) => {
              window.confirmSyntheticKioskUpload = () => {
                queued = 0;
                resolve({ results: [{ result: 'accepted' }, { result: 'accepted' }] });
              };
            });
          }
          throw new Error(`Unexpected synthetic bridge command: ${command}`);
        },
      };
    }, qrCode);

    await page.goto(href);
    const trigger = page.getByRole('button', { name: 'Open manager settings' });
    await trigger.press('Enter');
    const gate = page.getByRole('dialog', { name: 'Manager access' });
    const pin = gate.getByLabel('Dashboard PIN', { exact: true });
    await pin.fill('111111');
    await gate.getByRole('button', { name: 'Unlock settings' }).click();
    await expect(gate.getByText('Dashboard PIN is incorrect.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sync Now' })).toHaveCount(0);
    await pin.fill('123456');
    await pin.press('Enter');
    const manager = page.getByRole('dialog').filter({ hasText: 'Kiosk Terminal Settings' });
    const sync = manager.getByRole('button', { name: 'Sync Now' });
    const disconnect = manager.getByRole('button', { name: 'Disconnect Device' });
    const queue = manager.getByText('2 attendance events waiting to sync.', { exact: false });
    const uncertain = manager.getByRole('alert').filter({ hasText: 'Attendance upload couldn’t be confirmed.' });

    await expect(queue).toBeVisible();
    await expect(disconnect).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath(`manager-sync-queued-${width}.png`), animations: 'disabled' });
    await sync.press('Enter');
    await expect(sync).toBeEnabled();
    await expect(disconnect).toBeDisabled();
    await expect(queue).toBeVisible();
    await expect(manager.getByRole('alert').first()).toContainText(/attendance upload couldn’t be confirmed|error sending request for url/i);
    await page.screenshot({ path: testInfo.outputPath(`manager-sync-unconfirmed-${width}.png`), animations: 'disabled' });
    await expect(uncertain).toContainText('Check the connection, then try Sync Now again.');
    await expect(manager).not.toContainText(/error sending request|\/api\/v1\/|accepted by ChemistTasker|no attendance events waiting/i);
    expect(await manager.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
    expect(await page.evaluate(() => window.kioskSyncAudit.filter((call) => call === 'sync_now'))).toEqual(['sync_now']);

    await sync.press('Enter');
    await expect(sync).toBeDisabled();
    await expect(queue).toBeVisible();
    await expect(uncertain).toHaveCount(0);
    await page.waitForFunction(() => typeof window.confirmSyntheticKioskUpload === 'function');
    await page.evaluate(() => window.confirmSyntheticKioskUpload());
    await expect(manager.getByText('2 attendance events accepted by ChemistTasker in this sync.')).toBeVisible();
    await expect(manager.getByText('No attendance events waiting to upload.')).toBeVisible();
    await expect(disconnect).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath(`manager-sync-confirmed-${width}.png`), animations: 'disabled' });
    const cancel = manager.getByRole('button', { name: 'Cancel' });
    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      const findings = await manager.evaluate(async (dialog) => (await window.axe.run(dialog, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id));
      expect(findings).toEqual([]);
    }
    await cancel.focus();
    await page.keyboard.press('Tab');
    await expect(sync).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(disconnect).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(sync).toBeFocused();
    for (const action of [cancel, sync, disconnect]) {
      const box = await action.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      await expect(action).toBeInViewport({ ratio: 1 });
    }
    expect(await manager.evaluate((dialog) => {
      const paper = dialog.getBoundingClientRect();
      const content = dialog.querySelector('.MuiDialogContent-root');
      return paper.left >= 0 && paper.right <= innerWidth && paper.top >= 0 && paper.bottom <= innerHeight
        && dialog.scrollWidth <= dialog.clientWidth && content.scrollWidth <= content.clientWidth;
    })).toBe(true);
    await expect(manager).toHaveAccessibleName('Kiosk Terminal Settings');
    await cancel.press('Escape');
    await expect(manager).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => window.kioskSyncAudit.filter((call) => call === 'sync_now' || call === 'disconnect_device')))
      .toEqual(['sync_now', 'sync_now']);
    expect(blocked).toEqual([]);
  });
}

test('browser kiosk settings distinguish local removal without disconnecting', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 850 });
  await page.clock.setFixedTime('2026-12-04T06:00:00Z');
  await page.addInitScript((name) => {
    localStorage.setItem('ctk_kiosk_device_token', 'synthetic-browser-terminal');
    localStorage.setItem('ctk_kiosk_pharmacy_id', '101');
    localStorage.setItem('ctk_kiosk_pharmacy_name', name);
  }, pharmacy);
  const { origin, href } = standaloneKioskUrl(baseURL);
  const blocked = [];
  const requests = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    blocked.push(url.pathname);
    return route.abort();
  });
  await page.route('**/api/v1/**', (route) => {
    const { pathname } = new URL(route.request().url());
    requests.push({ method: route.request().method(), pathname });
    if (pathname.endsWith('/attendance/kiosk/qr/')) return json(route, {
      ...qrCode, expires_at: '2026-12-04T06:00:45Z',
    });
    if (pathname.endsWith('/attendance/kiosk/active-staff/')) return json(route, { staff: [] });
    return json(route, { csrfToken: 'synthetic-request-token' });
  });
  await page.goto(href);
  const trigger = page.getByRole('button', { name: 'Kiosk settings' });
  await trigger.press('Enter');
  const manager = page.getByRole('dialog').filter({ hasText: 'Kiosk Terminal Settings' });
  await expect(manager.getByRole('button', { name: 'Sync Now' })).toHaveCount(0);
  await expect(manager.getByRole('button', { name: 'Disconnect Device' })).toHaveCount(0);
  await expect(manager.getByRole('button', { name: 'Remove Browser Kiosk' })).toBeEnabled();
  await expect(manager).toContainText(/until an authorized manager revokes it in Workforce settings/i);
  await page.screenshot({ path: testInfo.outputPath('browser-kiosk-settings-320.png'), animations: 'disabled' });
  await manager.getByRole('button', { name: 'Cancel' }).press('Escape');
  await expect(manager).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(requests.filter(({ method }) => method !== 'GET' && method !== 'HEAD'))
    .toEqual([{ method: 'POST', pathname: '/api/v1/attendance/kiosk/qr/' }]);
  expect(blocked).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('ctk_kiosk_device_token'))).toBe('synthetic-browser-terminal');
});

for (const [width, height, rootText] of [[1280, 800, '100%'], [320, 520, '175%']]) {
  test(`paired kiosk manager gate has visible large controls and scoped feedback at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setFixedTime('2026-12-04T06:00:00Z');
    const { origin, href } = standaloneKioskUrl(testInfo.project.use.baseURL);
    const blocked = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
      blocked.push(url.pathname);
      return route.abort();
    });
    await page.addInitScript((qr) => {
      window.gateCalls = [];
      window.__TAURI_INTERNALS__ = {
        invoke: async (command, args) => {
          window.gateCalls.push(command);
          if (command === 'kiosk_status') return { ...qr, paired: true, installation_id: 'synthetic-counter' };
          if (command === 'fetch_online_qr') return { ...qr, expires_at: new Date(Date.now() + 45000).toISOString() };
          if (command === 'verify_dashboard_pin') return args.pin === '123456';
          if (command === 'pending_count') return 2;
          throw new Error(`Unexpected synthetic gate command: ${command}`);
        },
      };
    }, qrCode);

    await page.goto(href);
    await page.addStyleTag({ content: `html { font-size: ${rootText} }` });
    await expect(page.getByRole('heading', { name: 'Use your staff PIN' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Staff email or ID' })).toBeVisible();
    const trigger = page.getByRole('button', { name: 'Kiosk settings', exact: true });
    await page.screenshot({ path: testInfo.outputPath(`counter-ready-${width}.png`), animations: 'disabled' });
    await trigger.press('Enter');
    const gate = page.getByRole('dialog', { name: 'Manager access' });
    const pin = gate.getByLabel('Dashboard PIN', { exact: true });
    const cancel = gate.getByRole('button', { name: 'Cancel', exact: true });
    const unlock = gate.getByRole('button', { name: 'Unlock settings', exact: true });
    await expect(pin).toBeFocused();
    await expect(pin).toHaveAttribute('type', 'password');
    await expect(unlock).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sync Now' })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`manager-gate-ready-${width}.png`), animations: 'disabled' });
    await pin.fill('111111');
    await pin.press('Enter');
    const error = gate.getByRole('alert');
    await expect(error).toHaveText('Dashboard PIN is incorrect.');
    await expect(page.getByRole('button', { name: 'Sync Now' })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`manager-gate-denied-${width}.png`), animations: 'disabled' });
    const metrics = { cancel: await cancel.boundingBox(), unlock: await unlock.boundingBox(), input: await pin.boundingBox() };
    console.log(`Manager gate controls at ${width}px:`, JSON.stringify(metrics));
    for (const element of [cancel, unlock]) {
      const box = await element.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      await expect(element).toBeInViewport({ ratio: 1 });
    }
    await expect(error).toBeInViewport({ ratio: 1 });
    await expect(pin).toBeInViewport({ ratio: 1 });
    expect(await gate.evaluate((paper) => {
      const rect = paper.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
        && paper.scrollWidth <= paper.clientWidth;
    })).toBe(true);
    await expect(pin).toHaveAccessibleDescription(/six-digit dashboard PIN.*Dashboard PIN is incorrect/);
    await expect(pin).toHaveAttribute('aria-invalid', 'true');
    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      const findings = await gate.evaluate(async (dialog) => (await window.axe.run(dialog, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id));
      expect(findings).toEqual([]);
    }
    await pin.fill('123456');
    await pin.press('Enter');
    const settings = page.getByRole('dialog', { name: 'Kiosk Terminal Settings' });
    await expect(settings.getByText('2 attendance events waiting to sync.', { exact: false })).toBeVisible();
    await expect(settings.getByRole('button', { name: 'Disconnect Device' })).toBeDisabled();
    await settings.getByRole('button', { name: 'Cancel' }).press('Escape');
    await expect(settings).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => window.gateCalls.filter((call) => ['verify_dashboard_pin', 'sync_now', 'disconnect_device'].includes(call))))
      .toEqual(['verify_dashboard_pin', 'verify_dashboard_pin']);
    expect(blocked).toEqual([]);
  });
}

for (const { width, height, font } of [{ width: 320, height: 740, font: '175%' }, { width: 1280, height: 800, font: '100%' }]) {
  test(`paired kiosk offline guidance leads to the staff PIN at ${width}px without submitting`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime('2026-12-04T06:00:00Z');
    const blocked = [];
    const { origin, href } = standaloneKioskUrl(baseURL);
    await page.routeWebSocket('**/*', ws => ws.close());
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin && route.request().method() === 'GET' && !url.pathname.startsWith('/api/')) return route.continue();
      blocked.push([route.request().method(), url.pathname]);
      return route.abort();
    });
    await page.addInitScript(({ qr, fontSize }) => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = fontSize; });
      window.fixtureOfflineInvokes = [];
      window.__TAURI_INTERNALS__ = {
        invoke: async command => {
          window.fixtureOfflineInvokes.push(command);
          if (command === 'kiosk_status') return { ...qr, paired: true, installation_id: 'synthetic-offline-terminal' };
          if (command === 'fetch_online_qr') return { ...qr, expires_at: new Date(Date.now() + 45000).toISOString() };
          throw new Error(`Unexpected synthetic bridge operation: ${command}`);
        },
      };
    }, { qr: qrCode, fontSize: font });

    const qr = page.locator('svg').filter({ has: page.locator('title', { hasText: 'Attendance QR code' }) });
    const scan = page.getByRole('heading', { name: 'Scan in the ChemistTasker app' });
    const status = page.getByRole('heading', { name: 'This kiosk is offline' });
    const jump = page.getByRole('button', { name: 'Go to staff PIN', exact: true });
    const identifier = page.getByRole('textbox', { name: 'Staff email or ID' });
    await page.goto(href);
    await expect(qr).toBeVisible();
    await expect(scan).toBeVisible();
    await expect(jump).toHaveCount(0);

    const capture = async name => {
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath(name + '.png'), animations: 'disabled' });
    };
    await capture(`counter-ready-${width}`);
    await page.context().setOffline(true);
    await expect(status).toBeVisible();
    await expect(qr).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('If you have a staff PIN for this kiosk');
    await capture(`counter-offline-${width}`);

    await expect(scan).toHaveCount(0);
    await expect(jump).toBeVisible();
    await expect(jump).toBeInViewport();
    expect((await jump.boundingBox()).height).toBeGreaterThanOrEqual(44);
    if (width === 320) {
      expect((await page.getByRole('heading', { level: 1, name: pharmacy }).boundingBox()).width).toBeGreaterThan(200);
    }
    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      const violations = await page.evaluate(async () => (await window.axe.run('section[aria-labelledby="counter-scan-title"]', {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id));
      expect(violations).toEqual([]);
    }
    const reads = await page.evaluate(() => window.fixtureOfflineInvokes.slice());
    await jump.focus();
    await expect(jump).toHaveCSS('outline-width', '2px');
    await page.keyboard.press('Enter');
    await expect(identifier).toBeFocused();
    await expect(identifier).toBeInViewport();
    await expect(identifier).toHaveValue('');
    expect(await page.evaluate(() => window.fixtureOfflineInvokes)).toEqual(reads);
    expect(blocked).toEqual([]);

    const help = page.locator('summary').filter({ hasText: 'Help for locums and new staff' });
    await help.press('Enter');
    await expect(page.getByText('wait until this pharmacy’s QR code returns, or tell your manager.', { exact: false })).toBeVisible();
    await help.press('Enter');

    await identifier.blur();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.context().setOffline(false);
    await expect(scan).toBeVisible();
    await expect(qr).toBeVisible();
    await expect(jump).toHaveCount(0);
    expect(blocked).toEqual([]);
    await capture(`counter-reconnected-${width}`);
  });
}

for (const [width, height, rootFontSize] of [[320, 850, '150%'], [1280, 800, '100%']]) {
  test(`paired kiosk manager can distinguish mixed attendance sync outcomes at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime('2026-12-04T06:00:00Z');
    const { origin, href } = standaloneKioskUrl(testInfo.project.use.baseURL);
    const blocked = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
      blocked.push(url.pathname);
      return route.abort();
    });
    await page.addInitScript((qr) => {
      let queued = 7;
      let attempts = 0;
      const calls = [];
      window.kioskOutcomeCalls = calls;
      window.__TAURI_INTERNALS__ = { invoke: async (command, args) => {
        calls.push(command);
        if (command === 'kiosk_status') return {
          paired: true, installation_id: 'synthetic-mixed-sync-terminal', pharmacy_id: qr.pharmacy_id,
          pharmacy_name: qr.pharmacy_name, pharmacy_timezone: qr.pharmacy_timezone,
        };
        if (command === 'fetch_online_qr') return { ...qr, expires_at: '2026-12-04T06:00:45Z' };
        if (command === 'verify_dashboard_pin') return args.pin === '123456';
        if (command === 'pending_count') return queued;
        if (command === 'sync_now') {
          attempts++;
          if (attempts === 1) {
            queued = 2;
            return { results: [
              { result: 'accepted' }, { result: 'needs_review' }, { result: 'rejected' },
              { result: 'already_received' }, { result: 'synthetic_diagnostic_not_for_display' },
            ] };
          }
          if (attempts === 2) {
            queued = 0;
            return { results: [{ result: 'accepted' }, { result: 'accepted' }] };
          }
          return { results: [] };
        }
        throw new Error(`Unexpected synthetic bridge command: ${command}`);
      } };
    }, qrCode);

    const capture = async (state) => page.screenshot({ path: testInfo.outputPath(`mixed-sync-${state}-${width}.png`), animations: 'disabled' });
    await page.goto(href);
    await page.addStyleTag({ content: `html { font-size: ${rootFontSize}; }` });
    const trigger = page.getByRole('button', { name: 'Kiosk settings', exact: true });
    await trigger.press('Enter');
    const gate = page.getByRole('dialog', { name: 'Manager access' });
    const pin = gate.getByLabel('Dashboard PIN', { exact: true });
    await pin.fill('123456');
    await pin.press('Enter');
    const manager = page.getByRole('dialog', { name: 'Kiosk Terminal Settings' });
    const sync = manager.getByRole('button', { name: 'Sync Now' });
    const disconnect = manager.getByRole('button', { name: 'Disconnect Device' });
    const queue = manager.getByRole('status').filter({ hasText: 'waiting to sync' });
    await expect(queue).toContainText('7 attendance events');
    await expect(disconnect).toBeDisabled();
    await capture('queued-control');

    await sync.press('Enter');
    const mixed = manager.getByRole('alert');
    await expect(mixed).toContainText('1 attendance event accepted by ChemistTasker in this sync.');
    await expect(mixed).toContainText('needs manager review and did not count as attendance yet');
    await expect(mixed).toContainText('rejected and was not applied');
    await expect(mixed).toContainText('Attendance status was not confirmed by this sync.');
    await expect(mixed).toContainText(/some sync results|sync results could not be confirmed/i);
    await expect(queue).toContainText('2 attendance events');
    await expect(disconnect).toBeDisabled();
    await expect(manager).not.toContainText(/synthetic_diagnostic|no attendance events waiting to upload/i);
    await expect(sync).toBeInViewport({ ratio: 1 });
    expect(await manager.evaluate((dialog) => {
      const content = dialog.querySelector('.MuiDialogContent-root');
      return dialog.scrollWidth <= dialog.clientWidth && content.scrollWidth <= content.clientWidth;
    })).toBe(true);
    await capture('mixed-summary');
    // A long result must remain readable without losing the fixed action row.
    await mixed.getByText(/2 attendance events still waiting to upload/).last().scrollIntoViewIfNeeded();
    await capture('mixed-scrolled');
    const mixedListSize = await mixed.getByRole('listitem').count();

    let violations = [];
    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      violations = await manager.evaluate(async (dialog) => (await window.axe.run(dialog, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id));
    }

    if (width === 320 && mixedListSize > 0) {
      const details = manager.getByRole('region', { name: 'Kiosk settings details' });
      await details.evaluate((element) => { element.scrollTop = 0; });
      await sync.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(manager.getByRole('button', { name: 'Cancel' })).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(details).toBeFocused();
      const start = await details.evaluate((element) => element.scrollTop);
      await page.keyboard.press('PageDown');
      await expect.poll(() => details.evaluate((element) => element.scrollTop)).toBeGreaterThan(start);
      await expect(sync).toBeInViewport({ ratio: 1 });
    }

    await sync.press('Enter');
    await expect(manager.getByRole('alert')).toHaveText('2 attendance events accepted by ChemistTasker in this sync.');
    await expect(manager.getByRole('status').filter({ hasText: 'No attendance events' })).toBeVisible();
    await expect(disconnect).toBeEnabled();
    await capture('accepted-control');

    await sync.press('Enter');
    await expect(manager.getByRole('alert')).toHaveText('No new attendance results from this sync.');
    await expect(disconnect).toBeEnabled();
    await capture('empty-control');

    await manager.getByRole('button', { name: 'Cancel' }).press('Escape');
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => window.kioskOutcomeCalls.filter((call) => call === 'sync_now' || call === 'disconnect_device')))
      .toEqual(['sync_now', 'sync_now', 'sync_now']);
    expect(blocked).toEqual([]);
    expect({ mixedListSize, violations }).toEqual({ mixedListSize: 6, violations: [] });
  });
}

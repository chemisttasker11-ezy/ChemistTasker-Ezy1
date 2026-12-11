import { expect, test } from '@playwright/test';
import { submitSyntheticKioskPin } from './support/syntheticKioskReceipt.mjs';

const pharmacy = 'Banksia Commons Community Pharmacy';
const worker = 'Synthetic Night Shift Worker';
const installation = 'synthetic-banksia-terminal';
const standaloneOrigin = process.env.PLAYWRIGHT_KIOSK_ORIGIN;
test.skip(!standaloneOrigin, 'Requires the isolated standalone kiosk acceptance build');

for (const [width, height, fontSize] of [[1280, 800, '100%'], [640, 800, '150%']]) {
  test(`paired kiosk clears an unattended receipt without losing its offline upload at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install({ time: new Date('2026-12-04T06:00:00Z') });
    const kioskUrl = new URL('/kiosk.html', standaloneOrigin);
    expect(kioskUrl.protocol).toBe('http:');
    expect(['127.0.0.1', 'localhost', '[::1]']).toContain(kioskUrl.hostname);
    const origin = kioskUrl.origin;
    const blocked = [];
    const faults = [];
    page.on('pageerror', error => faults.push(error.message));
    await page.routeWebSocket('**/*', ws => ws.close());
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET' && !url.pathname.startsWith('/api/')) return route.continue();
      blocked.push([request.method(), url.pathname]);
      return route.abort();
    });

    await page.addInitScript(({ pharmacy, worker, installation, fontSize, origin }) => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = fontSize; });
      const audit = { commands: [], attempts: [], confirmations: [], batches: [], serverEventIds: [], unexpected: [] };
      let paired = false;
      let workerReady = false;
      let onBreak = false;
      let authorityUntil = 0;
      const prepared = new Map();
      const queued = new Set();
      const status = () => ({
        public_signing_key: 'synthetic-signing-key', paired, installation_id: paired ? installation : null,
        pharmacy_id: paired ? 101 : null, pharmacy_name: paired ? pharmacy : null,
        pharmacy_timezone: paired ? 'Australia/Brisbane' : null,
      });
      function rejectUnexpected(reason) {
        audit.unexpected.push(reason);
        throw new Error(reason);
      }
      window.connectedKioskAudit = audit;
      window.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => {
        audit.commands.push(command);
        switch (command) {
          case 'kiosk_status': return status();
          case 'pair_device':
            if (paired || args.pairingCode !== '123456' || args.deviceName !== 'Dispensary counter' ||
                args.dashboardPin !== '901234' || new URL(args.apiBaseUrl).origin !== origin) {
              return rejectUnexpected('Pairing is not the fixture terminal');
            }
            paired = true;
            return status();
          case 'fetch_online_qr':
            if (!paired) return rejectUnexpected('Fetched QR before pairing');
            if (!navigator.onLine) throw 'Synthetic transport unavailable';
            return { ...status(), qr_token: 'synthetic-banksia-qr', expires_at: new Date(Date.now() + 45000).toISOString(),
              refresh_interval_seconds: 45 };
          case 'prepare_capture_request': {
            if (!paired || args.identifier !== 'synthetic.staff@example.test') return rejectUnexpected('Incorrect capture scope');
            let row = prepared.get(args.requestedAction);
            if (!row) {
              row = { requestId: 'request-' + args.requestedAction, eventId: null };
              prepared.set(args.requestedAction, row);
            }
            return row.requestId;
          }
          case 'capture_pin_attendance': {
            const row = prepared.get(args.requestedAction);
            if (!row || args.identifier !== 'synthetic.staff@example.test' || args.pin !== '1234' ||
                row.requestId !== args.localRequestId || row.eventId) return rejectUnexpected('Incorrect or duplicate capture');
            audit.attempts.push([args.requestedAction, args.localRequestId, args.breakKind ?? null, navigator.onLine]);
            if (args.requestedAction === 'CLOCK_IN' && navigator.onLine && !workerReady) {
              workerReady = true;
              authorityUntil = Date.now() + 60 * 60 * 1000;
            } else if (args.requestedAction === 'BREAK_START' && !navigator.onLine && workerReady && !onBreak &&
                     args.breakKind === 'PAID' && Date.now() < authorityUntil) onBreak = true;
            else if (args.requestedAction === 'BREAK_END' && workerReady && onBreak) {
              // The bridge cannot re-check this now-expired synthetic grant while offline.
              // Its real unreachable branch can return a transport error, not an expiry code.
              if (!navigator.onLine && Date.now() >= authorityUntil) throw 'Synthetic internal delivery interruption';
              onBreak = false;
            } else return rejectUnexpected('Capture outside the planned journey');
            row.eventId = `event-${args.requestedAction}`;
            if (args.requestedAction !== 'CLOCK_IN') queued.add(row.eventId);
            const action = args.requestedAction === 'CLOCK_IN' ? 'CLOCKED_IN' : args.requestedAction;
            return { action, worker_name: worker, worker_id: 201, recovered: false,
              event: { event_id: row.eventId, queued: queued.has(row.eventId), captured_at: new Date().toISOString() } };
          }
          case 'confirm_capture_receipt': {
            const match = [...prepared.values()].some(row => row.requestId === args.requestId && row.eventId === args.eventId);
            if (!match) return rejectUnexpected('Confirmed a mismatched local receipt');
            audit.confirmations.push([args.requestId, args.eventId]);
            return;
          }
          case 'verify_dashboard_pin': return args.pin === '901234';
          case 'pending_count': return queued.size;
          case 'sync_now': {
            if (!navigator.onLine || queued.size === 0) return rejectUnexpected('Upload outside authorised queued scope');
            const batch = [...queued];
            audit.batches.push(batch);
            if (audit.batches.length === 1) {
              audit.serverEventIds = [...new Set([...audit.serverEventIds, ...batch])];
              throw 'Synthetic server committed this fixture batch but its response was lost';
            }
            if (audit.batches.length !== 2) return rejectUnexpected('Repeated upload without an explicit retry');
            return new Promise(resolve => {
              window.releaseConnectedKioskReadback = () => {
                queued.clear();
                resolve({ results: batch.map(() => ({ result: 'already_received' })) });
              };
            });
          }
          default: return rejectUnexpected('Unplanned bridge command: ' + command);
        }
      } };
    }, { pharmacy, worker, installation, origin, fontSize });

    await page.goto(kioskUrl.href);
    await expect(page.getByRole('heading', { name: 'Set up your pharmacy terminal' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Pairing code', exact: true }).fill('123456');
    await page.getByRole('textbox', { name: 'Terminal name', exact: true }).fill('Dispensary counter');
    await page.getByLabel('Dashboard PIN', { exact: true }).fill('901234');
    await page.getByLabel('Confirm PIN', { exact: true }).fill('901234');
    await page.getByRole('button', { name: 'Connect terminal', exact: true }).press('Enter');
    await expect(page.getByRole('heading', { name: 'Terminal connected' })).toBeVisible();
    await page.getByRole('button', { name: 'Open attendance terminal' }).press('Enter');
    await expect(page.getByRole('banner')).toContainText(pharmacy);
    const qr = page.locator('svg').filter({ has: page.locator('title', { hasText: 'Attendance QR code' }) });
    await expect(qr).toBeVisible();

    const clock = page.getByRole('region', { name: 'Clock-in saved on this kiosk' });
    await submitSyntheticKioskPin(page, 'Confirm clock in');
    await expect(clock).toContainText('This confirms the kiosk’s copy only.');
    await expect(clock).not.toContainText('accepted by ChemistTasker');
    await clock.getByRole('button', { name: 'Dismiss attendance receipt' }).click();
    await expect(page.getByText(worker.split(/\s+/)[0], { exact: true })).toHaveCount(0);

    await page.context().setOffline(true);
    await expect(page.getByRole('heading', { name: 'This kiosk is offline' })).toBeVisible();
    await expect(qr).toHaveCount(0);
    await page.getByRole('button', { name: 'Go to staff PIN', exact: true }).press('Enter');
    await expect(page.getByLabel('Staff email or ID')).toBeFocused();
    const breaks = page.getByRole('group', { name: 'Staff breaks' });
    await breaks.getByRole('button', { name: 'Paid break (10 min)' }).click();
    await submitSyntheticKioskPin(page, 'Confirm start break');
    const start = page.getByRole('region', { name: 'Break start saved on this kiosk' });
    await expect(start).toContainText('Waiting to send to ChemistTasker. Don’t enter it again.');
    await expect(start).toBeFocused();
    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      expect(await start.evaluate(async node => (await window.axe.run(node, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id))).toEqual([]);
    }
    await start.screenshot({ path: info.outputPath('offline-queued-receipt.png'), animations: 'disabled' });

    await page.clock.setSystemTime(new Date('2026-12-04T08:00:00Z'));
    await page.clock.runFor(1000); // Let the renderer retire the QR that expired during the outage.
    await breaks.getByRole('button', { name: 'End break', exact: true }).click();
    await submitSyntheticKioskPin(page, 'Confirm end break');
    const pin = page.getByRole('region', { name: 'Staff PIN', exact: true });
    await expect(pin.getByRole('alert')).toContainText('Ask your manager to check attendance before entering it again.');
    await expect(pin).not.toContainText('Synthetic internal delivery interruption');
    await expect(page.getByRole('region', { name: /break (?:start|end) saved/i })).toHaveCount(0);
    await pin.getByRole('button', { name: 'Clear my details' }).press('Enter');
    await expect(page.getByLabel('Staff email or ID')).toHaveValue('');
    await expect(page.getByLabel('Staff email or ID')).toBeFocused();
    await expect(page.getByText(worker.split(/\s+/)[0], { exact: true })).toHaveCount(0);
    const beforeReconnect = await page.evaluate(() => window.connectedKioskAudit);
    expect(beforeReconnect.attempts).toHaveLength(3);
    expect(beforeReconnect.confirmations).toEqual([
      ['request-CLOCK_IN', 'event-CLOCK_IN'], ['request-BREAK_START', 'event-BREAK_START'],
    ]);
    await page.context().setOffline(false);
    const retryQr = page.getByRole('button', { name: 'Retry QR code', exact: true });
    if (await retryQr.isVisible()) await retryQr.press('Enter', { timeout: 2000 }).catch(() => {});
    await expect(qr).toBeVisible();

    // In this fixture the manager's local check established no break-end
    // record. Re-enter deliberately; the prepared bridge identity is reused.
    await breaks.getByRole('button', { name: 'End break', exact: true }).click();
    await submitSyntheticKioskPin(page, 'Confirm end break');
    const end = page.getByRole('region', { name: 'Break end saved on this kiosk' });
    await expect(end).toContainText('Waiting to send to ChemistTasker. Don’t enter it again.');
    await expect(end).toContainText(worker.split(/\s+/)[0]);
    await expect(end).toBeFocused();

    // Nobody dismisses this receipt. The next visitor should get a clean
    // staff form, but the two queued records still belong to the first visit.
    await page.clock.fastForward(6100);
    await expect(end).toHaveCount(0);
    await expect(page.getByText(worker.split(/\s+/)[0], { exact: true })).toHaveCount(0);
    await expect(pin.getByRole('textbox', { name: 'Staff email or ID' })).toBeFocused();
    await expect(pin.getByRole('textbox', { name: 'Staff email or ID' })).toHaveValue('');
    await expect(pin.getByLabel('Staff PIN, 0 digits entered')).toBeVisible();
    await expect(pin.getByRole('button', { name: 'Confirm end break', exact: true })).toBeDisabled();
    await pin.getByRole('button', { name: 'Clock in', exact: true }).press('Enter');
    await expect(pin.getByRole('button', { name: 'Confirm clock in', exact: true })).toBeDisabled();
    expect(await page.evaluate(() => window.connectedKioskAudit.attempts)).toHaveLength(4);
    expect(await page.evaluate(() => window.connectedKioskAudit.batches)).toEqual([]);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath('ready-after-unattended-receipt.png'), animations: 'disabled' });

    await page.getByRole('button', { name: 'Kiosk settings', exact: true }).press('Enter');
    const gate = page.getByRole('dialog', { name: 'Manager access' });
    await gate.getByLabel('Dashboard PIN', { exact: true }).fill('901234');
    await gate.getByRole('button', { name: 'Unlock settings' }).press('Enter');
    const manager = page.getByRole('dialog', { name: 'Kiosk Terminal Settings' });
    const sync = manager.getByRole('button', { name: 'Sync Now' });
    const disconnect = manager.getByRole('button', { name: 'Disconnect Device' });
    const queued = manager.getByText('2 attendance events waiting to sync.', { exact: false });
    await expect(queued).toBeVisible();
    await expect(disconnect).toBeDisabled();
    await sync.press('Enter');
    await expect(manager.getByRole('alert').filter({ hasText: 'Attendance upload couldn’t be confirmed.' })).toBeVisible();
    await expect(queued).toBeVisible();
    await expect(disconnect).toBeDisabled();
    await expect(manager).not.toContainText(/accepted by ChemistTasker|server committed/i);

    await sync.press('Enter');
    await expect(sync).toBeDisabled();
    await expect(queued).toBeVisible();
    await expect(disconnect).toBeDisabled();
    await page.waitForFunction(() => typeof window.releaseConnectedKioskReadback === 'function');
    await page.evaluate(() => window.releaseConnectedKioskReadback());
    await expect(manager.getByText('2 attendance events were already received. Attendance status was not confirmed by this sync.')).toBeVisible();
    await expect(manager.getByText('No attendance events waiting to upload.')).toBeVisible();
    await expect(manager).not.toContainText('accepted by ChemistTasker in this sync');
    await expect(manager).not.toContainText(worker.split(/\s+/)[0]);
    await expect(disconnect).toBeEnabled();
    await expect(sync).toBeInViewport();
    if (process.env.CT_KIOSK_AXE_JS) {
      expect(await manager.evaluate(async node => (await window.axe.run(node, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id))).toEqual([]);
    }
    await manager.screenshot({ path: info.outputPath('recovered-upload-readback.png'), animations: 'disabled' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    const audit = await page.evaluate(() => window.connectedKioskAudit);
    expect(audit.attempts).toEqual([
      ['CLOCK_IN', 'request-CLOCK_IN', null, true],
      ['BREAK_START', 'request-BREAK_START', 'PAID', false],
      ['BREAK_END', 'request-BREAK_END', null, false],
      ['BREAK_END', 'request-BREAK_END', null, true],
    ]);
    expect(audit.confirmations).toEqual([
      ['request-CLOCK_IN', 'event-CLOCK_IN'], ['request-BREAK_START', 'event-BREAK_START'],
      ['request-BREAK_END', 'event-BREAK_END'],
    ]);
    expect(audit.batches).toEqual([['event-BREAK_START', 'event-BREAK_END'], ['event-BREAK_START', 'event-BREAK_END']]);
    expect(audit.serverEventIds).toEqual(['event-BREAK_START', 'event-BREAK_END']);
    expect(audit.commands.filter(command => ['pair_device', 'sync_now', 'disconnect_device'].includes(command)))
      .toEqual(['pair_device', 'sync_now', 'sync_now']);
    expect(audit.unexpected).toEqual([]);
    expect(blocked).toEqual([]);
    expect(faults).toEqual([]);
  });
}

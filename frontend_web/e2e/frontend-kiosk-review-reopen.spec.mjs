import { expect, test } from '@playwright/test';
import { resolve, sep } from 'node:path';
import { submitSyntheticKioskPin } from './support/syntheticKioskReceipt.mjs';

const standaloneOrigin = process.env.PLAYWRIGHT_KIOSK_ORIGIN;
const staticDirectory = process.env.CT_KIOSK_STATIC_DIRECTORY && resolve(process.env.CT_KIOSK_STATIC_DIRECTORY);
test.skip(!standaloneOrigin, 'Requires the isolated standalone kiosk acceptance build');
const pharmacy = 'Banksia Commons Community Pharmacy';
const worker = 'Synthetic Night Shift Worker';
const standardExpiry = '2026-12-04T06:00:05Z';
const extendedExpiry = '2026-12-04T06:00:15Z';

for (const [width, textSize, interruptedUpload] of [[640, '150%', false], [1280, '100%', false], [640, '150%', true]]) {
  const scenario = interruptedUpload
    ? 'a reopened kiosk only retries unresolved review attendance on manager request'
    : 'reopened renderer separates verified manager review from unreadable local queue';
  test(`${scenario} at ${width}px`, async ({ page }, info) => {
    const kioskUrl = new URL('/kiosk.html', standaloneOrigin);
    expect(kioskUrl.protocol).toBe('http:');
    expect(['127.0.0.1', 'localhost', '[::1]']).toContain(kioskUrl.hostname);
    const origin = kioskUrl.origin;
    const rejectedRequests = [];
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setFixedTime('2026-12-04T06:00:00Z');
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET' && !url.pathname.startsWith('/api/')) {
        if (!staticDirectory) return route.continue();
        const asset = resolve(staticDirectory, `.${url.pathname}`);
        if (asset.startsWith(staticDirectory + sep)) return route.fulfill({ path: asset });
      }
      rejectedRequests.push([request.method(), url.pathname]);
      return route.abort();
    });
    await page.addInitScript(({ pharmacy, worker, standardExpiry, extendedExpiry, textSize, interruptedUpload }) => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = textSize; });
      const key = 'test-native-review-reopen';
      const get = () => JSON.parse(sessionStorage.getItem(key) || '{"pending":0,"records":[],"uploads":[],"reviewed":[],"commands":[],"unexpected":[]}');
      const mark = edit => {
        const state = get();
        edit(state);
        sessionStorage.setItem(key, JSON.stringify(state));
        return state;
      };
      const rejectUnexpected = reason => {
        mark(s => s.unexpected.push(reason));
        throw new Error(reason);
      };
      const status = {
        paired: true, public_signing_key: 'synthetic-signing-key', installation_id: 'synthetic-review-terminal',
        pharmacy_id: 101, pharmacy_name: pharmacy, pharmacy_timezone: 'Australia/Brisbane',
      };
      window.kioskReviewAudit = get;
      window.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => {
        const state = mark(s => s.commands.push(command));
        switch (command) {
          case 'kiosk_status': return status;
          case 'fetch_online_qr':
            if (!navigator.onLine) throw 'Synthetic authority transport interrupted';
            return { ...status, qr_token: 'synthetic-review-terminal-qr', expires_at: new Date(Date.now() + 45000).toISOString(), refresh_interval_seconds: 45 };
          case 'prepare_capture_request':
            if (args.identifier !== 'synthetic.staff@example.test') return rejectUnexpected('Capture used another worker');
            return 'review-request-' + args.requestedAction;
          case 'capture_pin_attendance': {
            if (navigator.onLine || args.identifier !== 'synthetic.staff@example.test' || args.pin !== '1234' ||
                args.localRequestId !== 'review-request-' + args.requestedAction) return rejectUnexpected('Unexpected capture authority');
            if (Date.now() >= Date.parse(extendedExpiry) && args.requestedAction === 'BREAK_START') throw 'Synthetic transport failure after extension ended';
            if (Date.now() < Date.parse(standardExpiry) || Date.now() >= Date.parse(extendedExpiry) ||
                args.requestedAction !== 'CLOCK_IN' || state.records.length) return rejectUnexpected('Unexpected synthetic authority path');
            mark(s => { s.pending = 1; s.records.push('synthetic-review-event'); });
            return { action: 'CLOCKED_IN', worker_id: 201, worker_name: worker, recovered: false,
              event: { event_id: 'synthetic-review-event', queued: true, captured_at: new Date().toISOString() } };
          }
          case 'confirm_capture_receipt':
            if (args.requestId !== 'review-request-CLOCK_IN' || args.eventId !== 'synthetic-review-event') return rejectUnexpected('Unexpected receipt confirmation');
            return;
          case 'verify_dashboard_pin': return args.pin === '901234';
          case 'pending_count':
            if (state.reviewed.length === 0) return state.pending;
            if (!window.queueReadRetry) {
              window.queueReadRetry = true;
              throw 'Synthetic local storage diagnostic';
            }
            return new Promise(resolve => { window.releaseQueueRead = () => resolve(get().pending); });
          case 'sync_now': {
            const limit = interruptedUpload ? 2 : 1;
            if (!navigator.onLine || state.pending !== 1 || state.uploads.length >= limit || state.reviewed.length) {
              return rejectUnexpected('Unexpected repeat upload');
            }
            const [eventId] = state.records;
            mark(s => s.uploads.push(eventId));
            if (interruptedUpload && state.uploads.length === 0) {
              // The fixture keeps the event because the server did not receive
              // the request; the renderer only gets an uncertain outcome.
              throw 'Synthetic upload interrupted before server delivery';
            }
            mark(s => { s.pending = 0; s.reviewed.push(eventId); });
            return { results: [{ result: 'needs_review', event_id: eventId, reason: 'fixture reason not for the UI' }] };
          }
          default: return rejectUnexpected('Unplanned bridge command: ' + command);
        }
      } };
    }, { pharmacy, worker, standardExpiry, extendedExpiry, textSize, interruptedUpload });

    await page.goto(kioskUrl.href);
    const qr = page.locator('svg title').filter({ hasText: 'Attendance QR code' });
    await expect(qr).toHaveCount(1);
    await page.context().setOffline(true);
    await expect(page.getByRole('heading', { name: 'This kiosk is offline' })).toBeVisible();
    await page.clock.setFixedTime('2026-12-04T06:00:10Z');
    await page.getByRole('button', { name: 'Go to staff PIN', exact: true }).press('Enter');
    await submitSyntheticKioskPin(page, 'Confirm clock in');
    const localReceipt = page.getByRole('region', { name: 'Clock-in saved on this kiosk' });
    await expect(localReceipt).toContainText('Waiting to send to ChemistTasker');
    await expect(localReceipt).not.toContainText(/accepted by|manager review/i);
    await localReceipt.getByRole('button', { name: 'Dismiss attendance receipt' }).press('Enter');

    await page.clock.setFixedTime('2026-12-04T06:00:16Z');
    await page.getByRole('button', { name: 'Go to staff PIN', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Paid break (10 min)' }).click();
    await submitSyntheticKioskPin(page, 'Confirm start break');
    const pin = page.getByRole('region', { name: 'Staff PIN', exact: true });
    await expect(pin.getByRole('alert')).toContainText('Ask your manager to check attendance before entering it again.');
    await expect(pin).not.toContainText('Synthetic transport failure');
    await expect(page.getByRole('region', { name: /break start saved|recorded for review/i })).toHaveCount(0);
    await pin.getByRole('button', { name: 'Clear my details' }).click();

    await page.context().setOffline(false);
    await expect(qr).toHaveCount(1);
    // Reopen the actual renderer. Only the external synthetic bridge's audit
    // state survives; this test does not claim native storage/restart evidence.
    await page.reload();
    await expect(qr).toHaveCount(1);
    await expect(page.getByText(worker, { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Staff email or ID')).toHaveValue('');
    await page.getByRole('button', { name: 'Kiosk settings' }).press('Enter');
    const gate = page.getByRole('dialog', { name: 'Manager access' });
    await gate.getByLabel('Dashboard PIN', { exact: true }).fill('901234');
    await gate.getByRole('button', { name: 'Unlock settings' }).press('Enter');
    const settings = page.getByRole('dialog', { name: 'Kiosk Terminal Settings' });
    const sync = settings.getByRole('button', { name: 'Sync Now' });
    const disconnect = settings.getByRole('button', { name: 'Disconnect Device' });
    const reviewCopy = '1 attendance event needs manager review and did not count as attendance yet.';
    await expect(settings.getByRole('status')).toContainText('1 attendance event waiting to sync.');
    await expect(disconnect).toBeDisabled();
    await page.evaluate(() => document.fonts.ready);
    await settings.screenshot({ path: info.outputPath('known-pending-before-sync.png'), animations: 'disabled' });
    if (interruptedUpload) {
      await sync.press('Enter');
      await expect(settings.getByRole('alert')).toContainText('Attendance upload couldn’t be confirmed.');
      await expect(settings.getByRole('status')).toContainText('1 attendance event waiting to sync.');
      await expect(settings).not.toContainText(/needs manager review|accepted by ChemistTasker|Synthetic upload interrupted/i);
      await expect(disconnect).toBeDisabled();
      const beforeReopen = await page.evaluate(() => window.kioskReviewAudit());
      expect(beforeReopen.uploads).toEqual(['synthetic-review-event']);
      expect(beforeReopen.reviewed).toEqual([]);

      // Closing/reopening the renderer must neither retry the event nor restore
      // the previous manager unlock or worker receipt.
      await page.reload();
      await expect(qr).toHaveCount(1);
      await expect(settings).toHaveCount(0);
      await expect(page.getByText(worker, { exact: true })).toHaveCount(0);
      await expect(page.getByLabel('Staff email or ID')).toHaveValue('');
      expect(await page.evaluate(() => window.kioskReviewAudit().uploads)).toEqual(['synthetic-review-event']);
      await page.getByRole('button', { name: 'Kiosk settings' }).press('Enter');
      await expect(gate.getByLabel('Dashboard PIN', { exact: true })).toHaveValue('');
      await gate.getByLabel('Dashboard PIN', { exact: true }).fill('901234');
      await gate.getByRole('button', { name: 'Unlock settings' }).press('Enter');
      await expect(settings.getByRole('status')).toContainText('1 attendance event waiting to sync.');
      await expect(disconnect).toBeDisabled();
      expect(await page.evaluate(() => window.kioskReviewAudit().uploads)).toEqual(['synthetic-review-event']);
    }
    await sync.press('Enter');
    await expect(settings).toContainText(reviewCopy);
    await expect(settings.getByRole('status')).toContainText('Waiting attendance records couldn’t be checked.');
    await expect(settings).not.toContainText(/attendance upload couldn’t be confirmed|accepted by ChemistTasker|synthetic local storage diagnostic|fixture reason/i);
    await expect(settings).not.toContainText('No attendance events waiting to upload.');
    await expect(disconnect).toBeDisabled();
    await expect(sync).toHaveCount(0);
    const check = settings.getByRole('button', { name: 'Check waiting records' });
    await expect(check).toBeFocused();
    expect((await check.boundingBox()).height).toBeGreaterThanOrEqual(44);
    if (process.env.CT_KIOSK_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_KIOSK_AXE_JS });
      expect(await settings.evaluate(async node => (await window.axe.run(node, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id))).toEqual([]);
    }
    await settings.screenshot({ path: info.outputPath('review-known-queue-unknown.png'), animations: 'disabled' });
    await check.press('Enter');
    await expect(check).toBeDisabled();
    await expect(disconnect).toBeDisabled();
    await page.waitForFunction(() => typeof window.releaseQueueRead === 'function');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.kioskReviewAudit().commands.filter(cmd => cmd === 'pending_count').length))
      .toBe(interruptedUpload ? 4 : 3);
    await page.evaluate(() => window.releaseQueueRead());
    await expect(settings.getByRole('status')).toContainText('No attendance events waiting to upload.');
    await expect(settings).toContainText(reviewCopy);
    await expect(disconnect).toBeEnabled();
    await expect(sync).toBeFocused();
    const audit = await page.evaluate(() => window.kioskReviewAudit());
    expect(audit.records).toEqual(['synthetic-review-event']);
    expect(audit.reviewed).toEqual(['synthetic-review-event']);
    expect(audit.uploads).toEqual(Array(interruptedUpload ? 2 : 1).fill('synthetic-review-event'));
    expect(audit.unexpected).toEqual([]);
    expect(audit.commands.filter(cmd => ['verify_dashboard_pin', 'pending_count', 'sync_now', 'disconnect_device'].includes(cmd)))
      .toEqual([
        ...(interruptedUpload ? ['verify_dashboard_pin', 'pending_count', 'sync_now'] : []),
        'verify_dashboard_pin', 'pending_count', 'sync_now', 'pending_count', 'pending_count',
      ]);
    expect(audit.commands.filter(cmd => cmd === 'capture_pin_attendance')).toHaveLength(2);
    expect(audit.commands.filter(cmd => cmd === 'confirm_capture_receipt')).toHaveLength(1);
    expect(pageErrors).toEqual([]);
    expect(rejectedRequests).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

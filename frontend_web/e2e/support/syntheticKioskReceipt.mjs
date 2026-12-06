const terminal = {
  paired: true,
  installation_id: 'synthetic-wave-a-terminal',
  pharmacy_id: 101,
  pharmacy_name: 'Burleigh Waters Community Pharmacy and Wellness Centre',
  pharmacy_timezone: 'Australia/Brisbane',
};
const worker = 'Alexandria Morgan Fitzpatrick';

export async function syntheticKioskReceipt(page, origin, scenarios, { desktop = true } = {}) {
  const blocked = [];
  const browserWrites = [];
  await page.clock.setFixedTime('2026-12-04T06:00:00Z');
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (!desktop && url.origin === origin) {
      const payload = url.pathname.endsWith('/attendance/kiosk/qr/')
        ? { ...terminal, qr_token: 'synthetic-wave-a-qr', expires_at: '2026-12-04T06:00:45Z' }
        : url.pathname.endsWith('/users/csrf/')
          ? { csrfToken: 'synthetic-csrf' }
          : url.pathname.endsWith('/attendance/kiosk/pin-clock/')
          ? scenarios[browserWrites.push(route.request().method()) - 1] : null;
      if (payload) return route.fulfill({ status: payload.status ?? 200, contentType: 'application/json', body: JSON.stringify(payload) });
    }
    blocked.push(url.pathname);
    return route.abort();
  });
  await page.routeWebSocket('**/*', (ws) => ws.close());
  await page.addInitScript(({ data, workerName, cases, useDesktop }) => {
    if (!useDesktop) {
      localStorage.setItem('ctk_kiosk_device_token', 'synthetic-browser-terminal');
      localStorage.setItem('ctk_kiosk_pharmacy_id', String(data.pharmacy_id));
      localStorage.setItem('ctk_kiosk_pharmacy_name', data.pharmacy_name);
      return;
    }
    let captureIndex = 0;
    window.syntheticReceiptAudit = [];
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        if (command === 'kiosk_status') return data;
        if (command === 'fetch_online_qr') {
          return { ...data, qr_token: 'synthetic-wave-a-qr', expires_at: '2026-12-04T06:00:45Z' };
        }
        if (command === 'prepare_capture_request') {
          window.syntheticReceiptAudit.push({
            command: 'prepare', action: args.requestedAction,
          });
          return `synthetic-request-${captureIndex + 1}`;
        }
        if (command === 'capture_pin_attendance') {
          const scenario = cases[captureIndex++];
          window.syntheticReceiptAudit.push({
            command: 'capture', action: args.requestedAction, breakKind: args.breakKind ?? null,
          });
          if (!scenario) throw new Error('Unexpected additional synthetic capture');
          if (scenario.error) throw scenario.error;
          return {
            action: scenario.action,
            worker_name: workerName,
            recovered: scenario.recovered ?? false,
            event: { event_id: `synthetic-event-${captureIndex}`, queued: scenario.queued, captured_at: '2026-12-04T05:59:00Z' },
          };
        }
        if (command === 'confirm_capture_receipt') {
          window.syntheticReceiptAudit.push({ command: 'confirm receipt' });
          if (cases[captureIndex - 1].confirmError) throw new Error('Synthetic delivery interruption');
          return;
        }
        throw new Error(`Unexpected synthetic bridge command: ${command}`);
      },
    };
  }, { data: terminal, workerName: worker, cases: scenarios, useDesktop: desktop });
  return { worker, blocked, browserWrites };
}

export async function submitSyntheticKioskPin(page, confirmLabel) {
  const identifier = page.getByRole('textbox', { name: 'Staff email or ID' });
  await identifier.fill('synthetic.staff@example.test');
  for (const digit of '1234') await page.getByRole('button', { name: digit, exact: true }).click();
  await page.getByRole('button', { name: confirmLabel, exact: true }).click();
}

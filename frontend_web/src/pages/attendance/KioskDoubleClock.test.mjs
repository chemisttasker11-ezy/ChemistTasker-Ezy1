import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';

const helperExports = {};
const helper = readFileSync(new URL('../../../../shared-core/src/domains/shifts/postingWindow.ts', import.meta.url), 'utf8');
vm.runInNewContext(ts.transpileModule(helper, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: helperExports });

// Same dependency-free hook/JSX approach as the existing attendance component tests.
// Run the real page handlers; replace only platform/UI boundaries and the clock.
function nodes(node, type) {
  if (node == null || typeof node === 'boolean') return [];
  if (Array.isArray(node)) return node.flatMap((child) => nodes(child, type));
  if (typeof node !== 'object') return [];
  if (node.type === 'Dialog' && !node.props.open) return [];
  return [...(node.type === type ? [node.props] : []), ...nodes(node.props?.children, type)];
}
function text(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(text).join(' ');
  if (typeof node !== 'object') return String(node);
  if (node.type === 'Dialog' && !node.props.open) return '';
  return text(node.props?.children);
}

async function kiosk({ desktop = false, paired = true, lastAction = 'CLOCK_IN', reject = true, offline = false, timers, pairingReply = { message: "Pairing notification sent" }, desktopSync, pendingAfterSync = 0, readPendingCount,
  clockStart = '2026-10-28T00:00:00Z', initialQrZone, initialDesktopZone, pinReceipt, localCapturedAt, desktopStatus } = {}) {
  let now = Date.parse(clockStart);
  let qrZone = initialQrZone;
  let desktopZone = initialDesktopZone;
  let resolveBrowserQr, rejectBrowserQr;
  let holdBrowserQr = false;
  let desktopInstallation = 'synthetic-a';
  class ControlledDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const state = [], deps = [], memo = [], cleanup = [];
  let cursor = 0, dirty = true, effects = [], tree, unmounted = false, lateStateWrites = 0;
  const equal = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], (value) => {
        if (unmounted) { lateStateWrites++; return; }
        const next = typeof value === 'function' ? value(state[index]) : value;
        if (!Object.is(next, state[index])) { state[index] = next; dirty = true; }
      }];
    },
    useRef(initial) { const index = cursor++; return state[index] ??= { current: initial }; },
    useCallback(fn, next) {
      const index = cursor++;
      if (!equal(deps[index], next)) { deps[index] = next; memo[index] = fn; }
      return memo[index];
    },
    useMemo(fn, next) { return hooks.useCallback(fn, next)(); },
    useEffect(fn, next) {
      const index = cursor++;
      if (!equal(deps[index], next)) {
        deps[index] = next;
        effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); });
      }
    },
  };
  const calls = [], setupCalls = [], captures = [], prepared = [], receipts = [], networkCalls = [], pairingCalls = [];
  let serverPending = false;
  const unresolvedRequest = new Promise(() => {});
  let setupPending = true;
  let serverReachable = !offline;
  const network = { onLine: !offline };
  const qr = () => ({ qr_token: 'qr', expires_at: new ControlledDate(now + 30000).toISOString(), pharmacy_name: 'CLOCK Pharmacy', pharmacy_id: 17,
    ...(qrZone === undefined ? {} : { pharmacy_timezone: qrZone }) });
  const runtime = {
    KIOSK_TOKEN_KEY: 'token', KIOSK_PHARMACY_NAME_KEY: 'name', KIOSK_PHARMACY_ID_KEY: 'pharmacy',
    kioskClient: { async post(url, body, config) {
      networkCalls.push(url);
      if (serverPending) return unresolvedRequest;
      if (!serverReachable) throw new Error('Network unavailable');
      if (url.endsWith('/pairing/request/')) {
        pairingCalls.push(structuredClone(body));
        return { data: pairingReply };
      }
      if (url.endsWith('/pairing/pair/')) return { data: {
        device_token: 'new-browser-token', pharmacy_name: 'CLOCK Pharmacy', pharmacy_id: 17,
        installation_id: 'synthetic-browser', pharmacy_timezone: 'Australia/Sydney',
      } };
      if (url.endsWith('/qr/')) {
        if (holdBrowserQr) {
          holdBrowserQr = false;
          return new Promise((resolve, reject) => { resolveBrowserQr = resolve; rejectBrowserQr = reject; });
        }
        return { data: qr() };
      }
      if (url.endsWith('/worker-pin/status/')) return { data: {
        status: 'NEEDS_SETUP', worker_name: 'Casey', masked_email: 'c***@example.test',
      } };
      if (url.endsWith('/worker-pin/setup/')) {
        setupCalls.push(structuredClone({ url, body, config }));
        if (setupPending && body.confirm_opposite !== true) throw { response: { status: 409, data: {
          code: 'CONFIRM_OPPOSITE_ACTION', observed_session_id: 41, last_action: 'CLOCK_OUT', pending_action: 'CLOCK_IN',
          last_action_at: new ControlledDate(now - 30000).toISOString(),
          message: 'You just clocked out. Clock in now?',
        } } };
        setupPending = false;
        return { data: { action: 'CLOCKED_IN', worker_name: 'Casey', session_id: 8 } };
      }
      assert.ok(url.endsWith('/pin-clock/'), `Unexpected API call: ${url}`);
      calls.push(structuredClone({ body, config }));
      if (reject && body.confirm_opposite !== true) {
        throw { response: { status: 409, data: {
          code: 'CONFIRM_OPPOSITE_ACTION', last_action: lastAction,
          pending_action: lastAction === 'CLOCK_IN' ? 'CLOCK_OUT' : 'CLOCK_IN', observed_session_id: 41,
          last_action_at: new ControlledDate(now - 30000).toISOString(),
          message: lastAction === 'CLOCK_IN' ? 'You just clocked in. Clock out now?' : 'You just clocked out. Clock in now?',
        } } };
      }
      return { data: { action: lastAction === 'CLOCK_IN' ? 'CLOCKED_OUT' : 'CLOCKED_IN', worker_name: 'Casey', session_id: 8, ...pinReceipt } };
    } },
  };
  let syncCount = 0;
  const bridge = {
    isDesktopKiosk: () => desktop,
    getDesktopKioskStatus: desktopStatus ?? (async () => ({ paired, pharmacy_id: 17, installation_id: desktopInstallation, pharmacy_name: 'CLOCK Pharmacy',
      ...(desktopZone === undefined ? {} : { pharmacy_timezone: desktopZone }) })),
    getDesktopOnlineQr: async () => {
      networkCalls.push('native/qr');
      if (serverPending) return unresolvedRequest;
      if (!serverReachable) throw new Error('Network unavailable');
      return qr();
    },
    getDesktopPendingCount: async () => readPendingCount ? readPendingCount() : syncCount > 0 ? pendingAfterSync : 0,
    verifyDesktopDashboardPin: async (pin) => pin === '135790',
    syncDesktopNow: async () => { syncCount++; return desktopSync(); },
    prepareDesktopCaptureRequest: async (identifier, action) => {
      const id = randomUUID(); prepared.push({ identifier, action, id }); return id;
    },
    captureDesktopPinAttendance: async (identifier, pin, action, requestId, breakKind) => {
      captures.push({ identifier, pin, action, requestId, breakKind });
      return { action: action === 'CLOCK_IN' ? 'CLOCKED_IN' : action === 'CLOCK_OUT' ? 'CLOCKED_OUT' : action,
        worker_name: 'Casey', event: { event_id: randomUUID(), captured_at: localCapturedAt ?? new ControlledDate().toISOString() } };
    },
    confirmDesktopCaptureReceipt: async (requestId, eventId) => { receipts.push({ requestId, eventId }); },
  };
  const uiNames = new Proxy({}, { get: (_, name) => String(name) });
  const imports = {
    react: hooks,
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    '@chemisttasker/shared-core': helperExports,
    '@mui/material': uiNames, 'qrcode.react': uiNames,
    '../../kiosk/desktopBridge': bridge, './KioskPage.runtime': runtime,
    '../../constants/api': { API_BASE_URL: '/api/v1' }, '../../utils/tokenService': { clearTokens() {} },
    '../../kiosk/KioskSetup': 'KioskSetup', './KioskActivationView': 'KioskActivationView', './KioskBreakDialog': 'KioskBreakDialog',
  };
  const storage = new Map(paired ? [['token', 'device-token'], ['name', 'CLOCK Pharmacy']] : []);
  const { outputText } = ts.transpileModule(readFileSync(new URL('./KioskPage.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, Date: ControlledDate, crypto: { randomUUID }, console,
    navigator: network,
    window: { addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    setTimeout: timers ? setTimeout : () => 1, clearTimeout: timers ? clearTimeout : () => {},
    setInterval: timers ? setInterval : () => 1, clearInterval: timers ? clearInterval : () => {},
    require(name) {
      if (name in imports) return imports[name];
      if (name.startsWith('@mui/icons-material/')) return 'Icon';
      throw new Error(`Unmocked page dependency: ${name}`);
    },
  });
  async function flush() {
    for (let i = 0; i < 40; i++) {
      if (dirty) {
        cursor = 0; dirty = false;
        tree = exports.default();
        const pending = effects; effects = []; pending.forEach((effect) => effect());
      }
      await new Promise(setImmediate);
      if (!dirty && effects.length === 0) return;
    }
    assert.fail('Kiosk effects did not settle');
  }
  function button(pattern, root = tree) {
    const found = nodes(root, 'Button').find((props) => pattern.test(text(props.children)));
    assert.ok(found, `Missing button ${pattern}; visible text: ${text(root)}`);
    return found;
  }
  async function click(pattern, root) {
    const control = button(pattern, root);
    assert.ok(!control.disabled, `Button ${pattern} is disabled`);
    await control.onClick(); await flush();
  }
  async function clickWithoutWaiting(pattern, root) {
    const control = button(pattern, root);
    assert.ok(!control.disabled, 'Native action is disabled');
    const completion = { settled: false };
    void Promise.resolve(control.onClick()).then(() => { completion.settled = true; });
    await flush();
    return completion;
  }
  function dialog() {
    const dialogs = nodes(tree, 'Dialog');
    const found = dialogs.find((props) => /You just clocked (in|out)\. Clock (out|in) now\?/i.test(text(props.children)));
    assert.ok(found, `A recent opposite action must open the double-clock confirmation dialog; visible text: ${text(tree)}`);
    return { type: 'Dialog', props: found };
  }
  const ui = {
    calls, setupCalls, captures, prepared, receipts, networkCalls, pairingCalls, flush, dialog,
    retryTerminalStatus() { return button(/^Check terminal status$/).onClick; },
    unmount() { unmounted = true; cleanup.forEach(fn => fn?.()); },
    get lateStateWrites() { return lateStateWrites; },
    get activation() { return nodes(tree, 'KioskActivationView')[0]; },
    get nativeSetup() { return nodes(tree, 'KioskSetup')[0]; },
    network, requestQr: bridge.getDesktopOnlineQr,
    changeQrZone(value) { qrZone = value; },
    holdNextBrowserQr() { holdBrowserQr = true; },
    finishOldBrowserQr(isUnauthorized) {
      assert.ok(resolveBrowserQr && rejectBrowserQr, 'Expected an in-flight browser QR refresh');
      if (isUnauthorized) rejectBrowserQr({ response: { status: 401 } });
      else resolveBrowserQr({ data: { ...qr(), qr_token: 'stale-qr', pharmacy_name: 'Previous Pharmacy', pharmacy_id: 2, pharmacy_timezone: 'Australia/Perth' } });
    },
    async removeBrowserKiosk() {
      const [settings] = nodes(tree, 'IconButton');
      assert.ok(settings);
      await settings.onClick(); await flush();
      await click(/^Remove Browser Kiosk$/);
    },
    changeDesktopZone(value, installation = 'synthetic-a') { desktopZone = value; desktopInstallation = installation; },
    disconnectServer() { serverReachable = false; },
    hangServer() { serverPending = true; },
    get cachedQrToken() { return nodes(tree, 'QRCodeSVG')[0]?.value; },
    get text() { return text(tree); },
    get disconnectDisabled() { return button(/^Disconnect Device$/).disabled; },
    advance(seconds) { now += seconds * 1000; timers?.tick(seconds * 1000); },
    async enter(identifier = 'casey@example.test') {
      const field = nodes(tree, 'TextField').find((props) => /Staff Email or ID/i.test(props.placeholder || ''));
      assert.ok(field, 'Missing staff identifier input');
      field.onChange({ target: { value: identifier } }); await flush();
      for (const digit of '1357') await click(new RegExp(`^${digit}$`));
    },
    async setup() {
      const identifier = nodes(tree, 'TextField').find((props) => /Staff Email or ID/i.test(props.placeholder || ''));
      assert.ok(identifier); identifier.onChange({ target: { value: 'casey@example.test' } }); await flush();
      await click(/^Reset PIN$/i);
      for (const [label, value] of [[/6-Digit Verification Code/i, '123456'], [/^New PIN/i, '2468'], [/^Confirm PIN/i, '2468']]) {
        const field = nodes(tree, 'TextField').find((props) => label.test(props.label || ''));
        assert.ok(field, `Missing setup field ${label}`);
        field.onChange({ target: { value } }); await flush();
      }
    },
    setupValues() {
      return nodes(tree, 'TextField').filter((props) => /Verification Code|New PIN|Confirm PIN/i.test(props.label || ''))
        .map((props) => props.value);
    },
    async submitSetup() { await click(/(?:Set|Create|Save).*PIN.*Clock|Confirm.*Setup/i); },
    async submit() { await click(desktop ? /^Confirm (Clock In|Clock Out|Start Break|End Break)$/i : /^Confirm Clock In \/ Out$/i); },
    async submitWithoutWaiting() { return clickWithoutWaiting(/^Confirm (Clock In|Clock Out|Start Break|End Break)$/i); },
    async confirmWithoutWaiting() {
      return clickWithoutWaiting(/^(confirm(?: clock (?:in|out))?|clock (?:in|out)(?: now)?|yes(?:,? clock (?:in|out))?)$/i, dialog());
    },
    async choose(action) { await click(new RegExp(`^${action.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')); },
    async confirm() { await click(/^(confirm(?: clock (?:in|out))?|clock (?:in|out)(?: now)?|yes(?:,? clock (?:in|out))?)$/i, dialog()); },
    async cancel() { await click(/^cancel$|^no$|keep/i, dialog()); },
    async openSettings() {
      const [settings] = nodes(tree, 'IconButton');
      assert.ok(settings, 'Kiosk settings control');
      await settings.onClick(); await flush();
      const field = nodes(tree, 'TextField').find((props) => props.label === 'Dashboard PIN');
      assert.ok(field, 'Manager access requires dashboard PIN');
      field.onChange({ target: { value: '135790' } }); await flush();
      await click(/^Unlock settings$/);
    },
    async sync() {
      await click(/^Sync Now$/);
      const activeDialog = nodes(tree, 'Dialog').find((props) => /Kiosk terminal settings/.test(text(props.children)));
      assert.ok(activeDialog);
      const [feedback] = nodes(activeDialog.children, 'Alert');
      const queue = nodes(activeDialog.children, 'Typography').find((props) => props.role === 'status');
      assert.ok(feedback, 'sync receipt feedback remains an alert');
      assert.ok(queue, 'attendance queue is distinct from the last sync result');
      return { level: feedback.severity, summary: text(feedback.children), queue: text(queue.children) };
    },
    async checkWaitingRecords() { await click(/^Check waiting records$/); },
  };
  await flush();
  return ui;
}

test('browser pharmacy clock preserves an omitted QR timezone and clears an explicit null', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const ui = await kiosk({ initialQrZone: 'Australia/Sydney', clockStart: '2026-12-03T13:30:00Z', timers: t.mock.timers });
  assert.match(ui.text, /Fri, 4 Dec 2026, 12:30 am AEDT/);
  ui.changeQrZone(undefined); ui.advance(30); await ui.flush();
  assert.match(ui.text, /Fri, 4 Dec 2026, 12:30 am AEDT/);
  ui.changeQrZone(null); ui.advance(30); await ui.flush();
  assert.match(ui.text, /Pharmacy time unavailable/);
  assert.doesNotMatch(ui.text, /AEDT/);
});

test('new browser pairing accepts same-site QR timezone updates even though QR has no installation id', async () => {
  const ui = await kiosk({ paired: false, initialQrZone: 'Australia/Brisbane', clockStart: '2026-12-03T13:30:00Z' });
  ui.activation.setPairingCode('123456'); await ui.flush();
  await ui.activation.handlePairWithCode(); await ui.flush();
  assert.match(ui.text, /Thu, 3 Dec 2026, 11:30 pm AEST/);
  assert.doesNotMatch(ui.text, /AEDT/);
});

for (const isUnauthorized of [false, true]) {
  test(`old browser QR ${isUnauthorized ? '401' : 'success'} cannot change a re-paired kiosk`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    const ui = await kiosk({ initialQrZone: 'Australia/Brisbane', clockStart: '2026-12-03T13:30:00Z', timers: t.mock.timers });
    ui.holdNextBrowserQr(); ui.advance(30); await ui.flush();
    await ui.removeBrowserKiosk();
    ui.activation.setPairingCode('123456'); await ui.flush();
    await ui.activation.handlePairWithCode(); await ui.flush();
    ui.finishOldBrowserQr(isUnauthorized); await ui.flush();
    assert.equal(ui.activation, undefined, 'Old request must not drop the new pairing');
    assert.equal(ui.cachedQrToken, 'qr', 'A fresh QR must not be blocked or overwritten by the old request');
    assert.match(ui.text, /AEST/);
    assert.doesNotMatch(ui.text, /Previous Pharmacy|AWST/);
  });
}

test('browser clock-out displays the received finish rather than device time or session start', async () => {
  const ui = await kiosk({ initialQrZone: 'Australia/Brisbane', reject: false,
    clockStart: '2026-12-03T14:30:00Z', pinReceipt: {
      started_at: '2026-12-03T02:00:00Z', ended_at: '2026-12-03T13:30:00Z',
    } });
  await ui.enter(); await ui.submit();
  assert.match(ui.text, /Recorded time: Thu, 3 Dec 2026, 11:30 pm AEST/);
  assert.equal(ui.calls.length, 1);
});

test('offline terminal formats the actual local capture receipt in its cached pharmacy zone and never requires a zone to record', async () => {
  for (const [zone, expected] of [
    ['Australia/Sydney', /Recorded time: Fri, 4 Dec 2026, 12:30 am AEDT/],
    [undefined, /Recorded time unavailable/],
  ]) {
    const ui = await kiosk({ desktop: true, offline: true, initialDesktopZone: zone,
      clockStart: '2026-12-03T14:30:00Z', localCapturedAt: '2026-12-03T13:30:00Z' });
    const count = ui.networkCalls.length;
    await ui.enter(); await ui.submit();
    assert.match(ui.text, expected);
    assert.equal(ui.captures.length, 1);
    assert.equal(ui.receipts.length, 1);
    assert.equal(ui.networkCalls.length, count);
  }
});

test('native successful QR refresh rereads its paired local clock metadata without an extra network request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const ui = await kiosk({ desktop: true, initialDesktopZone: 'Australia/Sydney', clockStart: '2026-12-03T13:30:00Z', timers: t.mock.timers });
  assert.match(ui.text, /Fri, 4 Dec 2026, 12:30 am AEDT/);
  ui.changeDesktopZone('Australia/Brisbane', 'another-installation');
  const count = ui.networkCalls.length;
  ui.advance(30); await ui.flush();
  assert.match(ui.text, /Fri, 4 Dec 2026, 12:30 am AEDT/);
  ui.changeDesktopZone('Australia/Brisbane');
  ui.advance(30); await ui.flush();
  assert.match(ui.text, /Thu, 3 Dec 2026, 11:31 pm AEST/);
  assert.equal(ui.networkCalls.length, count + 2);
});

test('break station renders the worker’s actual pharmacy-local start or an honest unavailable label', () => {
  const uiNames = new Proxy({}, { get: (_, name) => String(name) });
  const exports = {};
  const source = readFileSync(new URL('./KioskBreakDialog.tsx', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  }}).outputText, { exports, require(name) {
    if (name === '@chemisttasker/shared-core') return helperExports;
    if (name === '@mui/material') return uiNames;
    if (name === 'react/jsx-runtime') {
      const jsx = (type, props) => ({ type, props });
      return { jsx, jsxs: jsx };
    }
    if (name.startsWith('@mui/')) return 'Icon';
    throw Error('Unexpected break station dependency: ' + name);
  } });
  const selected = [];
  const staff = { worker_id: 7, worker_name: 'Casey', role: 'Pharmacist',
    started_at: '2026-12-03T13:30:00Z', is_on_break: false, has_pin: false };
  const props = { breakDialogOpen: true, breakActionType: 'TEA_10', activeStaffList: [staff],
    selectedStaffForBreak: null, breakConfirmPin: '', handleSelectStaffForBreak: row => selected.push(row.worker_id) };
  const local = exports.default({ ...props, pharmacyTimeZone: 'Australia/Sydney' });
  assert.match(text(local), /Clocked in at Fri, 4 Dec 2026, 12:30 am AEDT/);
  nodes(local, 'Paper').find(props => text(props.children).includes('Casey')).onClick();
  assert.deepEqual(selected, [7]);
  const unavailable = exports.default({ ...props, pharmacyTimeZone: null });
  assert.match(text(unavailable), /Clock-in time unavailable/);
  assert.doesNotMatch(text(unavailable), /AEDT/);
});

const syncReceipt = (results, deviceRevoked = false) => ({
  device_id: 'synthetic-terminal', acknowledged_through: results.length, server_time: '2026-10-28T00:00:00Z',
  device_revoked: deviceRevoked,
  results: results.map((result, i) => ({
    event_id: `synthetic-event-${i}`, device_seq: i + 1, event_hash: `synthetic-hash-${i}`,
    result, reason: 'INTERNAL SYNTHETIC RECEIPT DETAIL',
  })),
});

for (const [name, receipt, pending, severity, lines] of [
  ['clean', syncReceipt(['accepted', 'accepted']), 0, 'success', [/2 attendance events accepted by ChemistTasker/i]],
  ['review', syncReceipt(['needs_review']), 0, 'warning', [/1 attendance event needs manager review/i]],
  ['rejected', syncReceipt(['rejected']), 0, 'warning', [/1 attendance event was rejected and was not applied/i, /check the attendance records in ChemistTasker/i]],
  ['mixed and pending', syncReceipt(['accepted', 'needs_review', 'rejected', 'already_received']), 2, 'warning', [
    /1 attendance event accepted/i, /1 attendance event needs manager review/i,
    /1 attendance event was rejected and was not applied/i, /check the attendance records in ChemistTasker/i, /1 attendance event was already received/i,
    /2 attendance events still waiting to upload/i,
  ]],
  ['previously received', syncReceipt(['already_received']), 0, 'info', [/1 attendance event was already received/i, /status was not confirmed/i]],
  ['no new results', syncReceipt([]), 0, 'info', [/no new attendance results from this sync/i]],
  ['no receipt', undefined, 1, 'warning', [/sync results could not be confirmed/i, /1 attendance event still waiting to upload/i]],
  ['revocation with retained evidence', syncReceipt(['needs_review'], true), 0, 'warning', [
    /kiosk registration was revoked/i, /1 attendance event needs manager review/i,
  ]],
]) test(`kiosk reports ${name} sync receipts without treating an empty queue as applied attendance`, async () => {
  const ui = await kiosk({ desktop: true, desktopSync: () => receipt, pendingAfterSync: pending });
  await ui.openSettings();
  const { level, summary, queue } = await ui.sync();
  assert.equal(level, severity);
  for (const line of lines) assert.match(summary, line);
  if (pending === 0) assert.match(queue, /no attendance events waiting to upload/i);
  else assert.match(queue, new RegExp(`^${pending} attendance events? waiting to sync\\.$`, 'i'));
  assert.doesNotMatch(ui.text, /Attendance on this kiosk is up to date|Attendance evidence is fully uploaded|INTERNAL SYNTHETIC RECEIPT DETAIL/);
});

test('protected kiosk settings keep an unreadable first queue count distinct from empty', async () => {
  let reads = 0;
  const ui = await kiosk({ desktop: true, readPendingCount: () => {
    reads++;
    if (reads === 1) throw new Error('SYNTHETIC STORAGE DETAIL');
    return reads === 2 ? '0' : 0;
  }, desktopSync: () => assert.fail('Checking local records must never upload') });
  await ui.openSettings();
  assert.match(ui.text, /Waiting attendance records couldn’t be checked/);
  assert.doesNotMatch(ui.text, /SYNTHETIC STORAGE DETAIL|No attendance events waiting to upload/);
  assert.equal(ui.disconnectDisabled, true);
  await ui.checkWaitingRecords();
  assert.match(ui.text, /Waiting attendance records couldn’t be checked/);
  assert.equal(ui.disconnectDisabled, true, 'A malformed zero is not an empty queue');
  await ui.checkWaitingRecords();
  assert.match(ui.text, /No attendance events waiting to upload/);
  assert.equal(ui.disconnectDisabled, false);
  assert.equal(reads, 3);
});

test('unpaired browser kiosk requests a code bound to WEB_ONLINE from its real page handler', async () => {
  const ui = await kiosk({ paired: false });
  assert.ok(ui.activation);
  ui.activation.setActivationPharmacyId('17');
  ui.activation.setActivationDeviceName('Synthetic browser terminal');
  await ui.flush();
  await ui.activation.handleRequestPairingNotification();
  await ui.flush();
  assert.deepEqual(ui.pairingCalls, [{ pharmacy_id: 17, device_name: 'Synthetic browser terminal', client_kind: 'WEB_ONLINE' }]);
  assert.deepEqual(structuredClone(ui.activation.requestNotificationFeedback), {
    severity: 'info', text: 'Check the signed-in dashboard or mobile app for the pairing code.',
  });
});

for (const [status, severity, text] of [
  ['FAILED', 'warning', "We couldn't send the email. You can still use the pairing code shown here."],
  ['ACCEPTED', 'info', 'Check your registered email for the pairing code, or use the code shown here.'],
  [undefined, 'info', 'Your pairing code is ready. Use the code shown here.'],
]) test(`web kiosk reports ${status ?? 'legacy response'} honestly without discarding the usable code`, async () => {
  const ui = await kiosk({ paired: false, pairingReply: {
    pairing_code: '123456', email_delivery: status, message: 'Old transport claimed an owner phone notification',
  } });
  ui.activation.setActivationPharmacyId('17');
  await ui.flush();
  await ui.activation.handleRequestPairingNotification();
  await ui.flush();
  assert.deepEqual(structuredClone(ui.activation.requestNotificationFeedback), { severity, text });
  assert.equal(ui.activation.pairingCode, '123456');
  assert.equal(ui.pairingCalls.length, 1);
  assert.equal(ui.pairingCalls[0].client_kind, 'WEB_ONLINE');
});

test('unpaired native kiosk uses secure setup without exposing the browser activation flow', async () => {
  const ui = await kiosk({ paired: false, desktop: true });
  assert.ok(ui.nativeSetup);
  assert.equal(ui.activation, undefined);
  assert.equal(ui.pairingCalls.length, 0);
});

for (const [lastAction, wording] of [['CLOCK_IN', 'You just clocked in. Clock out now?'], ['CLOCK_OUT', 'You just clocked out. Clock in now?']]) {
  test(`web kiosk ${lastAction}: 409 prompts and explicit confirm resubmits the same request`, async () => {
    const ui = await kiosk({ lastAction });
    await ui.enter(); await ui.submit();
    assert.equal(ui.calls.length, 1, 'Opening a prompt must not auto-confirm');
    assert.ok(text(ui.dialog()).includes(wording));
    const first = ui.calls[0];
    assert.notEqual(first.body.confirm_opposite, true);
    assert.ok(first.body.request_id);
    await ui.confirm();
    assert.equal(ui.calls.length, 2);
    assert.equal(ui.calls[1].body.confirm_opposite, true);
    assert.equal(ui.calls[1].body.request_id, first.body.request_id, 'Confirmation must reuse the uncommitted request ID');
    assert.equal(ui.calls[1].body.expected_action, lastAction === 'CLOCK_IN' ? 'CLOCK_OUT' : 'CLOCK_IN', 'Confirmation must echo the prompted action');
    assert.equal(ui.calls[1].body.observed_session_id, 41, 'Confirmation must echo the session the prompt was computed from');
    assert.equal(ui.calls[1].body.identifier, first.body.identifier);
    assert.equal(ui.calls[1].body.pin, first.body.pin);
    assert.equal(ui.calls[1].config.headers['X-Device-Token'], 'device-token');
  });

  test(`web kiosk ${lastAction}: cancelling does not send a second clock request`, async () => {
    const ui = await kiosk({ lastAction });
    await ui.enter(); await ui.submit();
    ui.dialog(); await ui.cancel();
    assert.equal(ui.calls.length, 1);
    assert.doesNotMatch(ui.text, /Clocked (In|Out) Successfully/);
  });
}

test('desktop kiosk asks locally before capturing an opposite action at +30 seconds', async () => {
  const ui = await kiosk({ desktop: true });
  await ui.enter(); await ui.submit();
  assert.equal(ui.captures.length, 1);
  ui.advance(30);
  await ui.choose('Clock Out'); await ui.enter(); await ui.submit();
  assert.equal(ui.captures.length, 1, 'A local prompt must precede signed evidence capture');
  assert.match(text(ui.dialog()), /You just clocked in\. Clock out now\?/);
  await ui.confirm();
  assert.equal(ui.captures.length, 2);
  assert.equal(ui.captures[1].action, 'CLOCK_OUT');
  assert.equal(ui.captures[1].identifier, 'casey@example.test');
  assert.equal(ui.captures[1].pin, '1357');
  assert.ok(ui.captures[1].requestId);
  assert.equal(ui.calls.length, 0, 'Native clocking must keep its local signed-evidence path');
});

test('desktop kiosk also prompts before clock-in just after clock-out', async () => {
  const ui = await kiosk({ desktop: true });
  await ui.choose('Clock Out'); await ui.enter(); await ui.submit();
  ui.advance(30);
  await ui.choose('Clock In'); await ui.enter(); await ui.submit();
  assert.equal(ui.captures.length, 1, 'Reentry must wait for explicit confirmation');
  assert.match(text(ui.dialog()), /You just clocked out\. Clock in now\?/);
  await ui.confirm();
  assert.equal(ui.captures.length, 2);
  assert.equal(ui.captures[1].action, 'CLOCK_IN');
});

test('desktop kiosk cancel leaves the local evidence count unchanged', async () => {
  const ui = await kiosk({ desktop: true });
  await ui.enter(); await ui.submit(); ui.advance(30);
  await ui.choose('Clock Out'); await ui.enter(); await ui.submit();
  await ui.cancel();
  assert.equal(ui.captures.length, 1);
});

test('desktop kiosk acts normally at +61 seconds', async () => {
  const ui = await kiosk({ desktop: true });
  await ui.enter(); await ui.submit(); ui.advance(61);
  await ui.choose('Clock Out'); await ui.enter(); await ui.submit();
  assert.equal(ui.captures.length, 2);
  assert.equal(ui.captures[1].action, 'CLOCK_OUT');
  assert.doesNotMatch(ui.text, /You just clocked/);
});

test('desktop kiosk recent action is scoped to the worker identifier', async () => {
  const ui = await kiosk({ desktop: true });
  await ui.enter(); await ui.submit(); ui.advance(10);
  await ui.choose('Clock Out'); await ui.enter('another@example.test'); await ui.submit();
  assert.equal(ui.captures.length, 2);
  assert.equal(ui.captures[1].identifier, 'another@example.test');
  assert.doesNotMatch(ui.text, /You just clocked/);
});

test('desktop kiosk break capture keeps the last clock action for the 60 s prompt', async () => {
  const ui = await kiosk({ desktop: true });
  await ui.enter(); await ui.submit(); ui.advance(10);
  await ui.choose('Paid break (10 min)'); await ui.enter(); await ui.submit(); ui.advance(10);
  await ui.choose('End Break'); await ui.enter(); await ui.submit(); ui.advance(10);
  assert.deepEqual(ui.captures.map((row) => row.action), ['CLOCK_IN', 'BREAK_START', 'BREAK_END']);
  assert.equal(ui.captures[1].breakKind, 'PAID');
  await ui.choose('Clock Out'); await ui.enter(); await ui.submit();
  assert.equal(ui.captures.length, 3, 'Breaks must not erase the recent clock-in');
  assert.match(text(ui.dialog()), /You just clocked in\. Clock out now\?/);
});

test('desktop kiosk matches the recent action across identifier case and spacing', async () => {
  const ui = await kiosk({ desktop: true });
  await ui.enter(); await ui.submit(); ui.advance(30);
  await ui.choose('Clock Out'); await ui.enter('  CASEY@Example.TEST '); await ui.submit();
  assert.equal(ui.captures.length, 1, 'The same worker typed differently must still be asked first');
  assert.match(text(ui.dialog()), /You just clocked in\. Clock out now\?/);
});

test('desktop kiosk repeated same action keeps its action and does not ask to reverse it', async () => {
  const ui = await kiosk({ desktop: true });
  await ui.enter(); await ui.submit(); ui.advance(30);
  await ui.enter(); await ui.submit();
  assert.deepEqual(ui.captures.map((row) => row.action), ['CLOCK_IN', 'CLOCK_IN']);
  assert.doesNotMatch(ui.text, /You just clocked/);
});

for (const first of ['Clock In', 'Clock Out']) {
  test(`offline desktop ${first}: rapid opposite action asks locally before signed evidence`, async () => {
    const ui = await kiosk({ desktop: true, offline: true });
    if (first === 'Clock Out') await ui.choose(first);
    await ui.enter(); await ui.submit();
    assert.equal(ui.captures.length, 1);
    ui.advance(30);
    await ui.choose(first === 'Clock In' ? 'Clock Out' : 'Clock In');
    await ui.enter(); await ui.submit();
    assert.equal(ui.captures.length, 1, 'E13a requires a local prompt even while offline');
    assert.match(text(ui.dialog()), first === 'Clock In'
      ? /You just clocked in\. Clock out now\?/ : /You just clocked out\. Clock in now\?/);
    await ui.confirm();
    assert.equal(ui.captures.length, 2);
    assert.deepEqual(ui.captures.map((row) => row.action), first === 'Clock In' ? ['CLOCK_IN', 'CLOCK_OUT'] : ['CLOCK_OUT', 'CLOCK_IN']);
    assert.equal(ui.prepared.length, 2);
    assert.ok(ui.captures.every((row) => row.requestId && row.pin === '1357'));
    assert.notEqual(ui.captures[0].requestId, ui.captures[1].requestId);
    assert.equal(ui.calls.length, 0);
    assert.doesNotMatch(ui.text, /You just clocked/);
  });
}

test('kiosk setup 409 retains OTP and new PIN and confirms against setup, never pin-clock', async () => {
  const ui = await kiosk();
  await ui.setup(); await ui.submitSetup();
  assert.equal(ui.setupCalls.length, 1);
  assert.deepEqual(ui.setupValues(), ['123456', '2468', '2468']);
  assert.notEqual(ui.setupCalls[0].body.confirm_opposite, true);
  assert.match(text(ui.dialog()), /You just clocked out\. Clock in now\?/);
  await ui.confirm();
  assert.equal(ui.setupCalls.length, 2);
  assert.equal(ui.setupCalls[1].url, ui.setupCalls[0].url);
  assert.equal(ui.setupCalls[1].body.confirm_opposite, true);
  assert.equal(ui.setupCalls[1].body.expected_action, "CLOCK_IN");
  assert.equal(ui.setupCalls[1].body.observed_session_id, 41);
  for (const key of ['identifier', 'verification_code', 'new_pin']) {
    assert.equal(ui.setupCalls[1].body[key], ui.setupCalls[0].body[key]);
  }
  assert.equal(ui.setupCalls[1].config.headers['X-Device-Token'], 'device-token');
  assert.equal(ui.calls.length, 0, 'Setup confirmation must not call /pin-clock/');
  assert.match(ui.text, /Clock-in confirmed/i);
});

test('cancelling setup confirmation retains credentials for retry without another request', async () => {
  const ui = await kiosk();
  await ui.setup(); await ui.submitSetup(); ui.dialog(); await ui.cancel();
  assert.equal(ui.setupCalls.length, 1);
  assert.equal(ui.calls.length, 0);
  assert.deepEqual(ui.setupValues(), ['123456', '2468', '2468']);
  assert.doesNotMatch(ui.text, /Clock-in confirmed/i);
});


for (const first of ['Clock In', 'Clock Out']) {
  test('native kiosk pending server: immediate local prompt and confirmed evidence after ' + first, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    const ui = await kiosk({ desktop: true, timers: t.mock.timers });
    assert.equal(ui.network.onLine, true);
    assert.equal(ui.cachedQrToken, 'qr', 'A cached QR must not hide a server outage');
    ui.hangServer();
    // Leave an actual QR promise pending throughout every assertion, including confirmation.
    let qrSettled = false;
    void ui.requestQr().finally(() => { qrSettled = true; });
    if (first === 'Clock Out') await ui.choose(first);
    await ui.enter();
    const firstNetworkCount = ui.networkCalls.length;
    const initial = await ui.submitWithoutWaiting();
    assert.equal(ui.captures.length, 1, 'First native action must capture without waiting for the server');
    assert.equal(initial.settled, true);
    assert.equal(ui.networkCalls.length, firstNetworkCount, 'First capture must not ask QR/HTTP permission');
    assert.doesNotMatch(ui.text, /You just clocked/);
    ui.advance(30);
    await ui.flush();
    await ui.choose(first === 'Clock In' ? 'Clock Out' : 'Clock In');
    await ui.enter();
    const beforeSubmit = ui.networkCalls.length;
    const opposite = await ui.submitWithoutWaiting();
    // No timer advance or network resolution between submission and the visible prompt.
    assert.match(text(ui.dialog()), first === 'Clock In'
      ? /You just clocked in\. Clock out now\?/ : /You just clocked out\. Clock in now\?/);
    assert.equal(opposite.settled, true, 'Opening the prompt must not await QR/HTTP');
    assert.equal(ui.networkCalls.length, beforeSubmit, 'Local confirmation must not start a QR/HTTP check');
    assert.equal(ui.captures.length, 1, 'Confirmation must precede the second signed capture');
    assert.equal(ui.prepared.length, 1, 'Do not prepare the pending action before confirmation');
    const confirmed = await ui.confirmWithoutWaiting();
    assert.equal(confirmed.settled, true, 'Confirmed evidence must not await the pending server');
    assert.equal(ui.captures.length, 2);
    assert.deepEqual(ui.captures.map((row) => row.action),
      first === 'Clock In' ? ['CLOCK_IN', 'CLOCK_OUT'] : ['CLOCK_OUT', 'CLOCK_IN']);
    assert.equal(ui.prepared.length, 2);
    assert.ok(ui.captures.every((row) => row.requestId && row.pin === '1357' && row.identifier === 'casey@example.test'));
    assert.notEqual(ui.captures[0].requestId, ui.captures[1].requestId);
    assert.deepEqual(ui.captures.map((row) => row.requestId), ui.prepared.map((row) => row.id));
    assert.deepEqual(ui.receipts.map((row) => row.requestId), ui.captures.map((row) => row.requestId));
    assert.ok(ui.receipts.every((row) => row.eventId));
    assert.equal(ui.networkCalls.length, beforeSubmit, 'Confirmed native capture must also avoid QR/HTTP');
    assert.equal(ui.calls.length, 0);
    assert.equal(qrSettled, false, 'The outage request must still be unresolved after capture');
    assert.doesNotMatch(ui.text, /You just clocked/);
  });

  test('native kiosk pending server: ' + first + ' then opposite at 61 seconds captures without a prompt', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    const ui = await kiosk({ desktop: true, timers: t.mock.timers });
    ui.hangServer();
    if (first === 'Clock Out') await ui.choose(first);
    await ui.enter();
    await ui.submitWithoutWaiting();
    assert.equal(ui.captures.length, 1);
    ui.advance(61);
    await ui.flush();
    await ui.choose(first === 'Clock In' ? 'Clock Out' : 'Clock In');
    await ui.enter();
    const beforeSubmit = ui.networkCalls.length;
    const expired = await ui.submitWithoutWaiting();
    assert.equal(expired.settled, true);
    assert.equal(ui.captures.length, 2);
    assert.equal(ui.captures[1].action, first === 'Clock In' ? 'CLOCK_OUT' : 'CLOCK_IN');
    assert.equal(ui.networkCalls.length, beforeSubmit);
    assert.doesNotMatch(ui.text, /You just clocked/);
  });

  test('native kiosk pending server: repeating ' + first + ' keeps the same action without a prompt', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    const ui = await kiosk({ desktop: true, timers: t.mock.timers });
    ui.hangServer();
    if (first === 'Clock Out') await ui.choose(first);
    await ui.enter();
    await ui.submitWithoutWaiting();
    assert.equal(ui.captures.length, 1);
    ui.advance(30);
    await ui.flush();
    await ui.enter();
    const beforeSubmit = ui.networkCalls.length;
    const repeated = await ui.submitWithoutWaiting();
    assert.equal(repeated.settled, true);
    const action = first === 'Clock In' ? 'CLOCK_IN' : 'CLOCK_OUT';
    assert.deepEqual(ui.captures.map((row) => row.action), [action, action]);
    assert.equal(ui.networkCalls.length, beforeSubmit);
    assert.doesNotMatch(ui.text, /You just clocked/);
  });
}

test('unknown desktop startup blocks browser tokens and retries the same bridge status without credentials or QR', async () => {
  const attempts = [];
  const ui = await kiosk({ desktop: true, desktopStatus: () => new Promise((resolve, reject) => attempts.push({ resolve, reject })) });
  assert.equal(attempts.length, 1);
  assert.match(ui.text, /Checking this terminal/);
  assert.equal(ui.nativeSetup, undefined);
  assert.deepEqual(ui.networkCalls, []); // Harness localStorage has a browser device token.

  attempts[0].reject('Synthetic private terminal-store detail');
  await ui.flush();
  assert.match(ui.text, /Terminal status unavailable/);
  assert.doesNotMatch(ui.text, /Synthetic private terminal-store detail|Pairing code/);
  assert.equal(ui.nativeSetup, undefined);

  const retry = ui.retryTerminalStatus();
  retry(); retry();
  await ui.flush();
  assert.equal(attempts.length, 2);
  assert.match(ui.text, /Checking this terminal/);
  assert.deepEqual(ui.networkCalls, []);

  attempts[1].resolve({ paired: 'false' }); // An unverified reply is not evidence of an unpaired installation.
  await ui.flush();
  assert.match(ui.text, /Terminal status unavailable/);
  assert.equal(ui.nativeSetup, undefined);
  ui.retryTerminalStatus()();
  attempts[2].resolve({ paired: false });
  await ui.flush();
  assert.equal(attempts.length, 3);
  assert.ok(ui.nativeSetup);
  assert.deepEqual(ui.networkCalls, []);
  assert.deepEqual(ui.pairingCalls, []);
  assert.deepEqual(ui.captures, []);
});

test('late desktop startup replies cannot apply or start scanner traffic after kiosk unmount', async () => {
  for (const settlement of ['resolve', 'reject']) {
    let attempt;
    const ui = await kiosk({ desktop: true, desktopStatus: () => new Promise((resolve, reject) => { attempt = { resolve, reject }; }) });
    assert.match(ui.text, /Checking this terminal/);
    ui.unmount();
    if (settlement === 'resolve') {
      attempt.resolve({ paired: true, pharmacy_name: 'Old terminal pharmacy', pharmacy_id: 17, installation_id: 'old' });
    } else attempt.reject('Synthetic store I/O error');
    await ui.flush();
    assert.equal(ui.lateStateWrites, 0);
    assert.deepEqual(ui.networkCalls, []);
    assert.deepEqual(ui.pairingCalls, []);
    assert.deepEqual(ui.captures, []);
  }
});

// M4-02: real native finance screens, full-module transpilation, platform boundaries only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../node_modules/typescript');

const repo = path.resolve(__dirname, '../..');
test('receipt uploads recheck session before reload and state updates', () => {
 const source=fs.readFileSync(path.join(repo,'frontend_mobile/features/parity/finance.tsx'),'utf8');
 const part=source.slice(source.indexOf('function ExpenseReceipt('),source.indexOf('function ReceiptScreen('));
 assert.equal((part.match(/await finance\.uploadReceipt\([^;]+;\s*if\(generation!==getSessionGeneration\(\)\)return;\s*await onReload\(\)/g)||[]).length,2);
 assert.equal((part.match(/if\(generation===getSessionGeneration\(\)\)setLocalError/g)||[]).length,2);
 assert.equal((part.match(/if\(generation===getSessionGeneration\(\)\)setBusy\(false\)/g)||[]).length,2);
});
const jsx = (type, props) => ({ type, props: props || {} });
const later = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
// Execute the real shared-core ApiError, including its status contract.
const { ApiError } = compile('shared-core/src/transport/errors.ts', {
  '../domains/onboarding/ahpra': { reportAhpraError: () => null },
});
const refusal = status => new ApiError('Managed invoice unavailable', status,
  { detail: 'Finance invoice not accessible' });

function compile(relative, modules) {
  const source = fs.readFileSync(path.join(repo, relative), 'utf8');
  const output = ts.transpileModule(source, { fileName: relative,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module, exports: module.exports, Date, URL, URLSearchParams, Blob, console,
    TextEncoder, Uint8Array, setTimeout, clearTimeout, process, fetch: async () => ({ blob: async () => new Blob(["receipt"]) }),
    require(name) {
      if (name === '@/components/ui' && !Object.prototype.hasOwnProperty.call(modules, name)) return { ContentState: 'ContentState' };
      if (name === 'react-native' && !Object.prototype.hasOwnProperty.call(modules, name)) return { useWindowDimensions: () => ({ width: 390, fontScale: 1 }) };
      if (name === '@/utils/authSession' && !Object.prototype.hasOwnProperty.call(modules, name)) return { getSessionGeneration: () => 0 };
      if (name === '@/components/security/GuardedModal' && !Object.prototype.hasOwnProperty.call(modules, name)) return { GuardedModal: 'Modal', GuardedDatePickerInput: 'GuardedDatePickerInput' };
      if (name === 'lucide-react-native' && !Object.prototype.hasOwnProperty.call(modules, name)) return new Proxy({}, { get: (_, key) => String(key) });
      if (name === './utils' && Object.prototype.hasOwnProperty.call(modules, name)) return { dateFromIso: value => value ? new Date(...value.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0))) : undefined, isoDate: date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`, ...modules[name] };
      if (!Object.prototype.hasOwnProperty.call(modules, name)) {
        throw Error('Unmocked finance import: ' + name + ' from ' + relative);
      }
      return modules[name];
    },
  }, { filename: relative });
  return module.exports;
}

function createHooks() {
  const fibers = new Map(), pendingEffects = [];
  let active, cursor = 0;
  const equal = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
  const react = {
    useState(initial) {
      const id = cursor++, slots = active.slots;
      if (!(id in slots)) slots[id] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[id].value, update => {
        slots[id].value = typeof update === 'function' ? update(slots[id].value) : update;
      }];
    },
    useRef(value) {
      const id = cursor++, slots = active.slots;
      if (!(id in slots)) slots[id] = { current: value };
      return slots[id];
    },
    useMemo(fn, deps) {
      const id = cursor++, slots = active.slots;
      if (!(id in slots) || !equal(slots[id].deps, deps)) slots[id] = { value: fn(), deps };
      return slots[id].value;
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useSyncExternalStore(subscribe, read) {
      const [, notify] = react.useState(0);
      react.useEffect(() => subscribe(() => notify(value => value + 1)), [subscribe]);
      return read();
    },
    useEffect(effect, deps) {
      const id = cursor++, fiber = active, prior = fiber.effects.get(id);
      if (!prior || !equal(prior.deps, deps)) {
        pendingEffects.push(() => {
          prior?.cleanup?.();
          fiber.effects.set(id, { deps, cleanup: effect() });
        });
      }
    },
  };
  react.default = react;
  function flatten(node, key = 'root', result = []) {
    if (Array.isArray(node)) node.forEach((child, i) => flatten(child, key + '.' + i, result));
    else if (node && typeof node === 'object') {
      if (typeof node.type === 'function') {
        const fiberKey = key + ':' + node.type.name + ':' + String(node.props.key ?? '');
        if (!fibers.has(fiberKey)) fibers.set(fiberKey, { slots: [], effects: new Map() });
        const last = active, lastCursor = cursor;
        active = fibers.get(fiberKey); cursor = 0;
        const child = node.type(node.props);
        active = last; cursor = lastCursor;
        flatten(child, fiberKey, result);
      } else {
        result.push(node);
        flatten(node.props?.children, key + '.children', result);
      }
    }
    return result;
  }
  function render(component, props) {
    return flatten(jsx(component, props));
  }
  async function flush() {
    while (pendingEffects.length) pendingEffects.shift()();
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }
  async function settled(component, props) {
    for (let i = 0; i < 5; i++) { render(component, props); await flush(); }
    return render(component, props);
  }
  function unmount() {
    for (const f of fibers.values()) for (const e of f.effects.values()) e.cleanup?.();
    fibers.clear(); pendingEffects.length = 0;
  }
  return { react, render, flush, settled, unmount };
}
const text = node => typeof node === 'string' || typeof node === 'number'
  ? String(node) : Array.isArray(node) ? node.map(text).join(' ')
  : node && typeof node === 'object' ? text(node.props?.children) : '';
const button = (nodes, label) => nodes.find(node =>
  node.type === 'Button' && text(node).trim() === label);

function invoiceScreen(config = {}) {
  const h = createHooks(), calls = [], navigated = [];
  const state = { id: '48', userId: 701, role: 'pharmacist' };
  const router = { replace: destination => navigated.push(destination),
    back() {} };
  const core = {
    finance: {
      invoice: async id => { calls.push(['managed', id, state.userId]); return config.managed?.(id, state.userId); },
      receivedInvoice: async id => { calls.push(['received', id, state.userId]); return config.managed?.(id, state.userId); },
    },
    getInvoiceDetail: async id => {
      calls.push(['legacy', id, state.userId]);
      return config.legacy?.(id, state.userId) || { id, line_items: [], status: 'draft' };
    },
    reportInvoiceIssue: async () => {}, sendInvoiceEmail: async () => {},
    updateInvoice: async () => ({}),
  };
  const module = compile('frontend_mobile/roles/shared/invoices/InvoiceDetail.tsx', {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { ScrollView: 'ScrollView', View: 'View',
      StyleSheet: { create: v => v } },
    'react-native-paper': {
      Button: 'Button', Card: Object.assign('Card', { Content: 'CardContent' }),
      Chip: 'Chip', Divider: 'Divider', HelperText: 'HelperText',
      IconButton: 'IconButton', Snackbar: 'Snackbar', Text: 'Text', TextInput: 'TextInput',
    },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': {
      useLocalSearchParams: () => ({ id: state.id }),
      useRouter: () => router, useSegments: () => [state.role],
    },
    '@chemisttasker/shared-core': core,
    '@/context/AuthContext': { useAuth: () => ({ user: { id: state.userId } }) },
    '@/constants/tokens': { themed: light => light, colors: { textPrimary: '#06214A', status: { amber: { bg: '#FDF0D9', fg: '#8A4B00' }, green: {}, red: {} }, tone: { violet: {} } },
      radius: { card: 20 }, space: { lg: 16, md: 12 }, font: { outfit: { semiBold: '' }, inter: { regular: '' } } },
    './shareLegacyInvoicePdf': { shareLegacyInvoicePdf: async () => {} },
  });
  const routes = new Map();
  const renderStable = () => {
    const role = state.role === 'owner' ? 'owner' : 'pharmacist';
    if (!routes.has(role)) routes.set(role, compile(`frontend_mobile/app/${role}/invoice/[id].tsx`, {
      'react/jsx-runtime': { jsx, jsxs: jsx }, react: h.react,
      '@/components/FinanceAccess': { FinanceAccess: ({ children }) => children },
      '@/roles/shared/invoices/InvoiceDetail': module,
    }).default);
    return h.settled(routes.get(role), {});
  };
  return { state, calls, navigated, render: renderStable, unmount: h.unmount, flush: h.flush };
}

test('R: mobile managed 401/403/409/500/network is never a legacy-edit fallback', async () => {
  for (const error of [refusal(401), refusal(403), refusal(409), refusal(500), new Error('Network offline')]) {
    const app = invoiceScreen({ managed: () => Promise.reject(error),
      legacy: () => ({ id: 48, status: 'draft', line_items: [] }) });
    const nodes = await app.render();
    assert.equal(app.calls.some(call => call[0] === 'legacy'), false);
    assert.deepEqual(app.navigated, []);
    assert.ok(nodes.some(node => node.type === 'Text' &&
      /unable to load invoice/i.test(text(node))), 'recoverable error must be visible');
    const alert = nodes.find(node => node.props.accessibilityRole === 'alert');
    assert.doesNotMatch(text(alert), /Finance invoice not accessible|Network offline/);
    assert.ok(button(nodes, 'Open invoices'));
    app.unmount();
  }
});

test('invalid pharmacist invoice deep link skips all reads and opens the original role list', async () => {
  const app = invoiceScreen();
  app.state.id = ['48', '49'];
  const nodes = await app.render();
  assert.deepEqual(app.calls, []);
  assert.ok(nodes.some(n => n.props.accessibilityRole === 'header' && /isn’t valid/.test(text(n))));
  assert.equal(button(nodes, 'Try again'), undefined);
  button(nodes, 'Open invoices').props.onPress();
  assert.deepEqual(app.navigated, ['/pharmacist/invoice']);
  assert.deepEqual(app.calls, []);
});

test('refused owner invoice opens the received list without a legacy lookup', async () => {
  const app = invoiceScreen({ managed: () => Promise.reject(refusal(403)) });
  app.state.role = 'owner';
  const nodes = await app.render();
  assert.equal(button(nodes, 'Open invoices').props.mode, 'contained');
  button(nodes, 'Open invoices').props.onPress();
  assert.deepEqual(app.navigated, ['/owner/invoice']);
  assert.deepEqual(app.calls, [['received', 48, 701]]);
});

test('C: mobile explicit managed 404 retains genuine legacy invoice editor, managed 200 redirects', async () => {
  const old = invoiceScreen({ managed: () => Promise.reject(refusal(404)),
    legacy: () => ({ id: 48, status: 'draft', line_items: [], reference: 'LEGACY-48' }) });
  const nodes = await old.render();
  assert.equal(old.calls.filter(c => c[0] === 'legacy').length, 1);
  assert.ok(nodes.some(node => node.type === 'Text' && /invoice #\s*48/i.test(text(node))));
  const modern = invoiceScreen({ managed: async () => ({ id: 48, number: 'MODERN-48' }) });
  await modern.render();
  assert.equal(modern.calls.some(c => c[0] === 'legacy'), false);
  assert.deepEqual(modern.navigated, ['/pharmacist/invoice?invoice=48']);
});

test('R: old managed result cannot navigate after account changes without changing invoice ID', async () => {
  const inFlight = later();
  const app = invoiceScreen({ managed: (_id, userId) =>
    userId === 701 ? inFlight.promise : Promise.reject(refusal(403)) });
  await app.render();
  app.state.userId = 702;
  await app.render();
  inFlight.resolve({ id: 48 });
  await app.flush();
  assert.deepEqual(app.navigated, []);
  assert.equal(app.calls.some(c => c[0] === 'legacy'), false);
  app.unmount();
});


test('C: both unavailable after explicit managed 404 displays failure and never opens editor', async () => {
  const app = invoiceScreen({ managed: async () => { throw refusal(404); },
    legacy: async () => { throw new ApiError('Legacy invoice missing', 404, { detail: 'Missing' }); } });
  const nodes = await app.render();
  assert.equal(app.calls.filter(call => call[0] === 'legacy').length, 1);
  assert.ok(nodes.some(n => n.type === 'Text' && /unable to load invoice/i.test(text(n))));
  assert.ok(button(nodes, 'Try again'), 'missing managed and legacy rows must allow retry');
  app.unmount();
});

test('C: received-mode identity is never exchanged for an issued invoice during account changes', async () => {
  const pending = later();
  const app = invoiceScreen({ managed: (_id, actor) =>
    actor === 701 ? pending.promise : Promise.reject(refusal(403)) });
  app.state.role = 'owner';
  await app.render();
  assert.ok(app.calls.some(([type]) => type === 'received'));
  assert.equal(app.calls.some(([type]) => type === 'managed'), false);
  app.state.userId = 702;
  await app.render();
  pending.resolve({ id: 48, number: 'OLD-RECEIVED' });
  await app.flush();
  assert.deepEqual(app.navigated, []);
  assert.equal(app.calls.some(([type]) => type === 'legacy'), false);
  app.unmount();
});

test('C: real 403 refusal preserves a visible retry and no legacy data is displayed', async () => {
  let attempts = 0;
  const app = invoiceScreen({ managed: async () => {
    attempts += 1;
    if (attempts === 1) throw refusal(403);
    return { id: 48, number: 'RETRY-48' };
  } });
  const nodes = await app.render();
  assert.ok(button(nodes, 'Try again'));
  assert.equal(app.calls.some(c => c[0] === 'legacy'), false);
  button(nodes, 'Try again').props.onPress();
  await app.render();
  assert.equal(attempts, 2);
  assert.deepEqual(app.navigated, ['/pharmacist/invoice?invoice=48']);
  app.unmount();
});

const invoice = (id, number) => ({
  id, invoice_id: id, number, version: 1, kind: 'invoice', status: 'sent',
  request_key: 'fixture-' + id, voided: false, balance: '80.00', paid: '30.00',
  payload: { customer: { name: 'ACME "Shop"' }, reference: 'M4', invoice_date: '2026-07-10',
    due_date: '2026-07-31', issuer_name: 'Worker', lines: [], super_mode: 'none' },
  calculation: { payable: '110.00', gst: '10.00', subtotal: '100.00' },
  revisions: [],
});
const expense = id => ({
  id, supplier: '=SUM(1,2)', description: 'Travel "A", room 2', incurred_on: '2026-07-10',
  paid_on: null, amount: '150.00', gst_amount: '13.64', business_use_percent: '75.00',
  gst_credit: '10.23', reference: 'M4', receipts: [],
});
const customer = () => ({
  id: 14, name: 'Customer A', legal_name: 'ACME', abn: '51824753556',
  email: 'account@example.test', payment_terms_days: 14,
  abn_checked_at: '2026-07-10T00:00:00Z',
  abn_result: { entity_name: 'ACME Group', entity_type: 'Private company',
    abn_status: 'Cancelled', abn_gst_registered: false },
});

function financeWorkspace(config = {}) {
  const h = createHooks(), state = { userId: 701, invoice: undefined, receivedMode: false, persona: 'owner', generation: 0, identityGeneration: 0 }, shares = [], files = [], calls = [], destinations = [];
  let list = [invoice(1, 'INV-1'), invoice(51, 'INV-51')];
  const listeners = new Set();
  const rotate = (generation) => {
    state.generation = generation;
    for (const listener of listeners) listener();
  };
  const realCsv = fs.existsSync(path.join(repo, 'shared-core/src/domains/finance/csv.ts'))
    ? compile('shared-core/src/domains/finance/csv.ts', {}) : new Proxy({}, {
      get: () => () => { throw Error('M4 finance CSV helper absent on base'); },
    });
  class File {
    constructor(_cache, filename) { this.name = filename; this.uri = 'file:///cache/' + filename;
      this.deleted = false; files.push(this); }
    create() {}
    async write(value) { if (config.write) await config.write(); this.bytes = typeof value === 'string'
      ? new TextEncoder().encode(value) : value; }
    delete() { this.deleted = true; }
  }
  const sharing = { isAvailableAsync: async () => true,
    shareAsync: async (uri, opts) => { shares.push({ uri, opts }); } };
  const finance = {
    customers: async () => [customer()], items: async () => [],
    invoices: async () => list, expenses: async () => [expense(1), expense(51)],
    receivedInvoices: async () => [invoice(999, 'NADIA-RECEIVED')],
    lookupAbn: async id => { calls.push(['lookup', id]); return customer(); },
    worksheet: async () => ({ start: '2026-07-01', end: '2026-09-30', basis: 'cash',
      G1: '1000.00', '1A': '100.00', '1B': '20.00', estimated_gst_net: '80.00',
      excluded_legacy_invoice_count: 4, expenses_needing_evidence: [1],
      warnings: ['DRAFT estimate'], lodgement_ready: false }),
  };
  const modal = { GuardedModal: 'Modal' };
  const native = {
    Alert: { alert() {} }, RefreshControl: 'RefreshControl',
    ScrollView: 'ScrollView', View: 'View', KeyboardAvoidingView: 'KeyboardAvoidingView',
    Platform: { OS: 'ios' },
  };
  const paper = Object.fromEntries(['Button', 'Checkbox', 'Chip', 'IconButton', 'List',
    'Searchbar', 'Surface', 'Text', 'TextInput'].map(name => [name, name]));
  paper.List = { Item: 'ListItem' }; paper.Checkbox = { Item: 'CheckboxItem' };
  paper.useTheme = () => ({ colors: { background: '#fff', onSurfaceVariant: '#444',
    error: '#a00', surfaceVariant: '#eee' } });
  const palette = { themed: light => light, colors: { textPrimary: '#000', textSecondary: '#333', surfaceBg: '#fff',
    border: '#eee', status: { red: { bg: '#fee', fg: '#c00' } } },
    font: { outfit: { medium: 'Outfit' } }, radius: { card: 12, control: 8 },
    space: { sm: 4, md: 8, lg: 16, '2xl': 32 }, touch: { min: 44 } };
  const module = compile('frontend_mobile/roles/shared/invoices/FinanceWorkspace.tsx', {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/components/security/GuardedModal': modal,
    'react-native': native, 'react-native-paper': paper,
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': {
      useRouter: () => ({ setParams() {}, replace: destination => destinations.push(destination), push: destination => destinations.push(destination) }),
      useLocalSearchParams: () => ({ invoice: state.invoice }),
    },
    'expo-file-system': { File, Paths: { cache: 'CACHE' } },
    'expo-sharing': sharing, '@chemisttasker/shared-core': {
      finance, financeStatus: row => row.status === 'sent' ? 'Sent' : row.status === 'paid' ? 'Paid' : row.status,
      financeToday: () => '2026-11-07', ...realCsv,
    },
    './FinanceInvoiceEditor': { __esModule: true, default: 'FinanceInvoiceEditor' },
    './InvoiceReminderDialog': { __esModule: true, default: 'InvoiceReminderDialog' },
    './receivedInvoicePolicy': compile('frontend_mobile/roles/shared/invoices/receivedInvoicePolicy.ts', {}),
    '@/features/parity/invoicePaymentPolicy': compile('frontend_mobile/features/parity/invoicePaymentPolicy.ts', {}),
    '@/features/parity/nativeFileBytes': { nativeFileBytes: config.bytes || (async blob => new Uint8Array(await blob.arrayBuffer())) },
    '@/constants/tokens': palette,
    '@/context/AuthContext': { useAuth: () => ({ user: state.userId == null ? null : { id: state.userId }, identityGeneration: state.identityGeneration }) },
    '@/utils/authSession': {
      getSessionGeneration: () => state.generation,
      watchSessionGeneration: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    },
    '@/components/ui/SegmentTabs': { SegmentTabs: 'SegmentTabs', tabPanelProps: () => ({}) },
    '@/components/ui/ResponsiveSegmentedButtons': {
      ResponsiveSegmentedButtons: 'ResponsiveSegmentedButtons' },
  });
  const props = () => ({ receivedMode: state.receivedMode, receivedPersona: state.persona, issuedAccessReturnTo: config.issuedAccessReturnTo });
  const render = () => h.settled(module.default, props());
  const renderNow = () => h.render(module.default, props());
  return { h, state, rotate, renderNow, files, shares, calls, destinations, finance, sharing, get list() { return list; },
    set list(value) { list = value; }, render };
}
const navigateTab = async (app, name) => {
  let nodes = await app.render();
  const tabs = nodes.find(n => n.type === 'SegmentTabs');
  assert.ok(tabs);
  tabs.props.onChange(name);
  return app.render();
};
const awaitAsyncWork = async (app, ready) => {
  for (let i = 0; i < 12 && !ready(); i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
    await app.h.flush();
  }
  assert.ok(ready(), 'pending platform action must settle');
};
const click = async (app, label) => {
  const nodes = await app.render(), action = button(nodes, label);
  assert.ok(action, 'Missing native control ' + label);
  assert.equal(action.props.disabled === true, false, label + ' must be enabled');
  await action.props.onPress(); await app.h.flush();
};

test('the issued invoice handoff waits for the authorized list and opens the matching editor', async () => {
  const app = financeWorkspace({ issuedAccessReturnTo: '/pharmacist/dashboard' });
  const waiting = later();
  app.state.invoice = '51';
  app.finance.invoices = () => waiting.promise;
  let nodes = await app.render();
  assert.equal(button(nodes, 'Edit invoice'), undefined);
  waiting.resolve(app.list);
  nodes = await app.render();
  const detail = nodes.find(node => node.type === 'Modal' && node.props.visible);
  assert.ok(detail);
  assert.match(text(detail), /INV-51/);
  assert.doesNotMatch(text(detail), /INV-1(?:\D|$)/);
  await click(app, 'Edit invoice');
  nodes = await app.render();
  const editor = nodes.find(node => node.type === 'FinanceInvoiceEditor');
  assert.equal(editor?.props.initial.id, 51);
  app.h.unmount();
});

test('issued invoice empty filters have a local reset without refetching', async () => {
  const app = financeWorkspace();
  let reads = 0;
  app.finance.invoices = async () => { reads += 1; return app.list; };
  let nodes = await app.render();
  nodes.find(node => node.type === 'Searchbar').props.onChangeText('unmatched');
  nodes.find(node => node.type === 'ResponsiveSegmentedButtons').props.onValueChange('Paid');
  nodes = await app.render();
  assert.ok(nodes.some(node => text(node) === 'No invoices match your filters'));
  assert.equal(button(nodes, 'View invoice'), undefined);
  await click(app, 'Clear filters');
  nodes = await app.render();
  assert.equal(nodes.find(node => node.type === 'Searchbar').props.value, '');
  assert.equal(nodes.find(node => node.type === 'ResponsiveSegmentedButtons').props.value, 'All');
  assert.ok(button(nodes, 'View invoice'));
  assert.equal(reads, 1);
  app.h.unmount();
});

test('an unverified issued invoice read cannot show a zero balance or offer an empty export', async () => {
  const app = financeWorkspace(), waiting = later();
  let reads = 0;
  app.finance.invoices = async () => {
    reads += 1;
    if (reads === 1) throw new ApiError('untrusted service diagnostic', 503, {});
    return waiting.promise;
  };
  const assertUnverified = nodes => {
    assert.equal(nodes.some(node => text(node) === 'Balance due'), false);
    assert.equal(nodes.some(node => text(node) === 'Create your first invoice'), false);
    assert.equal(nodes.some(node => text(node) === 'untrusted service diagnostic'), false);
    assert.equal(nodes.find(node => node.props.testID === 'invoice-create-toolbar')?.props.disabled, true);
    assert.equal(button(nodes, 'Export invoices CSV'), undefined);
  };
  let nodes = await app.render();
  assertUnverified(nodes);
  button(nodes, 'Try again').props.onPress();
  button(nodes, 'Try again').props.onPress();
  nodes = await app.render();
  assertUnverified(nodes);
  assert.equal(reads, 2);
  waiting.resolve([]);
  nodes = await app.render();
  assert.equal(nodes.some(node => text(node) === 'Balance due'), true);
  assert.equal(nodes.some(node => text(node) === 'Create your first invoice'), true);
  assert.equal(nodes.find(node => node.props.testID === 'invoice-create-toolbar')?.props.disabled, false);
  app.h.unmount();
});

test('a confirmed issued access refusal retires former rows and returns to the pharmacist dashboard', async () => {
  const app = financeWorkspace({ issuedAccessReturnTo: '/pharmacist/dashboard' });
  let nodes = await app.render();
  assert.ok(nodes.some(node => text(node) === 'INV-1'));
  await click(app, 'View invoice');
  nodes = await app.render();
  assert.ok(nodes.some(node => node.type === 'Modal' && node.props.visible));
  let reads = 0;
  app.finance.invoices = async () => { reads += 1; throw refusal(403); };
  nodes.find(node => node.props.refreshControl)?.props.refreshControl.props.onRefresh();
  nodes = await app.render();
  assert.ok(nodes.some(node => text(node) === 'Invoices aren’t available'));
  assert.ok(!nodes.some(node => text(node).includes('INV-1')));
  assert.ok(!nodes.some(node => node.type === 'Modal' && node.props.visible));
  assert.equal(button(nodes, 'View invoice'), undefined);
  assert.equal(button(nodes, 'Export invoices CSV'), undefined);
  assert.equal(button(nodes, 'Try again'), undefined);
  assert.equal(nodes.find(node => node.props.refreshControl)?.props.refreshControl.props.onRefresh, undefined);
  assert.equal(nodes.find(node => node.props.testID === 'invoice-create-toolbar')?.props.disabled, true);
  await click(app, 'Back to dashboard');
  assert.deepEqual(app.destinations, ['/pharmacist/dashboard']);
  assert.equal(reads, 1);
  app.h.unmount();
});

test('received invoice empty search can be cleared without refetching or opening a record', async () => {
  const app = financeWorkspace();
  app.state.receivedMode = true;
  let reads = 0;
  app.finance.receivedInvoices = async () => { reads += 1; return [invoice(999, 'SYNTHETIC-RECEIVED')]; };
  let nodes = await app.render();
  nodes.find(node => node.type === 'Searchbar').props.onChangeText('unmatched');
  nodes = await app.render();
  assert.ok(nodes.some(node => text(node) === 'No received invoices match your search'));
  assert.equal(button(nodes, 'Review invoice'), undefined);
  await click(app, 'Clear search');
  nodes = await app.render();
  assert.ok(button(nodes, 'Review invoice'));
  assert.deepEqual(app.calls, []);
  assert.equal(reads, 1);
  app.h.unmount();
});

test('logout unmount invalidates an in-flight private invoice PDF before another account mounts', async () => {
  const app = financeWorkspace(), pending = later();
  app.finance.pdf = () => pending.promise;
  await click(app, 'View invoice');
  const nodes = await app.render();
  button(nodes, 'Share PDF').props.onPress();
  await app.h.flush();
  app.h.unmount();
  const next = financeWorkspace();
  next.state.userId = 702;
  await next.render();
  pending.resolve(new Blob(['%PDF-1.4']));
  await app.h.flush();
  assert.equal(app.shares.length, 0);
  assert.ok(app.files.every(file => file.deleted));
  next.h.unmount();
});

test('invoice alias redirects each active persona to its canonical route with parameters', async () => {
  for (const [home, expected] of [['/owner/dashboard', '/owner/invoice'], ['/admin', '/admin/invoice'],
    ['/organization/dashboard', '/organization/invoice'], ['/pharmacist/dashboard', '/pharmacist/invoice'],
    ['/otherstaff/dashboard', '/otherstaff/invoice']]) {
    const h = createHooks(), redirects = [], user = { id: 1 }, params = { invoice: '51' };
    const router = { replace: value => redirects.push(value) };
    const page = compile('frontend_mobile/app/invoices.tsx', {
      react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
      '@/components/RootPageHeader': { RootPageHeader: 'Header' },
      '../roles/shared/invoices/InvoiceList': { default: 'InvoiceList' },
      '@/context/AuthContext': { useAuth: () => ({ user, isLoading: false }) },
      '@/utils/mobilePersona': { resolveInitialWorkspace: async () => home },
      'expo-router': { useRouter: () => router, useLocalSearchParams: () => params },
    });
    await h.settled(page.default, {});
    assert.equal(redirects.length, 1);
    assert.equal(redirects[0].pathname, expected);
    assert.equal(redirects[0].params.invoice, '51');
    h.unmount();
  }
});

test('canonical invoice screens retain received and issued persona modes', async () => {
  for (const role of ['owner', 'admin', 'organization', 'pharmacist', 'otherstaff']) {
    const h = createHooks();
    const module = compile('frontend_mobile/roles/shared/invoices/InvoiceList.tsx', {
      react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
      'react-native': { StyleSheet: { create: v => v } }, 'react-native-paper': {},
      '@/components/ui/BrandActivityIndicator': {}, 'react-native-safe-area-context': {},
      'expo-router': { useSegments: () => [role] }, '@chemisttasker/shared-core': {},
      './shareLegacyInvoicePdf': {}, './MobileInvoiceStats': {}, './FinanceWorkspace': { __esModule: true, default: 'FinanceWorkspace' },
      '@/context/AuthContext': {}, './invoiceStats': {},
      '@/constants/tokens': { themed: light => light, colors: { status: { red: {} } }, font: { outfit: {} }, radius: {}, space: {}, touch: {} },
    });
    const nodes = await h.settled(module.default, {});
    assert.equal(nodes.find(n => n.type === 'FinanceWorkspace').props.receivedMode,
      ['owner', 'admin', 'organization'].includes(role), role);
    h.unmount();
  }
});

test('legacy PDF abandons stale downloads and removes files abandoned during write', async () => {
  for (const stage of ['download', 'write', 'success']) {
    const pending = later(), files = [], shares = [];
    let live = true;
    class File {
      constructor() { this.uri = 'file:///invoice.pdf'; files.push(this); }
      create() {}
      async write() { if (stage === 'write') await pending.promise; }
      delete() { this.deleted = true; }
    }
    const helper = compile('frontend_mobile/roles/shared/invoices/shareLegacyInvoicePdf.ts', {
      'expo-file-system': { File, Paths: { cache: 'cache' } },
      'expo-sharing': { isAvailableAsync: async () => true, shareAsync: async uri => shares.push(uri) },
      '@chemisttasker/shared-core': { downloadInvoicePdf: () => stage === 'download' ? pending.promise : Promise.resolve('pdf') },
      '@/features/parity/nativeFileBytes': { nativeFileBytes: async () => new Uint8Array([37, 80, 68, 70, 45]) },
    });
    const work = helper.shareLegacyInvoicePdf(1, () => live);
    for (let i = 0; i < 8; i++) await Promise.resolve();
    if (stage !== 'success') { live = false; pending.resolve('pdf'); }
    await work;
    assert.equal(shares.length, stage === 'success' ? 1 : 0, stage);
    assert.ok(files.every(file => file.deleted), stage);
  }
});

test('account and mode switches clear finance and review while ignoring old loads and history', async () => {
  for (const change of ['account', 'mode']) {
    const app = financeWorkspace(), oldLoad = later(), newLoad = later(), history = later();
    const original = invoice(1, 'OLD-INVOICE');
    original.revisions = [{ version: 2, invoice_status: 'sent', calculation: original.calculation }];
    app.list = [original];
    let nodes = await app.render();
    assert.ok(nodes.some(n => text(n) === 'OLD-INVOICE'));
    await click(app, 'View invoice');
    nodes = await app.render();
    assert.ok(nodes.some(n => n.type === 'Modal' && n.props.visible));
    app.finance.invoiceRevision = () => history.promise;
    button(nodes, 'View').props.onPress();
    await app.h.flush();
    app.finance.invoices = () => oldLoad.promise;
    nodes = await app.render();
    const refresh = nodes.find(n => n.type === 'ScrollView' && n.props.refreshControl);
    assert.ok(refresh, 'refresh starts a second old-scope load');
    refresh.props.refreshControl.props.onRefresh();
    await app.h.flush();
    app.finance.invoices = () => newLoad.promise;
    app.finance.receivedInvoices = () => newLoad.promise;
    if (change === 'account') app.state.userId = 702;
    else app.state.receivedMode = true;
    nodes = await app.render();
    if (change === 'mode') nodes = await navigateTab(app, 'Received');
    assert.ok(change === 'mode'
      ? nodes.some(n => text(n) === 'Loading received invoices')
      : nodes.some(n => n.type === 'Spinner' && n.props.accessibilityLabel === 'Loading finance records'));
    assert.ok(nodes.filter(n => n.type === 'Modal').every(n => !n.props.visible));
    assert.ok(!nodes.some(n => text(n).includes('OLD-INVOICE')));
    newLoad.resolve([invoice(4, 'NEW-INVOICE')]);
    nodes = await app.render();
    assert.ok(nodes.some(n => text(n) === 'NEW-INVOICE'));
    oldLoad.resolve([invoice(3, 'STALE-LOAD')]);
    history.resolve({ ...invoice(1, 'STALE-HISTORY'), version: 2 });
    await app.h.flush();
    nodes = await app.render();
    assert.ok(nodes.some(n => text(n) === 'NEW-INVOICE'));
    assert.ok(nodes.filter(n => n.type === 'Modal').every(n => !n.props.visible));
    assert.ok(!nodes.some(n => /OLD-INVOICE|STALE-LOAD|STALE-HISTORY/.test(text(n))));
    app.h.unmount();
  }
});

test('C: rejected new-account load leaves no previous finance rows', async () => {
  for (const received of [false, true]) {
    const app = financeWorkspace();
    app.state.receivedMode = received;
    let nodes = await app.render();
    assert.ok(nodes.some(n => text(n) === (received ? 'NADIA-RECEIVED' : 'INV-1')));
    if (!received) {
      nodes = await navigateTab(app, 'Customers');
      assert.ok(nodes.some(n => text(n).includes('Customer A')));
    }
    const rejected = later();
    app.finance.invoices = () => rejected.promise;
    app.finance.receivedInvoices = () => rejected.promise;
    app.state.userId = 702;
    await app.render();
    rejected.reject(new Error('New account load failed'));
    nodes = await app.render();
    assert.ok(nodes.some(n => text(n).includes(received ? 'Could not load received invoices' : 'We couldn’t check your finance records')));
    assert.ok(!nodes.some(n => text(n).includes('New account load failed')));
    for (const [tab, old] of received
      ? [['Received', 'NADIA-RECEIVED']]
      : [['Invoices', 'INV-1'], ['Customers', 'Customer A']]) {
      nodes = await navigateTab(app, tab);
      assert.ok(!nodes.some(n => text(n).includes(old)), `${tab} must not show old account rows`);
    }
    app.h.unmount();
  }
});

test('received refresh retires an open confirmation and recovers from the collection only', async () => {
  const app = financeWorkspace();
  app.state.receivedMode = true;
  let reads = 0;
  app.finance.receivedInvoices = async () => {
    reads += 1;
    if (reads === 2 || reads === 3) throw Object.assign(new Error('private transport diagnostic'), { status: 503 });
    return [{ ...invoice(999, 'NADIA-RECEIVED'), version: reads > 1 ? 2 : 1, status: reads > 1 ? 'paid' : 'sent' }];
  };
  const refresh = (nodes) => nodes.find(n => n.type === 'ScrollView' && n.props.refreshControl).props.refreshControl.props.onRefresh();
  await click(app, 'Review invoice');
  await click(app, 'Approve for payment');
  let nodes = await app.render();
  assert.ok(nodes.some(n => n.type === 'Modal' && n.props.visible));
  refresh(nodes);
  nodes = await app.render();
  assert.ok(nodes.some(n => text(n) === 'Last loaded invoices'));
  assert.ok(nodes.some(n => text(n) === 'NADIA-RECEIVED'));
  assert.ok(nodes.some(n => text(n) === 'Last loaded total'));
  assert.ok(!nodes.some(n => text(n).includes('private transport diagnostic')));
  assert.ok(nodes.filter(n => n.type === 'Modal').every(n => !n.props.visible));
  assert.ok(!button(nodes, 'Review invoice'));
  assert.ok(!nodes.some(n => n.type === 'Chip' && text(n) === 'Sent'));
  assert.ok(!nodes.some(n => n.type === 'ScrollView' && n.props.refreshControl));
  nodes.find(n => n.type === 'Searchbar').props.onChangeText('nothing-matches');
  nodes = await app.render();
  assert.ok(nodes.some(n => text(n) === 'No last loaded invoices match your search'));
  await click(app, 'Clear search');
  assert.equal(reads, 2);
  await click(app, 'Reload received invoices');
  nodes = await app.render();
  assert.ok(nodes.some(n => text(n) === 'Last loaded invoices'));
  assert.ok(!button(nodes, 'Review invoice'));
  assert.equal(reads, 3);
  await click(app, 'Reload received invoices');
  nodes = await app.render();
  assert.ok(nodes.some(n => text(n) === 'Paid'));
  assert.ok(nodes.some(n => /revision\s+2/.test(text(n))));
  assert.ok(!nodes.some(n => text(n) === 'Last loaded invoices'));
  assert.ok(nodes.filter(n => n.type === 'Modal').every(n => !n.props.visible));
  await click(app, 'Review invoice');
  nodes = await app.render();
  assert.equal(button(nodes, 'Approve for payment').props.disabled, true);
  assert.equal(button(nodes, 'Mark paid').props.disabled, true);
  assert.deepEqual(app.calls, []);
  assert.equal(reads, 4);
  app.h.unmount();
});

test('explicit cold received retry keeps one truthful pending control and cannot duplicate the read', async () => {
  const app = financeWorkspace(), pending = later();
  app.state.receivedMode = true;
  let reads = 0;
  app.finance.receivedInvoices = async () => {
    if (++reads === 1) throw Object.assign(new Error('fixture outages are not user-facing'), { status: 503 });
    return pending.promise;
  };
  const retryName = 'Reload received invoices';
  let nodes = await app.render();
  assert.equal(button(nodes, retryName).props.accessibilityState.busy, false);
  assert.ok(!nodes.some(n => n.type === 'Searchbar'));
  button(nodes, retryName).props.onPress();
  nodes = await app.render();
  assert.ok(nodes.some(n => text(n) === 'Loading received invoices'));
  const pendingButton = button(nodes, retryName);
  assert.equal(pendingButton.props.accessibilityState.busy, true);
  pendingButton.props.onPress();
  assert.equal(reads, 2);
  assert.ok(!button(nodes, 'Review invoice'));
  pending.resolve([invoice(19, 'NEW-AFTER-RETRY')]);
  nodes = await app.render();
  assert.ok(!button(nodes, retryName));
  assert.ok(button(nodes, 'Review invoice'));
  assert.equal(reads, 2);
  assert.deepEqual(app.calls, []);
  app.h.unmount();
});

test('received access denial retires formerly authorized facts without a retry loop', async () => {
  for (const status of [401, 403]) {
    const app = financeWorkspace();
    app.state.receivedMode = true;
    let nodes = await app.render();
    assert.ok(button(nodes, 'Review invoice'));
    app.finance.receivedInvoices = async () => { throw Object.assign(new Error('private diagnostic'), { status }); };
    nodes.find(n => n.type === 'ScrollView' && n.props.refreshControl).props.refreshControl.props.onRefresh();
    nodes = await app.render();
    assert.ok(nodes.some(n => text(n) === 'Received invoices aren’t available to this account'));
    assert.ok(!nodes.some(n => /NADIA-RECEIVED|private diagnostic|No received invoices yet/.test(text(n))));
    assert.ok(!nodes.some(n => n.type === 'ScrollView' && n.props.refreshControl));
    assert.ok(!nodes.some(n => n.type === 'Searchbar'));
    assert.ok(!button(nodes, 'Reload received invoices'));
    assert.deepEqual(app.calls, []);
    app.h.unmount();
  }
});

test('same-account session rotation hides received rows before provider commit and rejects the delayed old read', async () => {
  const app = financeWorkspace(), delayed = later();
  app.state.receivedMode = true;
  let nodes = await app.render();
  assert.ok(button(nodes, 'Review invoice'));
  let reads = 0;
  app.finance.receivedInvoices = () => ++reads === 1 ? delayed.promise : Promise.resolve([invoice(55, 'NEW-SESSION')]);
  nodes.find(n => n.type === 'ScrollView' && n.props.refreshControl).props.refreshControl.props.onRefresh();
  app.rotate(1);
  nodes = app.renderNow();
  assert.ok(!nodes.some(n => /NADIA-RECEIVED|Last loaded invoices/.test(text(n))));
  assert.ok(nodes.some(n => text(n) === 'Loading received invoices'));
  assert.ok(nodes.some(n => n.props.accessibilityLiveRegion === 'polite' && text(n) === 'Getting the invoices this account can view.'));
  assert.ok(!nodes.some(n => n.type === 'Searchbar'));
  nodes = await app.render();
  assert.equal(reads, 1);
  delayed.resolve([invoice(4, 'OLD-LATE')]);
  nodes = await app.render();
  assert.ok(!nodes.some(n => text(n) === 'OLD-LATE'));
  app.state.identityGeneration = 1;
  nodes = await app.render();
  assert.equal(reads, 2);
  assert.ok(nodes.some(n => text(n) === 'NEW-SESSION'));
  assert.ok(!nodes.some(n => /OLD-LATE|NADIA-RECEIVED/.test(text(n))));
  assert.deepEqual(app.calls, []);
  app.h.unmount();
});

test('received persona changes hide the previous collection and do not invent a collection filter', async () => {
  const app = financeWorkspace(), next = later(), calls = [];
  app.state.receivedMode = true;
  let nodes = await app.render();
  assert.ok(button(nodes, 'Review invoice'));
  app.finance.receivedInvoices = (...args) => { calls.push(args); return next.promise; };
  app.state.persona = 'admin';
  nodes = app.renderNow();
  assert.ok(!nodes.some(n => text(n) === 'NADIA-RECEIVED'));
  await app.h.flush();
  next.resolve([invoice(19, 'NEW-PERSONA')]);
  nodes = await app.render();
  assert.deepEqual(calls, [[]]);
  assert.ok(nodes.some(n => text(n) === 'NEW-PERSONA'));
  assert.deepEqual(app.calls, []);
  app.h.unmount();
});

test('received operation continuation cannot mark a new scope busy or put an old error on a new confirmation', async () => {
  for (const outcome of ['failed', 'succeeded']) {
    const app = financeWorkspace(), oldSave = later(), newSave = later();
    app.state.receivedMode = true;
    let readCount = 0;
    app.finance.receivedInvoices = async () => {
      readCount += 1;
      return [invoice(999, app.state.persona === 'owner' ? 'OLD-OWNER' : 'NEW-ADMIN')];
    };
    app.finance.approveForPayment = (...args) => {
      app.calls.push(['synthetic approve', ...args]);
      return app.state.persona === 'owner' ? oldSave.promise : newSave.promise;
    };
    let nodes = await app.render();
    nodes.find(n => n.type === 'Searchbar').props.onChangeText('OLD-OWNER');
    await click(app, 'Review invoice');
    await click(app, 'Approve for payment');
    await click(app, 'Save');
    assert.equal(app.calls.length, 1);
    app.state.persona = 'admin';
    nodes = await app.render();
    assert.equal(readCount, 2);
    assert.equal(nodes.find(n => n.type === 'Searchbar').props.value, '');
    assert.ok(nodes.some(n => text(n) === 'NEW-ADMIN'));
    assert.ok(nodes.filter(n => n.type === 'Modal').every(n => !n.props.visible));
    await click(app, 'Review invoice');
    await click(app, 'Approve for payment');
    await click(app, 'Save');
    assert.equal(app.calls.length, 2);
    if (outcome === 'failed') oldSave.reject(new Error('Previous owner operation failed'));
    else oldSave.resolve({});
    nodes = await app.render();
    assert.equal(button(nodes, 'Save').props.disabled, true);
    assert.equal(button(nodes, 'Save').props.loading, true);
    assert.ok(!nodes.some(n => text(n).includes('Previous owner operation failed')));
    assert.equal(readCount, 2, 'old success cannot start a new finance read');
    newSave.resolve({});
    nodes = await app.render();
    assert.ok(nodes.filter(n => n.type === 'Modal').every(n => !n.props.visible));
    assert.equal(readCount, 3);
    app.h.unmount();
  }
});

test('account switch closes finance forms and invoice editor while authorization loads', async () => {
  for (const view of ['form', 'editor']) {
    const app = financeWorkspace(), next = later();
    if (view === 'form') {
      await navigateTab(app, 'Customers');
      await click(app, 'Create customer');
      assert.ok((await app.render()).some(n => n.type === 'Modal' && n.props.visible));
    } else {
      const nodes = await app.render();
      nodes.find(n => n.type === 'IconButton' && n.props.accessibilityLabel === 'Create invoice').props.onPress();
      assert.ok((await app.render()).some(n => n.type === 'FinanceInvoiceEditor'));
    }
    app.finance.invoices = () => next.promise;
    app.state.userId = 702;
    const nodes = await app.render();
    assert.ok(nodes.some(n => n.type === 'Spinner' && n.props.accessibilityLabel === 'Loading finance records'));
    assert.ok(nodes.filter(n => n.type === 'Modal').every(n => !n.props.visible));
    assert.ok(!nodes.some(n => n.type === 'FinanceInvoiceEditor'));
    next.resolve([]);
    await app.render();
    app.h.unmount();
  }
});

test('R: native finance provides CSV exports for filtered issued invoices and all-page expenses', async () => {
  const app = financeWorkspace();
  await app.render();
  await click(app, 'Export invoices CSV');
  assert.equal(app.shares.length, 1);
  assert.equal(app.shares[0].opts.mimeType, 'text/csv');
  const written = new TextDecoder('utf-8', { ignoreBOM: true }).decode(app.files[0].bytes);
  assert.ok(written.startsWith('\ufeff"Number"'));
  assert.ok(written.includes('"INV-51"'), 'page two invoice is exported');
  await awaitAsyncWork(app, () => app.files[0].deleted);
  assert.ok(app.files[0].deleted, 'temporary file is removed after share');
  await navigateTab(app, 'Expenses');
  await click(app, 'Export expenses CSV');
  const expenses = new TextDecoder('utf-8', { ignoreBOM: true }).decode(app.files[1].bytes);
  assert.ok(expenses.includes('"\'=SUM(1,2)"'), 'spreadsheet injection is escaped');
  assert.ok(expenses.includes('"Travel ""A"", room 2"'));
  await awaitAsyncWork(app, () => app.files[1].deleted);
});

test('R: native BAS worksheet export is explicitly draft and never represented as a lodgement', async () => {
  const app = financeWorkspace();
  await navigateTab(app, 'GST / BAS');
  await click(app, 'Calculate worksheet');
  await click(app, 'Export draft worksheet CSV');
  assert.equal(app.shares.length, 1);
  const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(app.files[0].bytes);
  for (const value of ['DRAFT', 'Not a complete BAS', 'cash', '1000.00', '80.00', '4']) {
    assert.ok(csv.includes(value), 'missing draft worksheet value ' + value);
  }
});

test('R: customer list shows entity name and cancelled ABN status; lookup refreshes evidence', async () => {
  const app = financeWorkspace();
  const nodes = await navigateTab(app, 'Customers');
  assert.ok(nodes.some(n => n.type === 'Text' && text(n).includes('ACME Group')));
  assert.ok(nodes.some(n => n.type === 'Text' && /cancelled/i.test(text(n))));
  await click(app, 'Check ABN');
  assert.deepEqual(app.calls, [['lookup', 14]]);
});

test('C: CSV share cancellation/failure cleans private file and leaves a retry action', async () => {
  const app = financeWorkspace();
  app.sharing.shareAsync = async () => { throw Error('Share sheet cancelled'); };
  await app.render();
  const nodes = await app.render();
  const action = button(nodes, 'Export invoices CSV');
  assert.ok(action);
  await action.props.onPress();
  await awaitAsyncWork(app, () => app.files.length === 1 && app.files[0].deleted);
  assert.equal(app.files.length, 1);
  assert.ok(app.files[0].deleted);
  const retryNodes = await app.render();
  assert.ok(retryNodes.some(n => n.type === 'Text' && /share|cancel|retry/i.test(text(n))));
});


test('R: parity native customer editor renders ABN evidence, then hides it when ABN is edited', async () => {
  const engine = createHooks();
  const state = { id: '14', status: 503 }, existing = customer(), calls = [];
  const widgets = Object.fromEntries([
    'ActionButtons', 'ChoiceChips', 'DataRow', 'EmptyState', 'Field',
    'InfoNote', 'MetricGrid', 'ParityPage', 'Section',
  ].map(name => [name, name]));
  const module = compile('frontend_mobile/features/parity/finance.tsx', {
    '@/utils/authSession': { getSessionGeneration: () => 0 },
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 701 } }) },
    './receiptShare': { ReceiptShareSession: class {} },
    'react-native-paper': { Button: 'Button', Chip: 'Chip', IconButton: 'IconButton' },
    'expo-router': { useLocalSearchParams: () => state,
      useRouter: () => ({ push() {}, replace() {}, back() {} }) },
    'expo-image-picker': {}, 'expo-document-picker': {}, 'expo-sharing': {},
    'expo-file-system': { File: class {}, Paths: { cache: '' } },
    './nativeFileBytes': { nativeFileBytes: async () => new Uint8Array() },
    '@chemisttasker/shared-core': {
      finance: { customers: async () => [existing],
        lookupAbn: async id => { calls.push(['lookup', id]); throw new ApiError('ABR unavailable: retry later', state.status, {}); },
        saveCustomer: async data => ({ ...existing, ...data }) },
      financeStatus: row => row.status, financeToday: () => '2026-11-07',
    },
    '@/roles/shared/invoices/FinanceWorkspace': { default: 'FinanceWorkspace' },
    './ParityUI': widgets,
    './utils': { dateLabel: value => String(value), errorMessage: err => err.message,
      idempotencyKey: () => 'fixture-key', money: value => String(value),
      replaceUnderscore: value => String(value), toNumber: value => Number(value || 0) },
  });
  const render = () => engine.settled(module.FinanceParityScreen, { screen: 'customer-new' });
  let nodes = await render();
  const info = nodes.find(n => n.type === 'InfoNote' && n.props.title === 'ABR lookup evidence');
  assert.ok(info);
  assert.match(text(info), /ACME Group/);
  assert.match(text(info), /Cancelled/);
  assert.match(text(info), /GST not registered/);
  assert.match(text(info), /does not establish ownership/i);
  const abn = nodes.find(n => n.type === 'Field' && n.props.label === 'ABN');
  assert.ok(abn);
  abn.props.onChangeText('53004085616');
  nodes = await render();
  assert.equal(nodes.some(n => n.type === 'InfoNote' && n.props.title === 'ABR lookup evidence'), false);
  assert.equal(nodes.find(n => n.type === 'Field' && n.props.label === 'ABN').props.value, '53004085616');
  await button(nodes, 'Verify ABN').props.onPress();
  await engine.flush();
  nodes = await render();
  assert.match(String(nodes.find(n => n.type === 'ParityPage').props.error), /ABR unavailable/);
  assert.equal(nodes.find(n => n.type === 'Field' && n.props.label === 'ABN').props.value, '53004085616');
  assert.deepEqual(calls, [['lookup', 14]]);
  for (const status of [422, 429]) {
    state.status = status;
    await button(nodes, 'Verify ABN').props.onPress();
    await engine.flush();
    nodes = await render();
    assert.match(String(nodes.find(n => n.type === 'ParityPage').props.error), /ABR unavailable/);
    assert.equal(nodes.find(n => n.type === 'Field' && n.props.label === 'ABN').props.value, '53004085616');
  }
  assert.equal(calls.length, 3);
});


test('C: issued export uses exact header and current search, excluding received rows', async () => {
  const app = financeWorkspace();
  let nodes = await app.render();
  const search = nodes.find(n => n.type === 'Searchbar');
  assert.ok(search);
  search.props.onChangeText('INV-51');
  await app.render();
  await click(app, 'Export invoices CSV');
  const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(app.files[0].bytes);
  assert.equal(csv.split('\r\n')[0], '\ufeff"Number","Kind","Customer","Date","Due","Worker or fund payable AUD","GST AUD","Paid AUD","Balance AUD","Status"');
  assert.match(csv, /INV-51/);
  assert.doesNotMatch(csv, /INV-1"|NADIA-RECEIVED/);
});

test('C: unavailable share reports an error and permits retry', async () => {
  const app = financeWorkspace();
  app.sharing.isAvailableAsync = async () => false;
  await click(app, 'Export invoices CSV');
  await awaitAsyncWork(app, () => true);
  let nodes = await app.render();
  assert.ok(nodes.some(n => n.type === 'Text' && /sharing is unavailable/i.test(text(n))));
  assert.equal(app.files.length, 0);
  app.sharing.isAvailableAsync = async () => true;
  await click(app, 'Export invoices CSV');
  await awaitAsyncWork(app, () => app.shares.length === 1);
});

test('C: double export from same render starts one share', async () => {
  const app = financeWorkspace(), pending = later();
  app.sharing.isAvailableAsync = () => pending.promise;
  const nodes = await app.render(), action = button(nodes, 'Export invoices CSV');
  action.props.onPress(); action.props.onPress();
  pending.resolve(true);
  await awaitAsyncWork(app, () => app.shares.length === 1 && app.files[0].deleted);
  assert.equal(app.files.length, 1);
  assert.equal(app.shares.length, 1);
});

test('C: account switch while sharing availability is pending discards old export', async () => {
  const app = financeWorkspace(), pending = later();
  let checks = 0;
  app.sharing.isAvailableAsync = () => { checks++; return pending.promise; };
  const action = button(await app.render(), 'Export invoices CSV');
  action.props.onPress();
  assert.equal(checks, 1);
  app.state.userId = 702;
  await app.render();
  pending.resolve(true);
  await new Promise(resolve => setTimeout(resolve, 0));
  await app.h.flush();
  assert.equal(app.files.length, 0);
  assert.equal(app.shares.length, 0);
});


async function parityBas(worksheetCall) {
  const engine = createHooks();
  const state = { id: '14', status: 503 }, existing = customer(), calls = [];
  const widgets = Object.fromEntries([
    'ActionButtons', 'ChoiceChips', 'DataRow', 'EmptyState', 'Field',
    'InfoNote', 'MetricGrid', 'ParityPage', 'Section',
  ].map(name => [name, name]));
  const module = compile('frontend_mobile/features/parity/finance.tsx', {
    '@/utils/authSession': { getSessionGeneration: () => 0 },
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 701 } }) },
    './receiptShare': { ReceiptShareSession: class {} },
    'react-native-paper': { Button: 'Button', Chip: 'Chip', IconButton: 'IconButton' },
    'expo-router': { useLocalSearchParams: () => state,
      useRouter: () => ({ push() {}, replace() {}, back() {} }) },
    'expo-image-picker': {}, 'expo-document-picker': {}, 'expo-sharing': {},
    'expo-file-system': { File: class {}, Paths: { cache: '' } },
    './nativeFileBytes': { nativeFileBytes: async () => new Uint8Array() },
    '@chemisttasker/shared-core': {
      finance: { customers: async () => [existing],
        worksheet: worksheetCall || (async () => ({ G1: '1', '1A': '2', '1B': '3', estimated_gst_net: '4', excluded_legacy_invoice_count: 7, warnings: ['Review'] })),
        saveCustomer: async data => ({ ...existing, ...data }) },
      financeStatus: row => row.status, financeToday: () => '2026-11-07',
    },
    '@/roles/shared/invoices/FinanceWorkspace': { default: 'FinanceWorkspace' },
    './ParityUI': widgets,
    './utils': { dateLabel: value => String(value), errorMessage: err => err.message,
      idempotencyKey: () => 'fixture-key', money: value => String(value),
      replaceUnderscore: value => String(value), toNumber: value => Number(value || 0) },
  });
  const render = () => engine.settled(module.FinanceParityScreen, { screen: 'bas' });
  return { engine, render };
}

test('C: parity BAS summary displays excluded legacy count and warnings', async () => {
  const { engine, render } = await parityBas();
  let nodes = await render();
  button(nodes, 'Calculate worksheet').props.onPress();
  await engine.flush();
  nodes = await render();
  const note = nodes.find(n => n.type === 'InfoNote' && n.props.title === 'Excluded legacy invoices');
  assert.ok(note);
  assert.match(text(note), /7\s+legacy invoice/);
  assert.ok(nodes.some(n => n.type === 'DataRow' && n.props.title === 'Review'));
});


test('C: customer ABN 422, 503 and 429 leave the workspace usable for retry', async () => {
  for (const status of [422, 503, 429]) {
    const app = financeWorkspace();
    let attempts = 0;
    app.finance.lookupAbn = async () => {
      attempts++;
      if (attempts === 1) throw new ApiError('Lookup unavailable ' + status, status, {});
      return customer();
    };
    await navigateTab(app, 'Customers');
    await click(app, 'Check ABN');
    let nodes = await app.render();
    assert.ok(nodes.some(n => n.type === 'Text' && text(n).includes('Lookup unavailable ' + status)));
    assert.ok(nodes.some(n => n.type === 'Text' && text(n).includes('Customer A')));
    await click(app, 'Check ABN');
    assert.equal(attempts, 2);
    nodes = await app.render();
    assert.ok(nodes.some(n => n.type === 'Text' && text(n).includes('ACME Group')));
  }
});


for (const boundary of ['availability', 'bytes', 'write']) {
  test(`R: unmounted CSV export stops at ${boundary}`, async () => {
    const pending = later();
    const config = boundary === 'bytes' ? { bytes: () => pending.promise } :
      boundary === 'write' ? { write: () => pending.promise } : {};
    const app = financeWorkspace(config);
    if (boundary === 'availability') app.sharing.isAvailableAsync = () => pending.promise;
    const action = button(await app.render(), 'Export invoices CSV');
    const task = action.props.onPress();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    app.h.unmount();
    pending.resolve(boundary === 'availability' ? true : new Uint8Array([1]));
    await task;
    for (let i = 0; i < 10; i++) await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(app.files.filter(file => file.bytes && !file.deleted).length, 0, boundary);
    assert.equal(app.shares.length, 0, boundary);
    if (boundary === 'write') assert.ok(app.files[0].deleted, 'in-flight write is removed');
  });
}

test('R: workspace discards a worksheet calculated for an edited period or basis', async () => {
  for (const field of ['start', 'end', 'basis']) {
    const app = financeWorkspace(), pending = later();
    let calls = 0;
    app.finance.worksheet = async (...args) => { calls++; return calls === 1 ? pending.promise :
      { start: args[0], end: args[1], basis: args[2], G1:'1', '1A':'2', '1B':'3', estimated_gst_net:'4', warnings:[], excluded_legacy_invoice_count:0 }; };
    let nodes = await navigateTab(app, 'GST / BAS');
    button(nodes, 'Calculate worksheet').props.onPress();
    nodes = await app.render();
    if (field === 'basis') nodes.find(n => n.type === 'Chip' && text(n) === 'Accrual').props.onPress();
    else nodes.find(n => n.type === 'TextInput' && n.props.label.startsWith(field === 'start' ? 'Start' : 'End')).props.onChangeText('2026-10-01');
    await app.render();
    pending.resolve({ G1:'999', '1A':'2', '1B':'3', estimated_gst_net:'4', warnings:[], excluded_legacy_invoice_count:0 });
    await app.h.flush(); nodes = await app.render();
    assert.equal(!!button(nodes, 'Export draft worksheet CSV'), false, field);
    await click(app, 'Calculate worksheet');
    assert.ok(button(await app.render(), 'Export draft worksheet CSV'), field);
  }
});

test('R: parity BAS rejects results for edited period and basis and can recalculate', async () => {
  for (const field of ['start', 'end', 'basis']) {
    const pending = later(); let calls = 0;
    const result = { G1:'1', '1A':'2', '1B':'3', estimated_gst_net:'4', warnings:[], excluded_legacy_invoice_count:0 };
    const app = await parityBas(async () => ++calls === 1 ? pending.promise : result);
    let nodes = await app.render(); button(nodes, 'Calculate worksheet').props.onPress();
    nodes = await app.render();
    if (field === 'basis') nodes.find(n => n.type === 'ChoiceChips').props.onChange('accrual');
    else nodes.find(n => n.type === 'GuardedDatePickerInput' && n.props.label.startsWith(field === 'start' ? 'Start' : 'End')).props.onChange(new Date(2026, 9, 1));
    await app.render(); pending.resolve(result); await app.engine.flush(); nodes = await app.render();
    assert.equal(nodes.some(n => n.type === 'MetricGrid'), false, field);
    button(nodes, 'Calculate worksheet').props.onPress(); await app.engine.flush();
    assert.ok((await app.render()).some(n => n.type === 'MetricGrid'), field);
  }
});

test('invoice alias sends unlisted personas home', async () => {
  const h = createHooks(), redirects = [];
  const page = compile('frontend_mobile/app/invoices.tsx', {
    react: h.react, 'expo-router': { useRouter: () => ({ replace: x => redirects.push(x) }), useLocalSearchParams: () => ({}) },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 1 }, isLoading: false }) },
    '@/utils/mobilePersona': { resolveInitialWorkspace: async () => '/explorer/dashboard' },
  });
  await h.settled(page.default, {});
  assert.equal(redirects[0], '/explorer/dashboard');
  h.unmount();
});

test('CSV started during PDF retains both shares for the same user', async () => {
  const app = financeWorkspace(), pending = later();
  app.finance.pdf = () => pending.promise;
  await click(app, 'View invoice');
  button(await app.render(), 'Share PDF').props.onPress();
  await app.h.flush();
  await click(app, 'Export invoices CSV');
  pending.resolve(new Blob(['%PDF-1.4']));
  await awaitAsyncWork(app, () => app.shares.length === 2);
  assert.deepEqual(app.shares.map(s => s.opts.mimeType).sort(), ['application/pdf', 'text/csv']);
  app.h.unmount();
});

test('owner profile without a username (sign-up never sets one) still loads', () => {
  const { confirmedOwnerProfile } = compile('frontend_mobile/roles/owner/OwnerProfileReadBoundary.tsx', {
    react: {}, 'react-native': { StyleSheet: { create: x => x } }, 'react-native-safe-area-context': {}, 'expo-router': {},
    '@chemisttasker/shared-core': {}, '@/components/ui': {}, '@/context/AuthContext': {}, '@/utils/authSession': {}, 'react/jsx-runtime': {},
    '@/constants/tokens': require('./tokens-fixture.cjs'),
  });
  assert.equal(confirmedOwnerProfile({ username: null, first_name: '', last_name: '' }), true);
  assert.equal(confirmedOwnerProfile({ username: 'owner', first_name: 'A', last_name: 'B' }), true);
  assert.equal(confirmedOwnerProfile({ username: null, first_name: null, last_name: 'B' }), false);
  assert.equal(confirmedOwnerProfile({ first_name: 'A', last_name: 'B' }), false);
  assert.equal(confirmedOwnerProfile([]), false);
});

for (const role of ['owner', 'organization']) {
  test(`${role} referral shares only while mounted`, async () => {
    const pending = later(), shares = [];
    let calls = 0;
    function mount() {
      const listeners = new Set();
      const h = createHooks();
      const component = name => Object.assign(function Component(props) { return jsx(name, props); }, {
        Content: 'Content', Title: 'Title', Actions: 'Actions', Image: 'Image', Text: 'AvatarText', Item: 'Item', Icon: 'Icon',
      });
      const paper = Object.fromEntries(['Text','Avatar','List','Button','Surface','Divider','Switch','IconButton','Card','Portal','Dialog','TextInput'].map(n => [n, component(n)]));
      const core = { ...compile('shared-core/src/policy/accessPolicy.ts', {
        '../constants/capabilities': compile('shared-core/src/constants/capabilities.ts', {}),
        '../constants/roles': compile('shared-core/src/constants/roles.ts', {}),
      }),
        createFriendPillReferralService: () => ++calls === 1 ? pending.promise : Promise.resolve({ referral_code: 'NEW' }),
        getOnboarding: async () => ({ username: 'fixture', first_name: 'A', last_name: 'B' }),
        getCurrentSubscription: async () => ({}), fetchPillBalanceService: async () => ({ balance: 3, shift_post_cost: 1 }) };
      const user = role === 'owner' ? { id: 1, role: 'OWNER' }
        : { id: 1, role: 'ORG_ADMIN', organization_membership: { organization_id: 2, role: 'ORG_ADMIN' } };
      const auth = { useAuth: () => ({ user, isLoading: false, identityGeneration: 0, logout() {} }) };
      const modules = {
        react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
        'react-native': { View:'View', ScrollView:'ScrollView', StyleSheet: { create: x => x }, Alert: { alert() {} }, Share: { share: async x => shares.push(x) } },
        'react-native-paper': paper, 'react-native-safe-area-context': { SafeAreaView:'SafeAreaView' },
        'expo-router': { useRouter: () => ({}), useLocalSearchParams: () => ({}) }, 'expo-constants': { default: {} },
        '@chemisttasker/shared-core': core, '../../context/AuthContext': auth, '@/context/AuthContext': auth,
        '@/components/ui/BrandLoader': { BrandLoader:'Loader' },
        '@/components/ui': { BrandLoader: 'Loader', ContentState: 'ContentState', ScalePressable: 'ScalePressable' },
        '@/constants/tokens': require('./tokens-fixture.cjs'),
        '@/utils/authSession': {
          getSessionGeneration: () => 0,
          watchSessionGeneration: listener => { listeners.add(listener); return () => listeners.delete(listener); },
        }, '@/features/explore/webLinks': {},
        'expo-image-picker': { MediaTypeOptions: { Images: 'Images' } }, 'expo-linear-gradient': { LinearGradient:'Gradient' },
        '../../utils/apiClient': {}, '@/utils/apiClient': {}, '@/roles/shared/dashboard/ManagerHome': { orgCapabilities: () => ({}) },
        './billing': { __esModule: true, default: () => { throw Error('Referral profile must not mount billing.'); } },
        // Native lifecycle interactions run against the real panel in frontend_web/scripts/account-lifecycle.test.mjs.
        '../shared/AccountLifecyclePanel': { __esModule: true, default: 'AccountLifecyclePanel' },
        '../shared/pharmacies/RegionalEscalationPolicy': { __esModule: true, default: 'RegionalEscalationPolicy' },
      };
      if (role === 'owner') {
        modules['./OwnerProfileReadBoundary'] = compile('frontend_mobile/roles/owner/OwnerProfileReadBoundary.tsx', modules);
      }
      const page = compile(`frontend_mobile/roles/${role}/profile.tsx`, modules);
      return { h, listeners, render: () => h.settled(page.default, {}) };
    }
    const first = mount();
    const firstNodes = await first.render();
    assert.equal(firstNodes.filter(n => n.type === 'AccountLifecyclePanel').length, 1);
    const action = firstNodes.find(n => n.type === 'Card' && text(n).includes('Share a referral link'));
    assert.ok(action);
    assert.equal(first.listeners.size, 1);
    const old = action.props.onPress();
    assert.equal(calls, 1);
    first.h.unmount();
    assert.equal(first.listeners.size, 0);
    const next = mount();
    const newAction = (await next.render()).find(n => n.type === 'Card' && text(n).includes('Share a referral link'));
    await newAction.props.onPress();
    assert.equal(calls, 2);
    pending.resolve({ referral_code: 'OLD' });
    await old;
    assert.equal(shares.length, 1);
    assert.match(shares[0].url, /NEW/);
    next.h.unmount();
  });
}

test('invoice alias sends an explorer home even with an invoice workspace selected', async () => {
  const h = createHooks(), redirects = [];
  const router = { replace: x => redirects.push(x) };
  const page = compile('frontend_mobile/app/invoices.tsx', {
    react: h.react, 'expo-router': { useRouter: () => router, useLocalSearchParams: () => ({}) },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 1, role: 'EXPLORER' }, isLoading: false }) },
    '@/utils/mobilePersona': { resolveInitialWorkspace: async () => '/owner/dashboard' },
  });
  await h.settled(page.default, {});
  assert.ok(redirects.length > 0);
  assert.ok(redirects.every(path => path === '/explorer/dashboard'));
  h.unmount();
});

for (const second of ['camera', 'attach']) test(`receipt upload serializes attach and ${second} and cleans the temporary file`, async () => {
    const h = createHooks(), pending = later(), uploads = [], deleted = [];
    const widgets = Object.fromEntries(['ActionButtons','ChoiceChips','DataRow','EmptyState','Field','InfoNote','MetricGrid','ParityPage','Section'].map(n => [n,n]));
    const mod = compile('frontend_mobile/features/parity/finance.tsx', {
      '@/utils/authSession': { getSessionGeneration: () => 0, watchSessionGeneration: () => () => {} }, react: h.react, 'react/jsx-runtime': {jsx,jsxs:jsx},
      '@/context/AuthContext': {useAuth: () => ({user:{id:1},identityGeneration:0})}, './receiptShare': {ReceiptShareSession:class{}},
      'react-native-paper': {Button:'Button',Chip:'Chip',IconButton:'IconButton'},
      'expo-router': {useLocalSearchParams:()=>({id:'1'}),useRouter:()=>({})},
      'expo-image-picker': {requestCameraPermissionsAsync:async()=>({granted:true}),launchCameraAsync:async()=>({canceled:false,assets:[{uri:'file://camera'}]})},
      'expo-document-picker': {getDocumentAsync:()=>pending.promise}, 'expo-sharing':{},
      'expo-file-system': {File:class {constructor(uri){this.uri=uri} delete(){deleted.push(this.uri)}},Paths:{}},
      './nativeFileBytes': {}, '@chemisttasker/shared-core': {finance:{expenses:async()=>[expense(1)], uploadReceipt:async (...args)=>uploads.push(args)}},
      '@/roles/shared/invoices/FinanceWorkspace': {default:'FinanceWorkspace'}, './ParityUI':widgets,
      './utils': {toNumber:Number,money:String,dateLabel:String,errorMessage:e=>e.message},
    });
    const nodes = await h.settled(mod.FinanceParityScreen,{screen:'expense-receipt'});
    const attach = button(nodes,'Attach PDF or image'), camera = button(nodes,'Capture / add receipt');
    attach.props.onPress(); (second === 'camera' ? camera : attach).props.onPress();
    pending.resolve({canceled:false,assets:[{uri:'file://receipt',name:'receipt.pdf'}]});
    await new Promise(resolve=>setTimeout(resolve,0)); await h.flush();
    assert.equal(uploads.length,1,second); assert.deepEqual(deleted,['file://receipt']);
});

function expenseReceiptRoute({ id = '42', responses, role = 'OWNER' }) {
  const h = createHooks(), calls = [], routes = [];
  const router = { replace: route => routes.push(route), push: route => routes.push(route) };
  const auth = { user: { id: 31, role }, identityGeneration: 0, isLoading: false };
  const modules = {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'expo-router': { useRouter: () => router, useLocalSearchParams: () => ({ id }) },
    '@/context/AuthContext': { useAuth: () => auth },
  };
  const finance = compile('frontend_mobile/features/parity/finance.tsx', {
    ...modules,
    '@/utils/authSession': { getSessionGeneration: () => 0, watchSessionGeneration: () => () => {} },
    './receiptShare': { ReceiptShareSession: class {} },
    'react-native-paper': { Button: 'Button', Chip: 'Chip', IconButton: 'IconButton' },
    'expo-image-picker': {}, 'expo-document-picker': {}, 'expo-sharing': {}, 'expo-file-system': {},
    './nativeFileBytes': {}, '@/roles/shared/invoices/FinanceWorkspace': { default: 'FinanceWorkspace' },
    '@chemisttasker/shared-core': { finance: { expenses: () => {
      const next = responses[calls.length];
      calls.push('expenses');
      if (next && !Array.isArray(next)) return Promise.reject(next);
      return Promise.resolve(next);
    } } },
    './ParityUI': Object.fromEntries(['ActionButtons','ChoiceChips','DataRow','EmptyState','Field','InfoNote','MetricGrid','ParityPage','Section'].map(n => [n,n])),
    './utils': { toNumber: Number, money: String, dateLabel: String, errorMessage: e => e.message },
  });
  const route = compile('frontend_mobile/app/finance/expenses/[id]/receipt.tsx', {
    ...modules, '@/features/parity/finance': finance,
  });
  return { render: () => h.settled(route.default, {}), calls, routes, unmount: h.unmount };
}
const expenseState = (nodes, kind) => nodes.find(n => n.type === 'ContentState' && n.props.kind === kind);

test('expense receipt read outage is not missing and its one scoped retry recovers the exact expense', async () => {
  const entry = { ...expense(42), supplier: 'Relevant Expense' };
  const h = expenseReceiptRoute({ responses: [refusal(503), [expense(77), entry]] });
  const failed = await h.render();
  const notice = expenseState(failed, 'error');
  assert.equal(notice.props.title, 'This expense couldn’t load');
  assert.equal(expenseState(failed, 'empty'), undefined);
  assert.equal(button(failed, 'Capture / add receipt'), undefined);
  notice.props.onAction(); notice.props.onAction();
  const ready = await h.render();
  assert.equal(ready.find(n => n.type === 'DataRow').props.title, 'Relevant Expense');
  assert.ok(button(ready, 'Attach PDF or image'));
  assert.deepEqual(h.calls, ['expenses', 'expenses']);
  assert.deepEqual(h.routes, []);
  h.unmount();
});

for (const fixture of [
  { label: 'confirmed missing', responses: [[expense(77)]], kind: 'empty', path: '/finance/expenses', read: 1 },
  { label: 'access denied', responses: [refusal(403)], kind: 'forbidden', path: '/finance', read: 1 },
  { label: 'invalid reference', id: 'invalid', responses: [], kind: 'empty', path: '/finance/expenses', read: 0 },
]) test(`expense receipt ${fixture.label} offers its contextual destination without exposing records`, async () => {
  const h = expenseReceiptRoute(fixture);
  const nodes = await h.render();
  const notice = expenseState(nodes, fixture.kind);
  assert.ok(notice);
  assert.equal(nodes.find(n => n.type === 'DataRow'), undefined);
  notice.props.onAction();
  assert.deepEqual(h.routes, [fixture.path]);
  assert.equal(h.calls.length, fixture.read);
  h.unmount();
});

function invoiceEditor({ defaults, sources, initial } = {}) {
  const hooks = createHooks(), calls = { defaults: 0, sources: 0 };
  const native = { Platform: { OS: 'android' }, KeyboardAvoidingView: 'KeyboardAvoidingView',
    ScrollView: 'ScrollView', View: 'View' };
  const paper = { useTheme: () => ({ colors: {} }), Button: 'Button', Checkbox: { Item: 'Checkbox' },
    Chip: 'Chip', Divider: 'Divider', IconButton: 'IconButton', List: { Item: 'ListItem' },
    Surface: 'Surface', Text: 'Text', TextInput: 'TextInput' };
  const path = 'frontend_mobile/roles/shared/invoices/';
  const mod = compile(path + 'FinanceInvoiceEditor.tsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': native,
    'react-native-paper': paper, '@/components/security/GuardedModal': {},
    '@chemisttasker/shared-core': {
      createFinanceDraft: () => ({ issuer_name: '', lines: [] }),
      financeStatus: () => 'Draft',
      finance: {
        invoiceDefaults: async () => defaults?.(++calls.defaults) ?? {},
        internalSources: async () => sources?.(++calls.sources) ?? [],
      },
    },
    '@/features/parity/utils': { dateFromIso: () => undefined },
    '@/constants/tokens': { themed: light => light, colors: { status: { red: {} } }, font: {}, radius: {}, space: {}, touch: {} },
    './financeInvoiceDefaults': compile(path + 'financeInvoiceDefaults.ts', {}),
  });
  const props = { initial, customers: [], items: [], requestKey: 'synthetic-invoice-draft' };
  return { calls, render: () => hooks.settled(mod.default, props),
    firstPaint: async () => { const tree = hooks.render(mod.default, props); await hooks.flush(); return tree; },
    unmount: hooks.unmount };
}

const eligibleShift = { assignment_id: 8, pharmacy: { name: 'Fictional Pharmacy A' } };

test('invoice editor distinguishes loading and empty; a defaults failure cannot hide eligible shifts', async () => {
  const app = invoiceEditor({ defaults: async () => { throw Error('private defaults diagnostic'); },
    sources: async () => [eligibleShift] });
  assert.ok((await app.firstPaint()).some(node => text(node).includes('Loading accepted shifts')));
  const nodes = await app.render();
  assert.ok(button(nodes, 'Choose accepted shift'));
  assert.ok(button(nodes, 'Retry invoice details'));
  assert.ok(!nodes.some(node => text(node).includes('private defaults diagnostic')));
  assert.equal(app.calls.sources, 1);
  button(nodes, 'Retry invoice details').props.onPress();
  assert.ok(button(await app.render(), 'Choose accepted shift'));
  assert.equal(app.calls.sources, 1);
  assert.equal(app.calls.defaults, 2);
  app.unmount();

  const empty = invoiceEditor();
  assert.ok((await empty.render()).some(node => text(node).includes('No eligible accepted shifts to invoice')));
  empty.unmount();
});

test('invoice source failure hides raw transport error, preserves the draft, and retries only sources', async () => {
  const app = invoiceEditor({ defaults: async () => ({ issuer_name: 'Fictional Locum' }),
    sources: async attempt => {
      if (attempt === 1) throw Error('private transport diagnostic');
      return [eligibleShift];
    } });
  const failed = await app.render();
  assert.ok(!button(failed, 'Choose accepted shift'));
  assert.ok(!failed.some(node => text(node).includes('private transport diagnostic')));
  assert.ok(failed.some(node => node.type === 'TextInput' && node.props.value === 'Fictional Locum'));
  button(failed, 'Retry accepted shifts').props.onPress();
  const retried = await app.render();
  assert.ok(button(retried, 'Choose accepted shift'));
  assert.equal(app.calls.sources, 2);
  assert.equal(app.calls.defaults, 1);
  app.unmount();
});

test('invoice editor keeps manual fields while defaults retry and does not reload a revision', async () => {
  const replacement = later();
  const app = invoiceEditor({ defaults: async attempt => {
    if (attempt === 1) throw Error('temporary transport diagnostic');
    return replacement.promise;
  }, sources: async () => [eligibleShift] });
  const failed = await app.render();
  const issuer = failed.find(node => node.type === 'TextInput' && node.props.label === 'Business name *');
  assert.ok(issuer, 'editable issuer must be visible when defaults fail');
  issuer.props.onChangeText('Edited by worker');
  button(failed, 'Retry invoice details').props.onPress();
  assert.ok(button(await app.render(), 'Choose accepted shift'), 'pending default retry cannot hide the source picker');
  replacement.resolve({ issuer_name: 'Later defaults' });
  const resolved = await app.render();
  assert.ok(resolved.some(node => node.type === 'TextInput' && node.props.value === 'Edited by worker'));
  app.unmount();

  const revision = invoiceEditor({ initial: { number: 'INV-SYNTHETIC', version: 2, payload: { issuer_name: 'Existing', lines: [] } } });
  const nodes = await revision.render();
  assert.ok(button(nodes, 'Save revision'));
  assert.deepEqual(revision.calls, { defaults: 0, sources: 0 });
  revision.unmount();
});

function historyRoute(read) {
  const h = createHooks();
  const state = { id: '48', userId: 701, identity: 1, session: 1, role: 'PHARMACIST' };
  const calls = [], routes = [];
  const router = { replace(path) { routes.push(path); } };
  const widgets = Object.fromEntries(['DataRow', 'EmptyState', 'ParityPage', 'Section'].map(name => [name, name]));
  const screen = compile('frontend_mobile/features/parity/FinanceInvoiceHistory.tsx', {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Text: 'Text', View: 'View', StyleSheet: { create: value => value } },
    'react-native-paper': { Button: 'Button' },
    '@/components/ui/tone': { toneColors: () => ({}) },
    '@/constants/tokens': { themed: light => light, colors: {}, font: { inter: {} }, radius: {}, space: {} },
    './statusTone': compile('frontend_mobile/features/parity/statusTone.ts', {}),
    'expo-router': { useLocalSearchParams: () => ({ id: state.id }), useRouter: () => router },
    '@chemisttasker/shared-core': { finance: { invoice: id => {
      calls.push([id, state.userId]); return read(id, state.userId);
    } }, financeStatus: row => row.status },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: state.userId, role: state.role },
      identityGeneration: state.identity, isLoading: false }) },
    '@/utils/authSession': { getSessionGeneration: () => state.session, watchSessionGeneration: () => () => {} },
    './ParityUI': widgets, './utils': compile('frontend_mobile/features/parity/utils.ts', {}),
  });
  const route = compile('frontend_mobile/app/finance/invoices/[id]/history.tsx', {
    '@/features/parity/FinanceInvoiceHistory': screen,
  });
  return { ...h, state, calls, routes, open: () => h.settled(route.default, {}) };
}

test('invoice history retries the same owned invoice without a false not-found state', async () => {
  let reads = 0;
  const app = historyRoute(async id => {
    if (reads++ === 0) throw new ApiError('raw history diagnostic', 503, { detail: 'raw' });
    return { ...invoice(id, 'INV-48'), version: 2, revisions: [
      { version: 2, invoice_status: 'sent', review_status: 'NONE', created_at: '2026-11-01T08:00:00Z', calculation: { payable: '130' } },
      { version: 1, invoice_status: 'sent', review_status: 'REVISION_REQUESTED', created_at: '2026-10-01T08:00:00Z', calculation: {} },
    ] };
  });
  let nodes = await app.open();
  const page = nodes.find(n => n.type === 'ParityPage');
  assert.equal(page.props.error, 'We couldn’t check this invoice right now.');
  assert.ok(!nodes.some(n => n.type === 'EmptyState'));
  await page.props.onRetry();
  nodes = await app.open();
  assert.deepEqual(app.calls, [[48, 701], [48, 701]]);
  assert.equal(nodes.find(n => n.type === 'ParityPage').props.error, '');
  const labels = nodes.filter(n => n.type === 'Text').map(text);
  assert.ok(labels.includes('Version 2 · Current'));
  assert.ok(labels.some(label => /130\.00/.test(label)));
  assert.ok(labels.includes('Amount unavailable'));
  assert.ok(labels.includes('Sent'));
  assert.ok(labels.includes('Revision requested'));
});

test('invalid, unavailable and stale-account history never mount the wrong invoice', async () => {
  const denied = historyRoute(async () => { throw refusal(404); });
  denied.state.id = '048';
  let nodes = await denied.open();
  assert.deepEqual(denied.calls, []);
  nodes.find(n => n.type === 'EmptyState').props.onAction();
  assert.deepEqual(denied.routes, ['/finance']);
  denied.state.id = '48';
  nodes = await denied.open();
  assert.deepEqual(denied.calls, [[48, 701]]);
  assert.equal(nodes.find(n => n.type === 'EmptyState').props.title, 'Invoice unavailable');
  assert.ok(!nodes.find(n => n.type === 'ParityPage').props.onRetry);
  const held = later();
  const switched = historyRoute((id, actor) => actor === 701 ? held.promise : Promise.resolve(invoice(id, 'NEW-ACCOUNT')));
  await switched.open();
  switched.state.userId = 702;
  switched.state.session = 2;
  nodes = await switched.open();
  assert.equal(nodes.find(n => n.type === 'ParityPage').props.loading, true);
  assert.deepEqual(switched.calls, [[48, 701]]);
  switched.state.identity = 2;
  nodes = await switched.open();
  held.resolve(invoice(48, 'OLD-ACCOUNT'));
  await switched.flush();
  nodes = await switched.open();
  assert.equal(nodes.find(n => n.type === 'Section').props.title, 'NEW-ACCOUNT');
  assert.deepEqual(switched.calls, [[48, 701], [48, 702]]);
});

test('issued Finance workspace opens only the selected owned payment route without a write', async () => {
  const app = financeWorkspace();
  await click(app, 'View invoice');
  await click(app, 'Record payment');
  assert.deepEqual(app.destinations, ['/finance/invoices/1/payment']);
  assert.deepEqual(app.calls, []);
  app.h.unmount();
  const received = financeWorkspace();
  received.state.receivedMode = true;
  await click(received, 'Review invoice');
  const nodes = await received.render();
  assert.equal(button(nodes, 'Record payment'), undefined);
  assert.deepEqual(received.destinations, []);
  received.h.unmount();
});

test('a payment response must show a new matching receipt on the same owned invoice', () => {
  const { ownedInvoicePaymentId, paymentCents, confirmsInvoicePayment, isOwnedPaymentInvoice } =
    compile('frontend_mobile/features/parity/invoicePaymentPolicy.ts', {});
  for (const invalid of [undefined, ['1'], '01', '1e2', '-1', '9007199254740992']) {
    assert.equal(ownedInvoicePaymentId(invalid), null);
  }
  assert.equal(ownedInvoicePaymentId('51'), 51);
  for (const invalid of [undefined, 'NaN', '1.001', '-1', '1e2', '$100']) assert.equal(paymentCents(invalid), null);
  assert.equal(paymentCents('75.2'), 7520);
  const receipt = { id: 12, date: '2026-11-07', amount: '55.00', reference: 'Fixture' };
  const before = { ...invoice(51, 'INV-51'), payments: [receipt] };
  const input = { date: '2026-11-07', amount: '55', reference: 'Fixture' };
  const next = { ...before, payments: [receipt, { ...receipt, id: 13 }] };
  assert.equal(confirmsInvoicePayment(before, before, input), false);
  assert.equal(confirmsInvoicePayment(before, { ...next, id: 52 }, input), false);
  assert.equal(confirmsInvoicePayment(before, { ...next, payments: [receipt, { ...receipt, id: 13, reference: 'Other' }] }, input), false);
  assert.equal(confirmsInvoicePayment(before, next, input), true);
  assert.equal(isOwnedPaymentInvoice({ ...before, payments: [null] }, 51), false);
});

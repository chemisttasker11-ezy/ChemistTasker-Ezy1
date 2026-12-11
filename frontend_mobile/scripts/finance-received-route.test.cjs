const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, deferred, load, jsx } = require('./m4-notification-harness.cjs');

function mountRoute() {
  const engine = createHookScheduler();
  const scope = { user: { id: 11, role: 'OWNER' }, identityGeneration: 1, isLoading: false };
  let generation = 1;
  const reads = [];
  const routes = [];
  const slots = {
    '@/context/AuthContext': { useAuth: () => scope },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'expo-router': { useRouter: () => ({ push: path => routes.push(path), replace: path => routes.push(path) }),
      Slot: () => jsx(Screen), Redirect: props => jsx('Redirect', props) },
  };
  const ReceivedInvoices = load('features/parity/FinanceReceivedInvoices.tsx', {
    ...slots,
    react: { ...engine.react, useSyncExternalStore: (_, snapshot) => snapshot() },
    'react-native': { useWindowDimensions: () => ({ width: 320, fontScale: 1.6 }) },
    '@/utils/authSession': { getSessionGeneration: () => generation, watchSessionGeneration: () => () => {} },
    '@chemisttasker/shared-core': {
      finance: { receivedInvoices: () => { const read = deferred(); reads.push({ ...read, id: scope.user.id }); return read.promise; } },
      financeStatus: () => 'Approved for payment',
    },
    '@/components/ui': { ContentState: 'ContentState' },
    './ParityUI': { DataRow: 'DataRow', EmptyState: 'EmptyState', ParityPage: 'ParityPage', Section: 'Section' },
    './utils': { money: amount => '$' + amount },
    'lucide-react-native': { ReceiptText: 'ReceiptText' },
  }).default;
  const Screen = load('app/finance/received/index.tsx', {
    '@/features/parity/FinanceReceivedInvoices': { default: ReceivedInvoices, __esModule: true },
  }).default;
  const { FinanceAccess } = load('components/FinanceAccess.tsx', slots);
  const Layout = load('app/finance/_layout.tsx', { ...slots, '@/components/FinanceAccess': { FinanceAccess } }).default;
  return { scope, reads, routes, settle: () => engine.settle(Layout), unmount: engine.unmount,
    invalidate: () => { generation += 1; } };
}

const invoice = id => ({ id, number: 'Demo ' + id, version: 2, payload: { issuer_name: 'Demo issuer' }, calculation: { payable: '800.00' } });
const get = (nodes, type) => nodes.find(node => node.type === type)?.props;
const error = status => Object.assign(Error('Internal diagnostic'), { status });

test('received invoice list waits for success before empty; transient error has one scoped read-only retry', async () => {
  const h = mountRoute();
  let ui = await h.settle();
  assert.equal(get(ui, 'ParityPage').loading, true);
  assert.equal(get(ui, 'EmptyState'), undefined);
  h.reads[0].reject(error(503));
  ui = await h.settle();
  assert.equal(get(ui, 'ContentState').title, 'Invoices couldn’t load');
  assert.equal(get(ui, 'EmptyState'), undefined);
  get(ui, 'ContentState').onAction(); get(ui, 'ContentState').onAction();
  assert.deepEqual(h.reads.map(read => read.id), [11, 11]);
  h.reads[1].resolve([]);
  ui = await h.settle();
  get(ui, 'EmptyState').onAction();
  assert.deepEqual(h.routes, ['/finance']);
  h.unmount();
});

test('received rows keep approved status and amount but cannot open while stale or after denial', async () => {
  const h = mountRoute();
  await h.settle();
  h.reads[0].resolve([invoice(42)]);
  let ui = await h.settle();
  const row = get(ui, 'DataRow');
  assert.equal(row.status, 'Approved for payment');
  assert.equal(row.wrapText, true);
  assert.equal(row.statusBelow, true);
  assert.match(row.subtitle, /800\.00/);
  row.onPress();
  assert.deepEqual(h.routes, ['/finance/received/42']);
  get(ui, 'ParityPage').onRefresh();
  row.onPress();
  assert.equal(h.routes.length, 1);
  h.reads[1].reject(error(503));
  ui = await h.settle();
  assert.equal(get(ui, 'DataRow').title, 'Demo 42');
  assert.equal(get(ui, 'DataRow').onPress, undefined);
  row.onPress();
  assert.equal(h.routes.length, 1);
  get(ui, 'ContentState').onAction();
  h.reads[2].reject(error(403));
  ui = await h.settle();
  assert.equal(get(ui, 'DataRow'), undefined);
  assert.equal(get(ui, 'ContentState').kind, 'forbidden');
  get(ui, 'ContentState').onAction();
  assert.deepEqual(h.routes, ['/finance/received/42', '/finance']);
  h.unmount();
});

test('old invoice responses cannot repopulate a different owner or circumvent Explorer gate', async () => {
  const h = mountRoute();
  await h.settle();
  h.invalidate();
  let ui = await h.settle();
  assert.equal(get(ui, 'ParityPage').loading, true);
  assert.deepEqual(h.reads.map(read => read.id), [11]);
  h.scope.user = { id: 12, role: 'OWNER' };
  h.scope.identityGeneration = 2;
  await h.settle();
  assert.deepEqual(h.reads.map(read => read.id), [11, 12]);
  h.reads[1].resolve([invoice(57)]);
  h.reads[0].resolve([invoice(42)]);
  ui = await h.settle();
  assert.equal(get(ui, 'DataRow').title, 'Demo 57');
  h.scope.user = { id: 13, role: 'EXPLORER' };
  ui = await h.settle();
  assert.equal(get(ui, 'Redirect').href, '/explorer/dashboard');
  assert.equal(get(ui, 'DataRow'), undefined);
  assert.deepEqual(h.reads.map(read => read.id), [11, 12]);
  h.unmount();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({ type, props: props || {} });
const nodes = tree => !tree ? [] : Array.isArray(tree) ? tree.flatMap(nodes)
  : typeof tree === 'object' ? [tree, ...nodes(tree.props?.children)] : [];
const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const snapshot = active => ({ exists: true, active, status: active ? 'active' : 'inactive', staffCount: 8,
  extraSeatCount: 3, stripeSubscriptionId: 'sub_test', accountName: 'Test billing account',
  renewalPayments: [{ component: 'base', graceUntil: '2026-12-08T03:00:00Z', paymentUrl: 'https://invoice.stripe.com/i/test' }] });

function harness(platform, { read = async () => snapshot(true), checkout = async () => ({ url: 'https://checkout.stripe.com/test' }), pharmacyId } = {}) {
  const file = platform === 'web' ? './OwnerBillingPage.tsx' : '../../../../../../frontend_mobile/roles/owner/subscription-seats.tsx';
  const states = [], cleanups = [], calls = [], opened = [], alerts = [];
  let cursor = 0, generation = 1;
  const react = {
    useState(initial) { const id = cursor++; if (!(id in states)) states[id] = typeof initial === 'function' ? initial() : initial;
      return [states[id], value => { states[id] = typeof value === 'function' ? value(states[id]) : value; }]; },
    useRef(initial) { const id = cursor++; if (!(id in states)) states[id] = { current: initial }; return states[id]; },
    useEffect(effect) { const id = cursor++; if (!(id in states)) { states[id] = true; cleanups.push(effect()); } },
    useMemo(fn) { cursor++; return fn(); }, useCallback(fn) { cursor++; return fn; },
  };
  const widgets = Object.fromEntries('Alert Box Button CircularProgress IconButton Paper Stack Typography ScrollView View Text TextInput SafeAreaView HelperText Surface'.split(' ').map(name => [name, name]));
  const location = { search: '', assign: url => opened.push(url) };
  Object.defineProperty(location, 'href', { set: url => opened.push(url) });
  const modules = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': widgets,
    'react-native': { ...widgets, Alert: { alert: (...args) => alerts.push(args) }, Linking: { openURL: async url => opened.push(url) }, StyleSheet: { create: styles => styles } },
    'react-native-paper': { ...widgets, Card: Object.assign(() => {}, { Content: 'CardContent' }) },
    'react-native-safe-area-context': widgets,
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    'lucide-react': Object.fromEntries('ArrowLeft Check CreditCard Minus Plus ReceiptText RefreshCw Users'.split(' ').map(name => [name, name])),
    'react-router-dom': { useSearchParams: () => [new URLSearchParams()] },
    'expo-router': { useLocalSearchParams: () => ({}), useRouter: () => ({ replace: url => opened.push(url) }) },
    '../../../../../landing_next/shared/browser-session': { getSessionGeneration: () => generation },
    '@/utils/authSession': { getSessionGeneration: () => generation },
    '../../../../contexts/ToastContext': { useToast: () => ({ showToast: (...args) => alerts.push(args) }) },
    '../../../../components/ui/PageHeader': { default: 'PageHeader', __esModule: true },
    '../../../../components/ui/IconTile': { default: 'IconTile', __esModule: true },
    '../../../../components/ui/Pill': { Pill: 'Pill' },
    '../../../../components/dashboard/DashboardContentState': { default: 'ContentState', __esModule: true },
    './SubscriptionCancellationDialog': { default: 'SubscriptionCancellationDialog', __esModule: true },
    '@chemisttasker/shared-core': {
      getCurrentSubscription: (...args) => { calls.push(['read', ...args]); return read(...args); },
      createSubscriptionCheckout: payload => { calls.push(['checkout', payload]); return checkout(payload); },
      updateSubscriptionSeats: payload => { calls.push(['seats', payload]); return checkout(payload); },
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, { module, exports: module.exports, URLSearchParams, Date, window: { location },
    require: name => { assert.ok(name in modules, `unmocked ${name}`); return modules[name]; } });
  const render = () => { cursor = 0; return nodes(module.exports.default({ pharmacyId, totalPharmacies: 1, onBack() {} })); };
  const button = pattern => render().find(n => n.type === 'Button' && pattern.test(String(n.props.children)));
  const click = pattern => { const control = button(pattern); assert.ok(control, `button ${pattern}`); return (control.props.onClick || control.props.onPress)(); };
  render();
  return { render, click, opened, alerts, calls, switchAccount() { generation++; }, unmount() { cleanups.forEach(fn => fn?.()); } };
}

for (const platform of ['web', 'mobile']) {
  for (const cancellation of [
    { base: { scheduled: true, endsAt: '2026-12-11T03:00:00Z' } },
    { extra_seats: { scheduled: false, endsAt: null, pendingRequestKey: 'old-receipt' } },
  ]) {
    test(`${platform}: ${cancellation.base ? 'scheduled' : 'pending'} cancellation pauses seat purchases without a provider call`, async () => {
      const app = harness(platform, { read: async () => ({ ...snapshot(true), cancellation }) }); await tick();
      const control = app.render().find(node => node.type === 'Button' && /Change extra seats|Change to .*extra|Buy extra seats/.test(String(node.props.children)));
      assert.ok(control); assert.equal(control.props.disabled, true);
      // Even a stale platform event cannot bypass the handler guard.
      await (control.props.onClick || control.props.onPress)();
      assert.equal(app.calls.filter(row => row[0] === 'seats').length, 0);
      assert.match(JSON.stringify(app.render()), /Seat changes are paused/);
    });
  }
  for (const active of [true, false]) {
    test(`${platform}: ${active ? 'grace' : 'expired'} view retains the saved renewal recovery action`, async () => {
      const app = harness(platform, { read: async () => snapshot(active), pharmacyId: 13 }); await tick();
      assert.deepEqual(app.calls[0], ['read', 13]);
      app.click(/Pay renewal on the website/); await tick();
      assert.deepEqual(app.opened, ['https://invoice.stripe.com/i/test']);
      app.switchAccount(); app.click(/Pay renewal on the website/); await tick();
      assert.equal(app.opened.length, 1);
    });
  }
  for (const boundary of ['switchAccount', 'unmount']) {
    test(`${platform}: pending subscription read after ${boundary} cannot reveal the previous account's invoice`, async () => {
      let finish;
      const app = harness(platform, { read: () => new Promise(resolve => { finish = resolve; }) });
      app[boundary](); finish(snapshot(true)); await tick();
      assert.equal(app.render().filter(n => /Pay renewal/.test(String(n.props?.children))).length, 0);
    });
    test(`${platform}: late checkout after ${boundary} cannot navigate or notify`, async () => {
      let finish;
      const app = harness(platform, { read: async () => snapshot(false), checkout: () => new Promise(resolve => { finish = resolve; }), pharmacyId: 13 });
      await tick();
      if (platform === 'web') app.click(/Subscribe and save/);
      app.click(platform === 'web' ? /Continue to card payment/ : /Subscribe with card/);
      const sent = app.calls.find(row => row[0] === 'checkout')[1];
      assert.equal(sent.pharmacyId, 13);
      if (platform === 'mobile') assert.equal(sent.platform, 'mobile');
      app[boundary](); finish({ url: 'https://checkout.stripe.com/old-account' }); await tick();
      assert.equal(app.opened.length, 0); assert.equal(app.alerts.length, 0);
    });
  }
  test(`${platform}: organization checkout and success navigation preserve explicit pharmacy scope`, async () => {
    const app = harness(platform, { read: async () => snapshot(false), pharmacyId: 13 }); await tick();
    if (platform === 'web') app.click(/Subscribe and save/);
    await app.click(platform === 'web' ? /Continue to card payment/ : /Subscribe with card/); await tick();
    assert.equal(app.calls.find(row => row[0] === 'checkout')[1].pharmacyId, 13);
    assert.deepEqual(app.opened, ['https://checkout.stripe.com/test']);
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';

const { createHookScheduler } = createRequire(import.meta.url)('../../frontend_mobile/scripts/m4-notification-harness.cjs');

const root = new URL('../../', import.meta.url);
const tick = () => new Promise(setImmediate);
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const jsx = (type, props, key) => ({ type, props, key });
const nodes = (tree, kind) => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, kind))
  : [...(tree.type === kind ? [tree.props] : []), ...nodes(tree.props?.children, kind)];
function hooks() {
  const values = [], effects = [], cleanup = [];
  let cursor = 0;
  return {
    react: {
      useState(initial) { const index = cursor++; if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial; return [values[index], value => { values[index] = typeof value === 'function' ? value(values[index]) : value; }]; },
      useRef(initial) { return values[cursor++] ??= { current: initial }; },
      useCallback(fn, deps) { const index = cursor++, old = values[index]; if (!old || deps.some((value, i) => value !== old.deps[i])) values[index] = { fn, deps }; return values[index].fn; },
      useEffect(fn, deps) { const index = cursor++, old = values[index]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); }); values[index] = deps; },
    },
    render(component) { cursor = 0; const value = component(); while (effects.length) effects.shift()(); return value; },
    unmount() { cleanup.forEach(fn => fn?.()); },
  };
}
// The Expo screen renders a keyed child per session and account, so it needs the shared fiber scheduler.
function nativeHooks() {
  const engine = createHookScheduler();
  return { react: engine.react, unmount: engine.unmount,
    render(component) { const value = engine.render(component); void engine.flush(); return value; } };
}
const member = { id: 7, status: 'PENDING', role: 'ASSISTANT', employment_type: 'CASUAL', pharmacy_detail: { name: 'Test pharmacy' }, explorer_upgrade: {
  target_account_role: 'OTHER_STAFF', token: 'reviewed-version', notice: 'Upgrade requires your consent. CV and contacts are shared after connecting.', requires_consent: true,
} };
function panel(native) {
  const h = native ? nativeHooks() : hooks(), loads = [], saves = [], navigations = [], alerts = [], refreshes = [];
  let user = { id: 1, role: 'EXPLORER' };
  const core = {
    getMyMemberships: () => { const pending = deferred(); loads.push(pending); return pending.promise; },
    getPendingPharmacyAdminInvitations: async () => [],
    respondToMyMembership: (...args) => { const pending = deferred(); saves.push({ ...pending, args }); return pending.promise; },
    getMembershipErrorMessage: (err, fallback) => err.message || fallback,
    getCurrentUser: async () => { refreshes.push(user.id); return { ...user, role: 'OTHER_STAFF' }; },
  };
  const auth = { useAuth: () => ({ user, isLoading: false, identityGeneration: 1, setUser(value) { user = value; }, refreshUser: async () => { refreshes.push(user.id); user = { ...user, role: 'OTHER_STAFF' }; } }) };
  const mui = new Proxy({}, { get: (_, key) => key });
  const mocks = {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': mui,
    'lucide-react': mui, 'react-router-dom': { useNavigate: () => path => navigations.push(path) },
    'react-native': { Alert: { alert: (...args) => alerts.push(args) }, RefreshControl: 'RefreshControl', ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: value => value } },
    'react-native-paper': { ...Object.fromEntries(['Button','Card','Chip','Icon','Modal','Portal','Snackbar','Text'].map(key => [key,key])), useTheme: () => ({ colors: {} }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { usePathname: () => '/explorer/memberships', useRouter: () => ({ replace: path => navigations.push(path), push: path => navigations.push(path) }) },
    '@/utils/authSession': { getSessionGeneration: () => 1, watchSessionGeneration: () => () => {} },
    '@chemisttasker/shared-core': core,
    '../../../contexts/AuthContext': auth, '@/context/AuthContext': auth,
    '../../../utils/dashboardPath': { resolveDashboardPath: () => '/dashboard/explorer/overview' },
    '../../../contexts/AhpraContext': { useAhpra: () => ({ refresh: async () => {} }) },
    '@/context/AhpraContext': { useAhpra: () => ({ refresh: async () => {} }) },
    '@/constants/tokens': { colors: { status: { red: {}, amber: {}, green: {}, neutral: {} } }, radius: {}, space: {}, themed: light => light },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    '@/roles/shared/forms/useUnsavedChangesGuard': { useUnsavedChangesGuard() {} },
    '../../../components/ui/PageHeader': { __esModule: true, default: 'PageHeader' },
    '../../../components/ui/IconTile': { __esModule: true, default: 'IconTile' },
    '../../../components/dashboard/DashboardContentState': { __esModule: true, default: 'ContentState' },
    '../../../components/ui/Pill': { Pill: 'Pill' },
  };
  const path = native ? 'frontend_mobile/roles/shared/ManageMembershipsScreen.tsx' : 'frontend_web/src/pages/dashboard/sidebar/ManageMembershipsPage.tsx';
  const source = fs.readFileSync(new URL(path, root), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, Date, console, require(id) {
    if (!(id in mocks)) throw new Error(`Unmocked dependency ${id}`);
    return mocks[id];
  } }, { filename: path });
  const render = () => h.render(module.exports.default);
  const act = button => button[native ? 'onPress' : 'onClick']();
  const button = (label, tree = render()) => nodes(tree, 'Button').find(row => String(row.children).trim() === label);
  return { ...h, loads, saves, navigations, alerts, refreshes, render, act, button,
    switchAccount() { user = { id: 2, role: 'EXPLORER' }; render(); return render(); } };
}
for (const native of [false, true]) {
  const platform = native ? 'Expo' : 'Vite';
  test(`${platform} actual membership screen waits for explicit upgrade consent and fences rapid taps`, async () => {
    const p = panel(native); p.render(); p.loads[0].resolve([member]); await tick();
    p.act(p.button('Accept')); assert.equal(p.saves.length, 0);
    const tree = p.render(); assert.match(JSON.stringify(tree), /CV and contacts/);
    const agree = p.button('Agree, upgrade and join', tree);
    p.act(agree); p.act(agree);
    assert.equal(p.saves.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(p.saves[0].args)), [7, 'accept', { acceptUpgrade: true, consentToken: 'reviewed-version' }]);
    p.saves[0].resolve({ status: 'ACCEPTED' }); await tick();
    assert.deepEqual(p.navigations, [native ? '/otherstaff/profile' : '/dashboard/otherstaff/onboarding']);
    p.unmount();
  });
  test(`${platform} failed acceptance keeps a recoverable choice and never silently upgrades`, async () => {
    const p = panel(native); p.render(); p.loads[0].resolve([member]); await tick();
    p.act(p.button('Accept')); p.act(p.button('Agree, upgrade and join'));
    p.saves[0].reject(new Error('Connection interrupted')); await tick();
    assert.equal(p.refreshes.length, 0); assert.equal(p.navigations.length, 0);
    assert.match(native ? JSON.stringify(p.alerts) : JSON.stringify(p.render()), /Connection interrupted/);
    p.act(p.button('Agree, upgrade and join')); assert.equal(p.saves.length, 2);
    p.unmount(); p.saves[1].resolve({ status: 'ACCEPTED' }); await tick();
    assert.equal(p.navigations.length, 0);
  });
  test(`${platform} account switch clears old consent and quarantines delayed acceptance`, async () => {
    const p = panel(native); p.render(); p.loads[0].resolve([member]); await tick();
    p.act(p.button('Accept')); p.act(p.button('Agree, upgrade and join'));
    p.switchAccount(); p.loads[1].resolve([]); await tick();
    p.saves[0].resolve({ status: 'ACCEPTED' }); await tick();
    assert.equal(p.refreshes.length, 0); assert.equal(p.navigations.length, 0);
    const tree = p.render();
    assert.doesNotMatch(JSON.stringify(tree), /CV and contacts/);
    p.unmount();
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const root = new URL('../../', import.meta.url);
const tick = () => new Promise(setImmediate);
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const jsx = (type, props) => ({ type, props });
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

function panel(platform, initialUser = null) {
  const h = hooks(), loads = [], navigations = [], meta = [];
  let user = initialUser;
  const native = platform === 'Expo';
  const navigate = path => navigations.push(path);
  const router = { replace: navigate, push: navigate };
  const auth = { useAuth: () => ({ user, isLoading: false, hasCapability: () => false }) };
  const params = new URLSearchParams('token=share-token');
  const mui = new Proxy({}, { get: (_, key) => key });
  const mapPublicShift = raw => raw;
  const mocks = {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': mui,
    'react-router-dom': { Link: 'Link', useSearchParams: () => [params], useNavigate: () => navigate },
    '@/public/navigation': { Link: 'Link', useSearchParams: () => [params], useNavigate: () => navigate },
    '../contexts/AuthContext': auth, '@/context/AuthContext': auth,
    '@/context/WorkspaceContext': { useWorkspace: () => ({ isLoading: false, selectedPharmacyId: null }) },
    '@chemisttasker/shared-core': { getViewSharedShift: () => { const pending = deferred(); loads.push(pending); return pending.promise; } },
    dayjs: { __esModule: true, default: value => ({ format: () => String(value), toISOString: () => String(value) }) },
    '../layouts/AuthLayout': { __esModule: true, default: 'AuthLayout' },
    '../utils/seo': Object.fromEntries(['setCanonical', 'setJsonLd', 'setPageMeta', 'setSocialMeta', 'setRobotsMeta'].map(name => [name, (...args) => meta.push([name, ...args])])),
    './dashboard/sidebar/ShiftsBoard': { __esModule: true, default: 'ShiftsBoard' },
    '../utils/dashboardPath': { resolveDashboardPath: (_role, path) => `/dashboard/pharmacist/${path}`, resolveUserHomePath: () => '/dashboard/pharmacist/overview' },
    'react-native': { ScrollView: 'ScrollView', Text: 'Text', View: 'View', useWindowDimensions: () => ({ width: 390 }), StyleSheet: { create: value => value, hairlineWidth: 1 } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-router': { useRouter: () => router, useLocalSearchParams: () => ({ token: 'share-token' }) },
    'lucide-react-native': mui,
    '@/components/ui': { Button: 'Button', ContentState: 'ContentState', ScalePressable: 'ScalePressable' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    '@/constants/tokens': { colors: {}, font: { inter: {}, outfit: {} }, radius: {}, space: {}, type: { titleMedium: {}, headlineMedium: {}, bodyMedium: {}, labelLarge: {} } },
    './ShiftSummary': { ShiftSummary: 'ShiftSummary' },
    './publicShiftRoute': { mapPublicShift, buildReferralAuthParams: () => ({}), resolvePublicShiftHandoffRoute: async ({ shiftId }) => `/pharmacist/shifts/${shiftId}` },
  };
  const path = native ? 'frontend_mobile/roles/shared/shifts/SharedShiftLandingScreen.tsx'
    : platform === 'Next' ? 'frontend_web/landing_next/migrated/pages/SharedShiftLandingPage.tsx'
      : 'frontend_web/src/pages/SharedShiftLandingPage.tsx';
  const source = fs.readFileSync(new URL(path, root), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, URLSearchParams, Date, console,
    window: { location: { origin: 'https://example.test' } }, require(id) {
      if (!(id in mocks)) throw new Error(`Unmocked dependency ${id}`);
      return mocks[id];
    } }, { filename: path });
  const render = () => h.render(module.exports.default ?? module.exports.SharedShiftLandingScreen);
  return { ...h, loads, navigations, meta, render,
    button: (tree, label) => nodes(tree, 'Button').find(row => (native ? row.label : row.children) === label),
    switchAccount() { user = { id: 2, role: 'PHARMACIST' }; render(); return render(); } };
}
for (const platform of ['Vite', 'Next', 'Expo']) {
  test(`${platform} limited share prompts sign-in and preserves the exact link`, async () => {
    const p = panel(platform); p.render();
    p.loads[0].reject({ status: 403, payload: { code: 'shared_shift_login_required', detail: 'Sign in to check this shift.' } });
    await tick(); const tree = p.render();
    assert.match(JSON.stringify(tree), /Sign in to check this shift/);
    const signIn = p.button(tree, 'Sign in to view'); assert.ok(signIn);
    if (platform === 'Expo') {
      signIn.onPress(); assert.equal(p.navigations[0].params.returnTo, '/shifts/link?token=share-token');
    } else assert.equal(signIn.to, '/login?next=%2Fshifts%2Flink%3Ftoken%3Dshare-token');
    p.unmount();
  });
  test(`${platform} signed-in denied share exits loading and allows a fresh retry`, async () => {
    const p = panel(platform, { id: 1, role: 'PHARMACIST' }); p.render();
    p.loads[0].reject({ status: 404, payload: { detail: 'Unavailable to this account.' } }); await tick();
    const tree = p.render(); assert.match(JSON.stringify(tree), /Unavailable to this account/);
    assert.equal(p.navigations.length, 0);
    const retry = platform === 'Expo' ? nodes(tree, 'ContentState')[0].onAction : p.button(tree, 'Try again').onClick;
    retry(); assert.equal(p.loads.length, 2);
    p.loads[1].resolve({ id: 42, role_needed: 'PHARMACIST', slots: [] }); await tick(); p.render(); await tick();
    assert.equal(p.navigations.length, 1);
    assert.match(String(p.navigations[0]), /42$/); p.unmount();
  });
  test(`${platform} account switch discards a delayed private share and never redirects for it`, async () => {
    const p = panel(platform, { id: 1, role: 'PHARMACIST' }); p.render(); p.switchAccount();
    p.loads[0].resolve({ id: 999, description: 'Previous account only', slots: [] }); await tick();
    p.loads[1].reject({ payload: { detail: 'Unavailable to this account.' } }); await tick();
    const tree = p.render(); await tick();
    assert.doesNotMatch(JSON.stringify(tree), /Previous account only/);
    assert.equal(p.navigations.length, 0); p.unmount();
  });
}

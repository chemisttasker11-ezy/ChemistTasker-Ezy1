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

function sourceModule(file, imports = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, URLSearchParams, console, require(name) {
    if (name in imports) return imports[name];
    if (name.startsWith('.')) return sourceModule(new URL(`${name}.ts`, file), imports);
    throw new Error(`Unmocked source dependency ${name}`);
  } });
  return module.exports;
}
const transportErrors = sourceModule(new URL('shared-core/src/transport/errors.ts', root));
const readRecovery = sourceModule(new URL('shared-core/src/domains/shifts/sharedShiftReadRecovery.ts', root), {
  '../../transport/errors': transportErrors,
});
const handoffPolicy = sourceModule(new URL('shared-core/src/domains/shifts/sharedHandoff.ts', root));
const nativeEligibility = sourceModule(new URL('frontend_mobile/roles/shared/shifts/publicApplicationEligibility.ts', root));
const nativeRoutes = sourceModule(new URL('frontend_mobile/roles/shared/shifts/publicShiftRoute.ts', root), {
  '@chemisttasker/shared-core': handoffPolicy,
  '@/utils/mobilePersona': { readPersonaSelection: async () => null,
    selectAdminPersona: async (user, id) => user.admin_assignments?.find(row => row.id === id) ?? null },
});

function panel(platform, initialUser = null) {
  const h = hooks(), loads = [], navigations = [], meta = [];
  let user = initialUser;
  const native = platform === 'Expo';
  const navigate = path => navigations.push(path);
  const router = { replace: navigate, push: navigate };
  const auth = { useAuth: () => ({ user, isLoading: false, hasCapability: (_capability, pharmacyId) => user?.admin_assignments?.some(row => row.pharmacy_id === pharmacyId && row.capabilities?.includes('MANAGE_ROSTER')) ?? false }) };
  const params = new URLSearchParams('token=share-token');
  const mui = new Proxy({}, { get: (_, key) => key });
  const mapPublicShift = raw => raw;
  const mocks = {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': mui,
    'react-router-dom': { Link: 'Link', useSearchParams: () => [params], useNavigate: () => navigate },
    '@/public/navigation': { Link: 'Link', useSearchParams: () => [params], useNavigate: () => navigate },
    '../contexts/AuthContext': auth, '@/context/AuthContext': auth,
    '@/context/WorkspaceContext': { useWorkspace: () => ({ isLoading: false, selectedPharmacyId: null }) },
    '@chemisttasker/shared-core': { ...handoffPolicy, ...transportErrors, ...readRecovery, getViewSharedShift: () => { const pending = deferred(); loads.push(pending); return pending.promise; } },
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
    './publicShiftRoute': nativeRoutes,
    './publicApplicationEligibility': nativeEligibility,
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
    p.loads[0].reject(new transportErrors.ApiError('Sign in to check this shift.', 403, { code: 'shared_shift_login_required', detail: 'Sign in to check this shift.' }));
    await tick(); const tree = p.render();
    assert.match(JSON.stringify(tree), /Sign in to check access/);
    const signIn = p.button(tree, 'Sign in'); assert.ok(signIn);
    if (platform === 'Expo') {
      signIn.onPress(); assert.equal(p.navigations[0].params.returnTo, '/shifts/link?token=share-token');
    } else assert.equal(signIn.to, '/login?next=%2Fshifts%2Flink%3Ftoken%3Dshare-token');
    p.unmount();
  });
  test(`${platform} signed-in missing share exits loading without opening details`, async () => {
    const p = panel(platform, { id: 1, role: 'PHARMACIST' }); p.render();
    p.loads[0].reject(new transportErrors.ApiError('Unavailable to this account.', 404, { detail: 'Unavailable to this account.' })); await tick();
    const tree = p.render(); assert.match(JSON.stringify(tree), /This shared shift is unavailable/);
    assert.equal(p.navigations.length, 0);
    assert.equal(p.button(tree, 'Sign in'), undefined);
    if (platform === 'Expo') assert.equal(nodes(tree, 'ContentState')[0].onAction, undefined);
    else assert.equal(p.button(tree, 'Try again'), undefined);
    assert.equal(p.loads.length, 1); p.unmount();
  });
  test(`${platform} signed-in temporary failure retries the read and follows the authorized result`, async () => {
    const p = panel(platform, { id: 1, role: 'PHARMACIST' }); p.render();
    p.loads[0].reject(new transportErrors.ApiError('Synthetic temporary failure.', 503, null)); await tick();
    const tree = p.render();
    const retry = platform === 'Expo' ? nodes(tree, 'ContentState')[0].onAction : p.button(tree, 'Try again').onClick;
    retry(); assert.equal(p.loads.length, 2);
    p.loads[1].resolve({ id: 42, role_needed: 'PHARMACIST', slots: [] }); await tick(); p.render(); await tick();
    assert.equal(p.navigations.length, 1);
    assert.match(String(p.navigations[0]), /42$/); p.unmount();
  });
  test(`${platform} account switch discards a delayed private share and never redirects for it`, async () => {
    const p = panel(platform, { id: 1, role: 'PHARMACIST' }); p.render(); p.switchAccount();
    p.loads[0].resolve({ id: 999, description: 'Previous account only', slots: [] }); await tick();
    p.loads[1].reject(new transportErrors.ApiError('Unavailable to this account.', 404, { detail: 'Unavailable to this account.' })); await tick();
    const tree = p.render(); await tick();
    assert.doesNotMatch(JSON.stringify(tree), /Previous account only/);
    assert.equal(p.navigations.length, 0); p.unmount();
  });
}

for (const platform of ['Vite', 'Next', 'Expo']) {
  for (const role of ['OWNER', 'ORG_ADMIN', 'PHARMACY_MANAGER']) {
    test(`${platform} unrelated ${role} keeps shared details without a misleading sign-in prompt`, async () => {
      const p = panel(platform, { id: 1, role }); p.render();
      p.loads[0].resolve({ id: 42, role_needed: 'PHARMACIST', slots: [], management_context: null });
      await tick(); const tree = p.render(); await tick();
      assert.equal(p.navigations.length, 0);
      assert.match(JSON.stringify(tree), /Applications require an eligible worker account/);
      if (platform === 'Expo') assert.equal(p.button(tree, 'Sign in'), undefined);
      else assert.ok(nodes(tree, 'Dialog').every(row => row.open === false));
      p.unmount();
    });
  }
  test(`${platform} current manager opens the linked pharmacy instead of the first assignment`, async () => {
    const assignment = { id: 9, pharmacy_id: 42, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'] };
    const p = panel(platform, { id: 1, role: 'PHARMACY_MANAGER', admin_assignments: [{ ...assignment, id: 8, pharmacy_id: 91 }, assignment] });
    p.render(); p.loads[0].resolve({ id: 77, slots: [], management_context: { persona: 'admin', pharmacy_id: 42 } });
    await tick(); p.render(); await tick();
    assert.deepEqual(p.navigations, [platform === 'Expo' ? '/admin/shifts/77' : '/dashboard/admin/42/shifts/77']); p.unmount();
  });
}

test('Expo ineligible worker can read a public shared shift without opening an application', async () => {
  const p = panel('Expo', { id: 1, role: 'PHARMACIST' });
  p.render();
  p.loads[0].resolve({ id: 42, role_needed: 'PHARMACIST', visibility: 'PLATFORM', can_apply: false,
    description: 'Public shift details remain visible.', slots: [] });
  await tick(); const tree = p.render(); await tick();
  assert.match(JSON.stringify(tree), /Public shift details remain visible/);
  assert.match(JSON.stringify(tree), /your account isn't eligible for this role/);
  assert.equal(p.button(tree, 'Apply'), undefined);
  assert.equal(p.navigations.length, 0);
  p.unmount();
});

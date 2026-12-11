import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const jsx = (type, props) => ({ type, props: props || {} });
const nodes = tree => !tree ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : typeof tree === 'object' ? [tree, ...nodes(tree.props?.children)] : [];
const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function harness(platform, role, read) {
  let cursor = 0, generation = 1;
  const state = [], calls = [];
  const react = {
    useState(initial) { const id = cursor++; if (!(id in state)) state[id] = initial; return [state[id], next => { state[id] = typeof next === 'function' ? next(state[id]) : next; }]; },
    useRef(initial) { const id = cursor++; if (!(id in state)) state[id] = { current: initial }; return state[id]; },
    useEffect(effect, deps) { const id = cursor++; const previous = state[id];
      if (!previous || deps.some((value, index) => value !== previous.deps[index])) {
        previous?.cleanup?.(); state[id] = { deps, cleanup: effect() };
      } },
    useMemo(fn) { cursor++; return fn(); },
    useCallback(fn, deps) {
      const id = cursor++;
      const previous = state[id];
      if (!previous || deps.some((value, index) => value !== previous.deps[index])) state[id] = { fn, deps };
      return state[id].fn;
    },
  };
  const widgets = Object.fromEntries('Alert Box Button CircularProgress View Text'.split(' ').map(name => [name, name]));
  const modules = { react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': widgets, 'react-native': widgets, 'react-native-paper': widgets,
    'lucide-react': Object.fromEntries('CalendarDays MessageSquareText SquarePlus Store UserCheck UserPlus Users'.split(' ').map(name => [name, name])),
    '@chemisttasker/shared-core': {
      getOrganizationMembership: () => ({ role, organization_id: 7, capabilities: [] }),
      getOrganizationDashboard: (...args) => { calls.push(args); return read(); },
      fetchPillBalanceService: async () => ({ balance: 0, shift_post_cost: 200 }),
    },
    'react-router-dom': { useNavigate: () => () => {}, useSearchParams: () => [new URLSearchParams('billing=1&pharmacy_id=13')] },
    'expo-router': { useRouter: () => ({ replace() {} }), useLocalSearchParams: () => ({ pharmacy_id: '13' }) },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 4 } }) },
    '../../../contexts/AuthContext': { useAuth: () => ({ user: { id: 4 } }) },
    '../../../contexts/WorkspaceContext': { useWorkspace: () => ({ workspace: 'internal', selectedPharmacyId: null }) },
    '../../../utils/displayName': { dashboardGreetingName: () => 'Admin' },
    '../../../components/ui/DestinationSpot': { __esModule: true, default: 'DestinationSpot' },
    '../../../components/dashboard/PharmacyRosterOutlook': { __esModule: true, default: 'PharmacyRosterOutlook' },
    '../../../components/dashboard/DashboardOverviewTemplate': { default: 'Dashboard', __esModule: true },
    '../../../features/pharmacies/RegionalEscalationPolicy': { default: 'RegionalEscalationPolicy', __esModule: true },
    '../sidebar/owner/OwnerBillingPage': { default: 'BillingScreen', __esModule: true },
    '../owner/subscription-seats': { default: 'BillingScreen', __esModule: true },
    '@/utils/authSession': { getSessionGeneration: () => generation },
    '../../../../landing_next/shared/browser-session': { getSessionGeneration: () => generation },
  };
  const file = platform === 'web' ? '../../organization/OrganizationOverviewPage.tsx' : '../../../../../../frontend_mobile/roles/organization/billing.tsx';
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, { module, exports: module.exports, URLSearchParams, console, require: name => { assert.ok(name in modules, name); return modules[name]; } });
  const render = () => { cursor = 0; return nodes(module.exports.default()); };
  render();
  return { render, calls, switchAccount() { generation++; } };
}
const dashboard = () => ({ organization: { id: 7 }, selected_pharmacy: { id: 13, name: 'Test pharmacy' }, claimed_pharmacies: [{ pharmacy_id: 13 }] });
for (const platform of ['web', 'mobile']) {
  test(`${platform}: organization billing reuses canonical screen with verified pharmacy scope`, async () => {
    const app = harness(platform, 'ORG_ADMIN', async () => dashboard()); await tick();
    assert.equal(app.calls[0][0], 7); assert.equal(app.calls[0][1].pharmacy_id, 13);
    const screen = app.render().find(node => node.type === 'BillingScreen');
    assert.equal(screen.props.pharmacyId, 13);
  });
  test(`${platform}: operational chief admin never mounts subscription controls`, async () => {
    const app = harness(platform, 'CHIEF_ADMIN', async () => dashboard()); await tick();
    assert.equal(app.render().filter(node => node.type === 'BillingScreen').length, 0);
    if (platform === 'mobile') assert.equal(app.calls.length, 0);
  });
  test(`${platform}: late organization scope after account switch cannot mount billing controls`, async () => {
    let finish;
    const app = harness(platform, 'ORG_ADMIN', () => new Promise(resolve => { finish = resolve; }));
    app.switchAccount(); finish(dashboard()); await tick();
    assert.equal(app.render().filter(node => node.type === 'BillingScreen').length, 0);
  });
  test(`${platform}: a failed organization load can retry with the same pharmacy authority`, async () => {
    let attempt = 0;
    const app = harness(platform, 'ORG_ADMIN', async () => { if (++attempt === 1) throw Error('Offline'); return dashboard(); });
    await tick();
    const retry = app.render().find(node => node.type === 'Button' && node.props.children === 'Try again');
    assert.ok(retry); (retry.props.onClick || retry.props.onPress)(); app.render(); await tick();
    assert.equal(app.calls.length, 2); assert.equal(app.calls[1][1].pharmacy_id, 13);
    assert.equal(app.render().find(node => node.type === 'BillingScreen').props.pharmacyId, 13);
  });
}

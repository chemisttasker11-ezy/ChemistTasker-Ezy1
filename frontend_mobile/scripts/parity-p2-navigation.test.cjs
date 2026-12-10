const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(require('node:path').join(__dirname, '..', p), 'utf8');
test('worker timesheets is restricted to roster delegates', () => {
  const s = read('components/shell/useWorkerShell.ts');
  assert.match(s, /label: 'Timesheets',[^\n]*route: '\/workforce-timesheets', hidden: !canRoster/);
  assert.match(s, /canRoster = hasCapability\('MANAGE_ROSTER', selectedPharmacyId\)/);
});
test('manager navigation exposes leave under existing roster permissions', () => {
  assert.match(read('app/owner/_layout.tsx'), /label: 'Leave',[^\n]*route: '\/workforce\/leave-requests'/);
  assert.match(read('app/admin/_layout.tsx'), /label: 'Leave',[^\n]*route: '\/workforce\/leave-requests', hidden: !canManageRoster/);
  assert.match(read('app/organization/_layout.tsx'), /label: 'Leave',[^\n]*route: '\/workforce\/leave-requests', hidden: !can\.roster/);
});
test('invoice expenses link to existing receipt management', () => {
  const workspace = read('roles/shared/invoices/FinanceWorkspace.tsx');
  const flow = read('features/parity/finance.tsx');
  assert.match(workspace, /\/finance\/expenses\/\$\{e\.id\}\/receipt/);
  assert.match(flow, /finance\.uploadReceipt\(/);
  assert.match(flow, /openReceipt\(accountScope, receiptId\)/);
  assert.match(read('features/parity/receiptShare.ts'), /finance\.receipt\(id\)/);
});
const vm = require('node:vm');
const ts = require('typescript');
test('worker shell shows timesheets only with MANAGE_ROSTER', () => {
 const source = read('components/shell/useWorkerShell.ts');
 const js = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
 let allowed = false;
 const mod = {exports:{}};
 vm.runInNewContext(js, {module:mod,exports:mod.exports,require: id => {
  if (id === 'react') return {useMemo:fn=>fn(),useEffect:()=>{},useRef:()=>({current:null})};
  if (id === 'expo-router') return {usePathname:()=>'',useRouter:()=>({})};
  if (id === '@/context/AuthContext') return {useAuth:()=>({hasCapability:(cap,id)=>allowed && cap==='MANAGE_ROSTER' && id===12})};
  if (id === '@/context/WorkspaceContext') return {useWorkspace:()=>({workspace:'internal',isLoading:false,selectedPharmacyId:12})};
  if (id.includes('workerHomeLogic')) return {workerTab3:()=> 'roster'};
  return {};
 }});
 for (const value of [true,false]) { allowed=value; const item=mod.exports.useWorkerShell('pharmacist').more.flatMap(g=>g.items).find(i=>i.label==='Timesheets'); assert.equal(item.hidden,!value); }
});

test('manager leave visibility follows roster permission', () => {
 for (const [role, gate] of [['admin','canManageRoster'],['organization','can.roster']]) {
  const row = read(`app/${role}/_layout.tsx`).split(/\r?\n/).find(line => line.includes("label: 'Leave'"));
  assert.ok(row && row.includes(`hidden: !${gate}`));
  const expression = row.match(/hidden: ([^ }]+)/)[1];
  for (const allowed of [true,false]) assert.equal(vm.runInNewContext(expression, {canManageRoster:allowed,can:{roster:allowed}}), !allowed);
 }
 const owner = read('app/owner/_layout.tsx').split(/\r?\n/).find(line => line.includes("label: 'Leave'"));
 assert.ok(owner && !owner.includes('hidden:'));
});

const { load: loadProduction, createHookScheduler, jsx, organizationPolicy } = require('./m4-notification-harness.cjs');
const nodeText = value => typeof value === 'string' || typeof value === 'number' ? String(value)
  : Array.isArray(value) ? value.map(nodeText).join(' ')
  : value && typeof value === 'object' ? nodeText(value.props?.children) : '';

function pillsJourney(role) {
  const engine = createHookScheduler(), routes = [], calls = [], guarded = [];
  const policy = organizationPolicy();
  const authDomain = loadProduction('../shared-core/src/domains/auth/accessRequest.ts', {});
  const accessDenied = loadProduction('features/support/accessDeniedRoute.ts', {
    '@chemisttasker/shared-core': { authDomain },
  });
  const user = role === 'owner' ? { id: 71, role: 'OWNER' }
    : { id: 72, role: 'ORG_STAFF', memberships: [{ organization_id: 8, role: 'ORG_ADMIN' }] };
  const state = { user, pharmacyId: undefined, fontScale: 1, identityGeneration: 0, generation: 0 };
  const router = { push: route => routes.push(route), replace: route => routes.push(route), canGoBack: () => false };
  const auth = { useAuth: () => ({ user: state.user, identityGeneration: state.identityGeneration, isLoading: false, hasCapability: () => false }) };
  const components = names => Object.fromEntries(names.map(name => [name, name]));
  const native = { ...components(['View', 'Text', 'Image', 'ScrollView', 'RefreshControl']),
    StyleSheet: { create: value => value }, Platform: { OS: 'android' },
    useWindowDimensions: () => ({ width: 390, height: 780, scale: 1, fontScale: state.fontScale }) };
  const paper = components(['Button', 'Chip', 'Divider', 'Surface', 'Text', 'Card']);
  const base = {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': native, 'react-native-paper': paper, '@/constants/tokens': require('./tokens-fixture.cjs'),
    'expo-router': { useRouter: () => router, usePathname: () => `/${role}/more`,
      useLocalSearchParams: () => ({ pharmacyId: state.pharmacyId }), Tabs: { Screen: 'TabScreen' } },
    'lucide-react-native': new Proxy({}, { get: (_, name) => String(name) }),
    '@/context/AuthContext': auth, '../../context/AuthContext': auth,
    '@/components/ui': { BrandLoader: 'BrandLoader' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    '@/utils/authSession': { getSessionGeneration: () => state.generation, watchSessionGeneration: () => () => {} },
    '@/context/AdminWorkspaceContext': { useAdminCan: () => () => false },
    '@/features/support/accessDeniedRoute': accessDenied,
    '@/utils/notificationNavigation': {}, '@/utils/chatRoutes': {},
    '@/roles/shared/shifts/shiftSurface': loadProduction('roles/shared/shifts/shiftSurface.ts', {}),
    'expo-notifications': { addNotificationResponseReceivedListener: () => ({ remove() {} }) },
    '../../roles/shared/forms/UnsavedChangesRegistryProvider': {
      useUnsavedChangesRegistry: () => ({ requestNavigation: action => { guarded.push(true); action(); } }),
      useGuardedNavigation: () => action => action(),
    },
    '@/components/shell': { PersonaShell: 'PersonaShell' },
    '@chemisttasker/shared-core': {
      ...policy,
      fetchPillBalanceService: async () => { calls.push('balance'); return { balance: 300, shift_post_cost: 200 }; },
      fetchPillHistoryService: async () => { calls.push('history'); return [{ id: 1, source: 'FRIEND_REFERRAL',
        delta: 100, balance_after: 300, description: 'Verified friend reward', created_at: '2026-11-30T00:00:00Z' }]; },
      fetchPillReferralsService: async () => { calls.push('referrals'); return [{ id: 2, referral_type: 'FRIEND',
        status: 'CLAIMED', referred_email: 'friend@example.test', created_at: '2026-11-30T00:00:00Z' }]; },
      fetchPillReferralCodeService: async () => { calls.push('referral-code'); return { referral_code: 'CT-TEST-17' }; },
    },
  };
  const tokens = loadProduction('constants/tokens.ts', { 'react-native': native });
  const manager = loadProduction('roles/shared/dashboard/ManagerHome.tsx', {
    ...base, '@/constants/tokens': tokens, './managerHomeLogic': {},
  });
  const Layout = loadProduction(`app/${role}/_layout.tsx`, {
    ...base, '@/roles/shared/dashboard/ManagerHome': manager,
  }).default;
  const Wallet = loadProduction('roles/shared/pills/PillsScreen.tsx', {
    ...base, 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-linear-gradient': { LinearGradient: 'LinearGradient' }, '@/assets/images/drugs.png': 1,
  });
  const rewards = loadProduction('features/parity/trustRewards.tsx', {
    ...base, './utils': loadProduction('features/parity/utils.ts', {}),
    './ParityUI': components(['DataRow', 'EmptyState', 'Field', 'InfoNote', 'MetricGrid', 'ParityPage', 'ScreenLink', 'Section']),
  });
  const RewardsRoute = loadProduction('app/rewards/pills.tsx', {
    ...base, '@/features/parity/trustRewards': rewards,
  }).default;
  const walletRoute = path => loadProduction(path, { '@/roles/shared/pills/PillsScreen': Wallet }).default;
  return { engine, Layout, RewardsRoute, walletRoute, routes, calls, guarded, state };
}

for (const role of ['owner', 'organization']) {
  test(`${role}: one Pills menu keeps guarded wallet and referral-code access`, async () => {
    const h = pillsJourney(role);
    const shell = (await h.engine.settle(h.Layout)).find(node => node.type === 'PersonaShell');
    assert.ok(shell, 'authorized role retains its workspace');
    const entries = shell.props.more.flatMap(group => group.items).filter(item => /pill|reward/i.test(item.label));
    assert.equal(entries.length, 1, 'wallet and rewards share one top-level entry');
    assert.equal(entries[0].route, `/${role}/pills`);
    assert.equal(shell.props.workspace.scopeRole, role.toUpperCase());
    shell.props.navigate(entries[0].route);
    assert.deepEqual(h.routes, [`/${role}/pills`]);
    assert.equal(h.guarded.length, 1, 'the existing navigation guard still owns the menu tap');
    const WalletRoute = h.walletRoute(`app/${role}/pills.tsx`);
    h.state.generation = 1;
    const pending = await h.engine.settle(WalletRoute);
    assert.match(nodeText(pending), /Checking your account/);
    assert.deepEqual(h.calls, [], 'A session change must wait for confirmed identity before fetching rewards');
    h.state.identityGeneration = 1;
    const wallet = await h.engine.settle(WalletRoute);
    assert.match(nodeText(wallet), /Verified friend reward/);
    assert.match(nodeText(wallet), /friend@example.test/);
    assert.match(nodeText(wallet), /300/);
    const action = wallet.find(node => node.type === 'Button' && /Referral code/.test(nodeText(node)));
    assert.ok(action, 'the unique referral-code destination remains visible from the wallet');
    action.props.onPress();
    assert.equal(h.routes.at(-1), '/rewards/pills');
    const rewards = await h.engine.settle(h.RewardsRoute);
    assert.ok(rewards.find(node => node.type === 'InfoNote' && node.props.title === 'Referral code'
      && nodeText(node) === 'CT-TEST-17'));
    const metrics = nodes => nodes.filter(node => node.type === 'MetricGrid');
    const hasBalance = nodes => metrics(nodes).some(node =>
      node.props.items.some(item => item.label === 'Balance' && item.value === 300));
    assert.ok(hasBalance(rewards));
    assert.deepEqual(metrics(rewards).map(node => node.props.reflowText), [false, false]);
    h.state.fontScale = 1.4;
    const enlarged = await h.engine.settle(h.RewardsRoute);
    assert.deepEqual(metrics(enlarged).map(node => node.props.reflowText), [true, true]);
    assert.ok(hasBalance(enlarged));
    assert.ok(enlarged.some(node => node.type === 'InfoNote' && node.props.title === 'Referral code'
      && nodeText(node) === 'CT-TEST-17'));
    assert.equal(h.calls.filter(call => call === 'referral-code').length, 1);
    h.engine.unmount();
  });
}

test('legacy Pills aliases retain pharmacy context and the existing rewards deep link', async () => {
  const h = pillsJourney('owner');
  h.state.pharmacyId = '27';
  for (const path of ['app/owner/pills.tsx', 'app/organization/pills.tsx', 'app/admin/pills.tsx',
                      'app/admin/[pharmacyId]/pills.tsx', 'roles/owner/pills.tsx']) {
    const nodes = await h.engine.settle(h.walletRoute(path));
    assert.match(nodeText(nodes), /Pharmacy # 27/);
    assert.match(nodeText(nodes), /Verified friend reward/);
  }
  const rewards = await h.engine.settle(h.RewardsRoute);
  assert.ok(rewards.find(node => node.type === 'InfoNote' && nodeText(node) === 'CT-TEST-17'));
  h.engine.unmount();
});

test('single Pills entry does not grant a foreign role either management workspace', async () => {
  for (const role of ['owner', 'organization']) {
    const h = pillsJourney(role);
    h.state.user = { id: 99, role: 'PHARMACIST', memberships: [] };
    const nodes = await h.engine.settle(h.Layout);
    assert.equal(nodes.some(node => node.type === 'PersonaShell'), false);
    assert.equal(h.calls.length, 0);
    assert.equal(h.routes.at(-1).pathname, '/access-denied');
    assert.equal(h.routes.at(-1).params.page, `/${role}/more`);
    assert.equal(h.routes.at(-1).params.reason, 'role');
    h.engine.unmount();
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, deferred, jsx, load } = require('../../scripts/m4-notification-harness.cjs');
const manager = load('roles/shared/dashboard/managerHomeLogic.ts', {});
const worker = load('roles/shared/dashboard/workerHomeLogic.ts', { './managerHomeLogic': manager });
const facts = load('roles/explorer/explorerHomeModel.ts', {});
const pharmacy = load('roles/shared/shifts/utils/getShiftPharmacyName.ts', {});
const future = { date: '2099-12-01', startTime: '09:00', endTime: '17:00' };
const publicShift = { id: 11, pharmacyName: 'Open Newcomer Pharmacy', roleNeeded: 'EXPLORER', employmentType: 'LOCUM', slots: [future] };
const summary = { recommended_shifts: [{ id: 21, pharmacy_name: 'Availability Match', date: '2099-12-02' }],
  shifts: [{ id: 31, pharmacy_name: 'My Confirmed Pharmacy', status: 'Confirmed' }], shift_summary: { confirmed_count: 1, open_count: 1 }, upcoming_stats: { week: 1 } };
const stringify = nodes => JSON.stringify(nodes, (key, value) => typeof value === 'function' ? undefined : value);
function home(options = {}) {
  const engine = createHookScheduler(), calls = [], navigations = [];
  const scope = { user: { id: 9, role: 'EXPLORER' }, generation: 1, isLoading: false, ...options };
  const read = name => (...args) => { const pending = deferred(); calls.push({ name, args, ...pending }); return pending.promise; };
  const ui = Object.fromEntries(['ContentState', 'SectionCard', 'ViewAllLink'].map(name => [name, name]));
  const homeUi = Object.fromEntries(['BlockLoading', 'BlockNote', 'HomeScroll', 'ItemRow', 'NextStepCard', 'Rows'].map(name => [name, name]));
  const api = Object.fromEntries(['fetchCommunityShifts', 'fetchPublicShifts', 'getExplorerDashboard', 'getExplorerPosts', 'getOnboardingDetail'].map(name => [name, read(name)]));
  const Component = load('roles/explorer/dashboard.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': { useWindowDimensions: () => ({ width: 390, fontScale: 1 }) },
    'expo-router': { useFocusEffect: engine.useFocusEffect, useRouter: () => ({ push: route => navigations.push(route) }) },
    'lucide-react-native': Object.fromEntries(['Briefcase', 'CalendarCheck', 'Heart', 'Megaphone', 'Search', 'ShieldCheck', 'Sparkles', 'Store', 'UserRound'].map(name => [name, name])),
    '@chemisttasker/shared-core': api, '@/components/ui': ui,
    '@/components/ui/DestinationSpot': { __esModule: true, default: 'DestinationSpot' },
    '@/roles/shared/shifts/utils/getShiftPharmacyName': pharmacy,
    '@/roles/shared/dashboard/ManagerHome': homeUi, '@/roles/shared/dashboard/managerHomeLogic': manager,
    '@/roles/shared/dashboard/workerHomeLogic': worker, './explorerHomeModel': facts,
    '@/context/AuthContext': { useAuth: () => scope }, '@/utils/authSession': { getSessionGeneration: () => scope.generation },
  }).default;
  engine.focus(); let nodes = [];
  const settle = async () => { nodes = await engine.settle(Component); };
  const defaults = { getOnboardingDetail: { progress_percent: 100, interests: ['junior'] }, fetchPublicShifts: { results: [publicShift] },
    getExplorerPosts: [{ id: 41, headline: 'My Talent Pitch' }], getExplorerDashboard: summary, fetchCommunityShifts: [] };
  return { engine, calls, scope, navigations, settle,
    get nodes() { return nodes; }, get text() { return stringify(nodes); },
    async complete(from = 0, overrides = {}) { for (const call of calls.slice(from)) {
      const value = call.name in overrides ? overrides[call.name] : defaults[call.name];
      if (value instanceof Error) call.reject(value); else call.resolve(value);
    } await settle(); },
    item(label) { const found = nodes.find(node => node.type === 'ItemRow' && node.props.label === label); assert.ok(found, `Missing ${label}`); return found.props; },
  };
}
test('actual Explorer Home reads Public only and distinguishes recommendations, own commitments and Talent Board posts', async () => {
  const h = home(); await h.settle();
  assert.deepEqual(h.calls.map(call => call.name).sort(), ['fetchPublicShifts', 'getExplorerDashboard', 'getExplorerPosts', 'getOnboardingDetail']);
  await h.complete(); assert.match(h.text, /Availability Match/); assert.match(h.text, /My Confirmed Pharmacy/); assert.match(h.text, /My Talent Pitch/);
  assert.match(h.text, /Open Newcomer Pharmacy/); assert.doesNotMatch(h.text, /Some shifts could not load|and your community/);
  h.item('Learning resources').onPress(); assert.equal(h.navigations.at(-1), '/explorer/learning');
  h.item('Create or edit my Talent Board post').onPress(); assert.equal(h.navigations.at(-1), '/explorer/talent-board?compose=1'); h.engine.unmount();
});
test('actual Explorer Home accepts paginated and plain Public responses without inventing a second failed board', async () => {
  for (const publicResult of [[publicShift], { count: 1, results: [publicShift] }]) {
    const h = home(); await h.settle(); await h.complete(0, { fetchPublicShifts: publicResult });
    assert.ok(h.item('Open Newcomer Pharmacy')); assert.doesNotMatch(h.text, /Some shifts could not load/); h.engine.unmount();
  }
});
test('ordinary slotless full-time and part-time opportunities remain visible without inventing dates', async () => {
  const h = home(); await h.settle(); await h.complete(0, { fetchPublicShifts: { results: [
    publicShift, { id: 12, pharmacyName: 'Slotless Full Time', employmentType: 'FULL_TIME', slots: [] },
    { id: 13, pharmacyName: 'Slotless Part Time', employmentType: 'PART_TIME', slots: [] },
    { id: 14, pharmacyName: 'Invalid Slotless Locum', employmentType: 'LOCUM', slots: [] },
  ] } });
  assert.match(h.item('Slotless Full Time').detail, /work details in the posting/);
  assert.match(h.item('Slotless Part Time').detail, /work details in the posting/);
  assert.doesNotMatch(h.text, /Invalid Slotless Locum/); h.engine.unmount();
});
test('a failed Public read leaves personal sections usable and explicitly retryable', async () => {
  const h = home(); await h.settle(); await h.complete(0, { fetchPublicShifts: new Error('offline') });
  assert.match(h.text, /Shifts could not load/); assert.match(h.text, /My Confirmed Pharmacy/); assert.match(h.text, /My Talent Pitch/);
  const retry = h.nodes.find(node => node.type === 'BlockNote' && node.props.text === 'Shifts could not load.');
  retry.props.onAction(); await h.settle(); await h.complete(4); assert.match(h.text, /Open Newcomer Pharmacy/); h.engine.unmount();
});
test('account replacement hides prior Explorer facts, fences old controls and ignores late private reads', async () => {
  const h = home(); await h.settle(); await h.complete();
  const oldLearning = h.item('Learning resources').onPress;
  const oldRefresh = h.nodes.find(node => node.type === 'HomeScroll').props.onRefresh;
  oldRefresh(); await h.settle(); const priorCount = h.calls.length;
  h.scope.user = { id: 19, role: 'EXPLORER' }; h.scope.generation++; await h.settle();
  assert.doesNotMatch(h.text, /My Confirmed Pharmacy|My Talent Pitch|Availability Match/);
  oldLearning(); oldRefresh(); await h.settle(); assert.equal(h.navigations.length, 0); assert.equal(h.calls.length, priorCount + 4);
  for (const call of h.calls.slice(4, priorCount)) call.resolve(call.name === 'getExplorerDashboard' ? { shifts: [{ id: 99, pharmacy_name: 'Late Prior Private Pharmacy' }] } : []);
  await h.settle();
  assert.doesNotMatch(h.text, /Late Prior Private Pharmacy/); h.engine.unmount();
});
test('signed-out or resolving Explorer identity cannot load an old private Home', async () => {
  for (const options of [{ user: null }, { isLoading: true }]) {
    const h = home(options); await h.settle(); assert.equal(h.calls.length, 0); assert.doesNotMatch(h.text, /My Talent Pitch/); h.engine.unmount();
  }
});

test('returning during an interrupted Home refresh completes the new request and releases its refresh indicator', async () => {
  const h = home(); await h.settle(); await h.complete();
  h.nodes.find(node => node.type === 'HomeScroll').props.onRefresh(); await h.settle();
  assert.equal(h.nodes.find(node => node.type === 'HomeScroll').props.refreshing, true);
  h.engine.blur(); h.engine.focus(); await h.settle(); await h.complete(8);
  assert.equal(h.nodes.find(node => node.type === 'HomeScroll').props.refreshing, false);
  for (const call of h.calls.slice(4, 8)) call.resolve([]); await h.settle(); h.engine.unmount();
});

function learning() {
  const engine = createHookScheduler(), calls = [], links = [], timers = new Map(); let sequence = 0, nodes = [];
  const ui = name => Object.assign(props => jsx(name, props), { Content: 'CardContent', Cover: 'CardCover', Icon: 'InputIcon' });
  const tokens = { colors: { tone: { violet: {} }, status: { red: {} } }, space: {}, radius: {}, font: { outfit: {}, inter: {} }, touch: {} };
  const Component = load('roles/pharmacist/learning.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Linking: { openURL: async url => links.push(url) }, ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: value => value } },
    'expo-router': { useFocusEffect: engine.useFocusEffect }, 'react-native-paper': { Button: 'Button', Card: ui('Card'), Chip: 'Chip', Text: 'Text', TextInput: ui('TextInput') },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' }, '@/components/ui/ContentState': { ContentState: 'ContentState' },
    '@/constants/tokens': tokens, '@/context/AuthContext': { useAuth: () => ({ user: { id: 9, role: 'EXPLORER' } }) },
    '@/config/api': { chemistTaskerApi: { marketplace: { getListingOptions: async () => ({ role_code: 'EXPLORER' }) }, publicContent: {
      listArticles(payload) { const pending = deferred(); calls.push({ payload, ...pending }); return pending.promise; },
    } } },
  }, { process: { env: { EXPO_PUBLIC_WEB_URL: 'https://synthetic.example.test' } },
    setTimeout: callback => { const id = ++sequence; timers.set(id, callback); return id; }, clearTimeout: id => timers.delete(id) }).default;
  const Route = load('app/explorer/learning.tsx', { '@/roles/pharmacist/learning': { __esModule: true, default: Component } }).default;
  engine.focus(); const settle = async () => { nodes = await engine.settle(Route); };
  return { engine, calls, links, settle, get nodes() { return nodes; }, get text() { return stringify(nodes); },
    async resolve(index, value) { calls[index].resolve(value); await settle(); },
    async debounce() { const pending = [...timers.values()]; timers.clear(); pending.forEach(fn => fn()); await settle(); },
  };
}
test('actual Explorer learning route keeps Career resources, role pathway, server search and pagination', async () => {
  const h = learning(); await h.settle(); assert.equal(h.calls[0].payload.topic, 'career');
  await h.resolve(0, { results: [], next: null }); assert.match(h.text, /Career discovery and pharmacy pathways/);
  h.nodes.find(node => node.type === 'TextInput').props.onChangeText(' placement '); await h.settle(); await h.debounce();
  assert.equal(h.calls[1].payload.q, 'placement'); assert.equal(h.calls[1].payload.topic, 'career');
  const article = { id: 1, title: 'First Pharmacy Role', slug: 'first pharmacy/role', kind: 'blog', read_minutes: 4 };
  await h.resolve(1, { results: [article], next: 'https://synthetic.example.test/articles/?page=2' });
  h.nodes.find(node => node.type === 'Button' && node.props.children === 'Show more resources').props.onPress(); await h.settle();
  assert.equal(h.calls[2].payload.page, 2); assert.equal(h.calls[2].payload.q, 'placement'); assert.equal(h.calls[2].payload.topic, 'career');
  await h.resolve(2, { results: [article], next: null });
  const card = h.nodes.find(node => node.type === 'Card' && node.props.accessibilityLabel === 'Open First Pharmacy Role');
  card.props.onPress(); await h.settle(); assert.deepEqual(h.links, ['https://synthetic.example.test/blog/first%20pharmacy%2Frole']); h.engine.unmount();
});

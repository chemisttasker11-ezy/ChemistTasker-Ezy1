const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHookScheduler, deferred, jsx, load } = require('./m4-notification-harness.cjs');

const hubPath = 'roles/shared/hub/';
const domainPath = '../shared-core/src/domains/pharmacyHub/';
const empty = { pharmacies: [], organizations: [], community_groups: [], organization_groups: [] };
const loadError = 'Could not load the Hub. Please try again.';

function mount(firstResponse, params = {}) {
  let response = firstResponse;
  const hooks = createHookScheduler();
  const requests = [];
  const router = { replace() {} };
  const native = { StyleSheet: { create: value => value }, ScrollView: 'ScrollView', View: 'View',
    Image: 'Image', TouchableOpacity: 'TouchableOpacity', Alert: {} };
  const paper = Object.fromEntries(['Button', 'Chip', 'Divider', 'HelperText', 'Modal', 'Portal',
    'Snackbar', 'Text', 'TextInput', 'IconButton'].map(name => [name, name]));
  for (const [name, child] of [['Card', 'Content'], ['Checkbox', 'Item'], ['Menu', 'Item']]) {
    paper[name] = Object.assign(({ children }) => children, { [child]: `${name}.${child}` });
  }
  const mapper = load(`${domainPath}mappers.ts`, {});
  const core = load(`${domainPath}api.ts`, {
    '../../transport/application': { async fetchApi(path) {
      requests.push(path);
      if (response instanceof Error) throw response;
      return response;
    } },
    '../../utils/serialization': {}, './mappers': mapper,
  });
  const Screen = load(`${hubPath}HubScreen.tsx`, {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': native,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' }, 'react-native-paper': paper,
    'expo-router': { useRouter: () => router, usePathname: () => '/pharmacist/hub', useLocalSearchParams: () => params },
    'expo-image-picker': { MediaTypeOptions: { Images: 'Images' } }, 'expo-image-manipulator': {},
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 9, role: 'PHARMACIST' } }) },
    '@/features/explore/PublicHubBrowserHandoff': { __esModule: true, default: 'BrowserHandoff' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    './HubFeed': { HubFeed: 'HubFeed' }, './HubScreen.model': load(`${hubPath}HubScreen.model.ts`, {}),
    './api': load(`${hubPath}api.ts`, { '@chemisttasker/shared-core': core }),
  }).default;
  return { requests, settle: () => hooks.settle(Screen), next: value => { response = value; } };
}

const names = rows => rows.filter(row => row.type === 'Text').map(row => row.props.children)
  .filter(label => typeof label === 'string').join('\n');
const retry = rows => rows.find(row => row.type === 'Button' && row.props.children === 'Retry');

test('Hub loading and a valid empty context display different states', async () => {
  const pending = deferred();
  const h = mount(pending.promise);
  const loading = await h.settle();
  assert.match(names(loading), /Loading hub/);
  assert.doesNotMatch(names(loading), /No pharmacies available|Coming soon/i);
  pending.resolve(empty);
  const loaded = await h.settle();
  assert.match(names(loaded), /No pharmacies available/);
  assert.match(names(loaded), /No community groups/);
  assert.equal(retry(loaded), undefined);
  assert.deepEqual(h.requests, ['/hub/context/']);
});

test('invalid Hub context and transport failures show safe copy and recover through Retry', async () => {
  for (const value of [null, 3, {}, { ...empty, pharmacies: {} }, new Error('synthetic private error detail')]) {
    const h = mount(value);
    const rows = await h.settle();
    assert.equal(names(rows), loadError);
    const action = retry(rows);
    assert.ok(action);
    h.next(empty);
    await action.props.onPress();
    const recovered = await h.settle();
    assert.match(names(recovered), /No pharmacies available/);
    assert.equal(retry(recovered), undefined);
    assert.deepEqual(h.requests, ['/hub/context/', '/hub/context/']);
  }
});

test('public Hub deep links hand off only when present in the returned scope', async () => {
  const route = { scope: 'platform', platform_hub: 'public', post: '42' };
  const withoutScope = await mount(empty, route).settle();
  assert.equal(withoutScope.some(row => row.type === 'BrowserHandoff'), false);
  const withScope = await mount({ ...empty, chemisttasker_hubs: [
    { key: 'public', label: 'Everyone Hub', audience_type: 'PUBLIC' },
  ] }, route).settle();
  const handoff = withScope.find(row => row.type === 'BrowserHandoff');
  assert.deepEqual([handoff.props.hub, handoff.props.postId], ['public', 42]);
});

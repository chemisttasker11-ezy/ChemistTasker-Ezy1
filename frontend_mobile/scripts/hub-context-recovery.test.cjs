const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHookScheduler, deferred, jsx, load } = require('./m4-notification-harness.cjs');

const hubPath = 'roles/shared/hub/';
const domainPath = '../shared-core/src/domains/pharmacyHub/';
const empty = { pharmacies: [], organizations: [], community_groups: [], organization_groups: [] };
const loadError = 'Could not load the Hub. Please try again.';

function mount(firstResponse, params = {}, groupTransport) {
  let response = firstResponse;
  const hooks = createHookScheduler();
  hooks.react.useSyncExternalStore = (_watch, now) => now();
  let pathname = '/pharmacist/hub';
  let session = 1;
  let auth = { user: { id: 9, role: 'PHARMACIST' }, identityGeneration: session, isLoading: false };
  const requests = [];
  const writes = [];
  const router = { replace() {} };
  const native = { StyleSheet: { create: value => value }, ScrollView: 'ScrollView', View: 'View',
    Image: 'Image', TouchableOpacity: 'TouchableOpacity', Alert: {} };
  const paper = Object.fromEntries(['Button', 'Chip', 'Divider', 'HelperText', 'Modal', 'Portal',
    'Snackbar', 'Text', 'TextInput', 'IconButton'].map(name => [name, name]));
  for (const [name, child] of [['Card', 'Content'], ['Checkbox', 'Item'], ['Menu', 'Item']]) {
    paper[name] = Object.assign(({ children }) => children, { [child]: `${name}.${child}` });
  }
  const mapper = load(`${domainPath}mappers.ts`, {});
  const serialization = load('../shared-core/src/utils/serialization.ts', {
    '../transport/application': { getSessionGeneration: () => session },
  });
  const core = load(`${domainPath}api.ts`, {
    '../../transport/application': { async fetchApi(path, init) {
      requests.push(path);
      if (init?.method) writes.push([path, init.method, JSON.parse(init.body)]);
      if (groupTransport && path !== '/hub/context/') return groupTransport(path, init);
      if (response instanceof Error) throw response;
      return response;
    } },
    '../../utils/serialization': serialization, './mappers': mapper,
  });
  const Screen = load(`${hubPath}HubScreen.tsx`, {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': native,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' }, 'react-native-paper': paper,
    'expo-router': { useRouter: () => router, usePathname: () => pathname, useLocalSearchParams: () => params },
    'expo-image-picker': { MediaTypeOptions: { Images: 'Images' } }, 'expo-image-manipulator': {},
    '@/context/AuthContext': { useAuth: () => auth },
    '@/constants/tokens': load('constants/tokens.ts', { 'react-native': { Platform: { OS: 'web' } } }),
    '@/utils/authSession': { getSessionGeneration: () => session, watchSessionGeneration: () => () => {} },
    '@/features/explore/PublicHubBrowserHandoff': { __esModule: true, default: 'BrowserHandoff' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    './HubFeed': { HubFeed: 'HubFeed' }, './HubScreen.model': load(`${hubPath}HubScreen.model.ts`, {}),
    './api': load(`${hubPath}api.ts`, { '@chemisttasker/shared-core': core }),
  }).default;
  return { requests, writes, move: nextPath => { pathname = nextPath; },
    beginSwitch: () => { ++session; },
    finishSwitch: () => { auth = { ...auth, user: { ...auth.user, id: 10 }, identityGeneration: session }; },
    renew: () => { ++session; auth = { ...auth, identityGeneration: session }; },
    settle: () => hooks.settle(Screen), next: value => { response = value; } };
}

const names = rows => rows.filter(row => row.type === 'Text').map(row => row.props.children)
  .filter(label => typeof label === 'string').join('\n');
const retry = rows => rows.find(row => row.type === 'Button' && row.props.children === 'Retry');

test('Hub loading and a valid empty context display different states', async () => {
  const pending = deferred();
  const h = mount(pending.promise);
  const loading = await h.settle();
  assert.match(names(loading), /Loading hub/);
  assert.doesNotMatch(names(loading), /not part of a pharmacy team yet|Coming soon/i);
  pending.resolve(empty);
  const loaded = await h.settle();
  assert.match(names(loaded), /not part of a pharmacy team yet/);
  assert.match(names(loaded), /No groups yet/);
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
    assert.match(names(recovered), /not part of a pharmacy team yet/);
    assert.equal(retry(recovered), undefined);
    assert.deepEqual(h.requests, ['/hub/context/', '/hub/context/']);
  }
});

test('loaded context disappears between accounts, and a late old response cannot replace a new viewer', async () => {
  const first = { ...empty, pharmacies: [{ id: 1, name: 'Harbour Pharmacy' }] };
  const second = { ...empty, pharmacies: [{ id: 2, name: 'Ridge Pharmacy' }] };
  for (const holdFirstRead of [false, true]) {
    const oldRequest = deferred();
    const h = mount(holdFirstRead ? oldRequest.promise : first);
    const initial = await h.settle();
    assert.match(names(initial), holdFirstRead ? /Loading hub/ : /Harbour Pharmacy/);
    h.beginSwitch();
    const gap = await h.settle();
    assert.match(names(gap), /Loading hub/);
    assert.doesNotMatch(names(gap), /Harbour Pharmacy|not part of a pharmacy team yet/);
    h.next(second);
    h.finishSwitch();
    const fresh = await h.settle();
    assert.match(names(fresh), /Ridge Pharmacy/);
    oldRequest.resolve(first);
    const settled = await h.settle();
    assert.match(names(settled), /Ridge Pharmacy/);
    assert.doesNotMatch(names(settled), /Harbour Pharmacy|Could not load/);
    assert.deepEqual(h.requests, ['/hub/context/', '/hub/context/']);
  }
});

test('duplicate Retry shares one in-flight context read and only a settled empty response is empty', async () => {
  const h = mount(new Error('synthetic transport error'));
  const button = retry(await h.settle());
  const pending = deferred();
  h.next(pending.promise);
  const first = button.props.onPress();
  const second = button.props.onPress();
  assert.match(names(await h.settle()), /Loading hub/);
  assert.deepEqual(h.requests, ['/hub/context/', '/hub/context/']);
  pending.resolve(empty);
  await Promise.all([first, second]);
  assert.match(names(await h.settle()), /not part of a pharmacy team yet/);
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

const group = { id: 30, pharmacy: 10, name: 'Test Pharmacy Team', description: 'Synthetic group', member_count: 2, is_admin: true };
const contexts = (pharmacies = [{ id: 10, name: 'Test Pharmacy', can_create_group: true }]) => ({
  ...empty, pharmacies, community_groups: [group],
});
const editGroup = rows => rows.find(row => row.type === 'Menu.Item' && row.props.title === 'Edit').props.onPress();
const saveGroup = rows => rows.find(row => row.type === 'Button' && row.props.children === 'Save changes');
const groupModal = rows => rows.find(row => row.type === 'Modal' && row.props.visible);

test('group edit stays closed on failed or unverified member detail, then preserves hydrated membership on Retry', async () => {
  const member = id => ({ membership_id: id, member: { user_details: { id } } });
  const details = [
    new Error('synthetic private response detail'),
    group,
    { ...group, id: 31, members: [] },
    { ...group, members: [member(6)] },
    { ...group, members: [member(6), member(17)] },
  ];
  const h = mount(contexts(), {}, async (path, init) => {
    if (init?.method === 'PATCH') return group;
    if (path === '/hub/groups/30/?include_members=true') {
      const value = details.shift();
      if (value instanceof Error) throw value;
      return value;
    }
    return [];
  });
  for (let i = 0; i < 4; i++) {
    await editGroup(await h.settle());
    const rows = await h.settle();
    assert.equal(groupModal(rows), undefined);
    assert.equal(saveGroup(rows), undefined);
    const snackbar = rows.find(row => row.type === 'Snackbar' && row.props.visible);
    assert.match(snackbar?.props.children ?? '', /Could not load the group members.*try again/i);
    assert.doesNotMatch(snackbar.props.children, /synthetic private response detail/);
    assert.deepEqual(h.writes, []);
  }
  await editGroup(await h.settle());
  const hydrated = await h.settle();
  assert.ok(groupModal(hydrated));
  assert.equal(saveGroup(hydrated)?.props.disabled, false);
  const field = hydrated.find(row => row.type === 'TextInput' && row.props.label === 'Group name');
  field.props.onChangeText('Renamed group');
  await saveGroup(await h.settle()).props.onPress();
  assert.deepEqual(h.writes, [['/hub/groups/30/', 'PATCH', {
    pharmacy_id: 10, name: 'Renamed group', description: group.description,
  }]]);
});

test('an explicitly empty authorized group can still be edited on its own pharmacy rather than the default', async () => {
  const h = mount(contexts([
    { id: 8, name: 'Different default', can_create_group: false },
    { id: 10, name: 'Group pharmacy', can_create_group: true },
  ]), {}, async (path, init) => {
    if (init?.method === 'PATCH') return group;
    if (path === '/hub/groups/30/?include_members=true') return { ...group, member_count: 0, members: [] };
    return [];
  });
  await editGroup(await h.settle());
  const hydrated = await h.settle();
  assert.ok(groupModal(hydrated));
  assert.equal(saveGroup(hydrated)?.props.disabled, false);
  await saveGroup(hydrated).props.onPress();
  assert.deepEqual(h.writes, [['/hub/groups/30/', 'PATCH', {
    pharmacy_id: 10, name: group.name, description: group.description,
  }]]);
});

test('organization group edit rejects a stale or foreign organization response and retries in the original scope', async () => {
  const orgGroup = { ...group, organization_id: 20, member_count: 0 };
  const details = [{ ...orgGroup, organization_id: 21, members: [] }, { ...orgGroup, members: [] }];
  const h = mount({
    ...empty,
    pharmacies: [{ id: 10, name: 'Org Pharmacy', organization_id: 20 }],
    organizations: [{ id: 20, name: 'Test Organization', can_manage_profile: true }],
    organization_groups: [orgGroup],
  }, {}, async (path, init) => {
    if (init?.method === 'PATCH') return orgGroup;
    if (path === '/hub/groups/30/?include_members=true') return details.shift();
    return [];
  });
  await editGroup(await h.settle());
  assert.equal(groupModal(await h.settle()), undefined);
  assert.deepEqual(h.writes, []);
  await editGroup(await h.settle());
  const hydrated = await h.settle();
  assert.ok(groupModal(hydrated));
  await saveGroup(hydrated).props.onPress();
  assert.deepEqual(h.writes, [['/hub/groups/30/', 'PATCH', {
    pharmacy_id: 10, organization_id: 20, name: group.name, description: group.description,
  }]]);
});

const detail = (id, name, ids) => ({ ...group, id, name,
  member_count: ids.length, members: ids.map(id => ({ membership_id: id, member: { user_details: { id } } })),
});
const groupName = rows => rows.find(row => row.type === 'TextInput' && row.props.label === 'Group name')?.props.value;
const clickText = (rows, name) => rows.find(row => row.type === 'Button' && row.props.children === name).props.onPress();

test('late group A response cannot replace group B or reopen after B closes', async () => {
  for (const close of [false, true]) {
    const slowA = deferred();
    const fastB = detail(31, 'Test Second Group', [18]);
    const h = mount({ ...contexts(), community_groups: [group, fastB] }, {}, async path => {
      if (path === '/hub/groups/30/?include_members=true') return slowA.promise;
      if (path === '/hub/groups/31/?include_members=true') return fastB;
      return [];
    });
    const edits = (await h.settle()).filter(row => row.type === 'Menu.Item' && row.props.title === 'Edit');
    edits[0].props.onPress();
    edits[1].props.onPress();
    const latest = await h.settle();
    assert.ok(groupModal(latest));
    assert.equal(groupName(latest), fastB.name);
    if (close) groupModal(latest).props.onDismiss();
    slowA.resolve(detail(30, 'Slow original group', [6, 17]));
    const updated = await h.settle();
    if (close) assert.equal(groupModal(updated), undefined);
    else assert.equal(groupName(updated), fastB.name);
    assert.deepEqual(h.writes, []);
  }
});

test('navigation, selection and the same-account renewed session all fence an old edit detail', async () => {
  for (const changed of ['path', 'selected scope', 'session']) {
    const pending = deferred();
    const h = mount(contexts(), {}, async path => path.includes('/groups/30/') ? pending.promise : []);
    const list = await h.settle();
    editGroup(list);
    if (changed === 'path') h.move('/pharmacist/notifications');
    if (changed === 'session') h.renew();
    if (changed === 'selected scope') {
      const tile = list.find(row => row.type === 'TouchableOpacity' && row.props.children?.props?.children === 'Test Pharmacy Team');
      tile.props.onPress();
    }
    await h.settle();
    pending.resolve(detail(30, 'Pending group', [6, 17]));
    assert.equal(groupModal(await h.settle()), undefined, changed);
    assert.deepEqual(h.writes, []);
  }
});

test('deliberately clearing a fully hydrated roster sends explicit empty membership', async () => {
  const h = mount(contexts(), {}, async (path, init) => {
    if (init?.method === 'PATCH') return group;
    if (path === '/hub/groups/30/?include_members=true') return detail(30, group.name, [6, 17]);
    if (path === '/hub/members/?scope=pharmacy&pharmacy_id=10') {
      return [6, 17].map(id => ({ membership_id: id, user_id: id + 100, full_name: 'Test member ' + id, employment_type: 'PART_TIME' }));
    }
    return [];
  });
  editGroup(await h.settle());
  clickText(await h.settle(), 'Clear');
  await saveGroup(await h.settle()).props.onPress();
  assert.deepEqual(h.writes, [['/hub/groups/30/', 'PATCH', {
    pharmacy_id: 10, name: group.name, description: group.description, member_ids: [],
  }]]);
});

test('a held Save from the same account cannot write after session renewal before a React render', async () => {
  const h = mount(contexts(), {}, async (path, init) => {
    if (init?.method === 'PATCH') return group;
    if (path === '/hub/groups/30/?include_members=true') return detail(30, group.name, [6, 17]);
    return [];
  });
  editGroup(await h.settle());
  const heldSave = saveGroup(await h.settle());
  assert.equal(heldSave.props.disabled, false);
  h.renew();
  await heldSave.props.onPress();
  assert.deepEqual(h.writes, []);
  assert.equal(groupModal(await h.settle()), undefined);
});

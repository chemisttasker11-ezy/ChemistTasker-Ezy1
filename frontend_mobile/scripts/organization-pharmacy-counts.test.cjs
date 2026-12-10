const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, deferred, load, jsx } = require('./m4-notification-harness.cjs');

function screen() {
  const engine = createHookScheduler(), lists = [], counts = [], routes = [];
  const auth = { user: { id: 41, role: 'ORG_STAFF', memberships: [{ organization_id: 7 }] }, identityGeneration: 0, generation: 0 };
  engine.react.useSyncExternalStore = (_watch, getSnapshot) => getSnapshot();
  const router = { push: route => routes.push(route) };
  const component = load('app/organization/pharmacies/index.tsx', {
    react: engine.react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Alert: { alert: () => assert.fail('No write or confirmation expected') }, View: 'View' },
    'react-native-paper': { Button: 'Button', Snackbar: 'Snackbar' },
    'expo-router': { useFocusEffect: engine.useFocusEffect, useRouter: () => router },
    '@chemisttasker/shared-core': {
      fetchPharmaciesService: () => { const next = deferred(); lists.push(next); return next.promise; },
      hasOrganizationAccess: user => Boolean(user?.memberships?.length),
      deletePharmacy: () => assert.fail('No deletion expected'),
    },
    '@/roles/shared/pharmacies/membershipApi': {
      fetchMembershipsForPharmacy: id => { const next = deferred(); counts.push({ id, ...next }); return next.promise; },
    },
    '@/roles/shared/pharmacies/PharmaciesListView': { __esModule: true, default: 'PharmacyList' },
    '@/components/ui': { ContentState: 'ContentState' },
    '@/context/AuthContext': { useAuth: () => ({ ...auth, isLoading: false }) },
    '@/utils/authSession': { getSessionGeneration: () => auth.generation, watchSessionGeneration: () => () => {} },
  }).default;
  const tree = () => engine.settle(component);
  return {
    auth, lists, counts, routes,
    tree,
    list: async () => (await tree()).find(node => node.type === 'PharmacyList')?.props,
    async focus() { await tree(); engine.focus(); await tree(); },
    close: engine.unmount,
  };
}

const site = (id, name) => ({ id, name, can_edit: false });

test('primary authorized cards and navigation do not wait for a sibling count; failed counts retry only that site', async () => {
  const h = screen(); await h.focus();
  h.lists[0].resolve([site(12, 'First'), site(14, 'Second')]);
  let view = await h.list();
  assert.equal(view.loading, false);
  assert.equal(view.pharmacies.length, 2);
  assert.equal(view.staffCounts[12], 'pending');
  assert.equal(view.staffCounts[14], 'pending');
  view.onOpenPharmacy('12');
  assert.deepEqual(h.routes, ['/organization/pharmacies/12']);
  h.counts[0].resolve([{}, {}]);
  assert.equal((await h.list()).staffCounts[12], 2);
  h.counts[1].reject(Error('Unavailable'));
  view = await h.list();
  assert.equal(view.staffCounts[14], 'unavailable');
  let recovered = 0;
  const beforeRecovery = () => { recovered += 1; };
  view.onRetryStaffCount('14', beforeRecovery); view.onRetryStaffCount('14', beforeRecovery);
  assert.deepEqual(h.counts.map(request => request.id), ['12', '14', '14']);
  assert.equal((await h.list()).staffCounts[14], 'retrying');
  h.counts[2].resolve([]);
  view = await h.list();
  assert.equal(view.staffCounts[12], 2);
  assert.equal(view.staffCounts[14], 0);
  assert.equal(recovered, 1);
  h.close();
});

test('the compact claims control keeps a matching accessible name and opens the existing claims screen', async () => {
  const h = screen();
  await h.focus();
  const button = (await h.tree()).find(node => node.type === 'Button' && node.props.icon === 'link-variant');
  assert.ok(button);
  assert.equal(button.props.children, 'Pharmacy claims');
  assert.equal(button.props.accessibilityLabel, button.props.children);
  assert.equal(button.props.accessibilityHint, 'Claim a pharmacy or view requests');
  assert.ok(button.props.contentStyle.minHeight >= 44);
  button.props.onPress();
  assert.deepEqual(h.routes, ['/organization/pharmacies/claims']);
  h.close();
});

test('retired organization membership reads cannot paint a matching pharmacy ID in the new scope', async () => {
  const h = screen(); await h.focus();
  h.lists[0].resolve([site(12, 'Old')]); await h.list();
  h.auth.user = { ...h.auth.user, memberships: [{ organization_id: 8 }] }; await h.tree();
  h.lists[1].resolve([site(12, 'Current')]); await h.list();
  h.counts[0].resolve([{}, {}, {}]);
  let view = await h.list();
  assert.equal(view.pharmacies[0].name, 'Current');
  assert.equal(view.staffCounts[12], 'pending');
  h.counts[1].resolve([{}]);
  assert.equal((await h.list()).staffCounts[12], 1);
  h.auth.generation++;
  view = await h.list();
  assert.equal(view.loading, true);
  assert.equal(view.pharmacies.length, 0);
  h.close();
});

test('successful empty primary list, invalid shape, and outright read failure are distinct', async () => {
  for (const response of [[], { message: 'unexpected' }, new Error('Unavailable')]) {
    const h = screen(); await h.focus();
    if (response instanceof Error) h.lists[0].reject(response);
    else h.lists[0].resolve(response);
    const view = await h.tree();
    assert.equal(h.counts.length, 0);
    if (Array.isArray(response)) assert.equal((await h.list()).pharmacies.length, 0);
    else {
      assert.equal(await h.list(), undefined);
      assert.equal(view.find(node => node.type === 'ContentState').props.title, 'Unable to load pharmacies');
    }
    h.close();
  }
});

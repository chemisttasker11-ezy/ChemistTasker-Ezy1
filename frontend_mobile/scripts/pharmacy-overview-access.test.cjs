const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, load, jsx } = require('./m4-notification-harness.cjs');

class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

function screen(failure) {
  const engine = createHookScheduler(), routes = [], sent = [];
  const send = name => () => { sent.push(name); throw Error('No write expected: ' + name); };
  const component = load('roles/shared/pharmacies/PharmacyOverviewContainer.tsx', {
    react: engine.react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { View: 'View', StyleSheet: { create: styles => styles } },
    '@/components/ui/Dialog': { Dialog: { Title: 'DialogTitle', Content: 'DialogContent', Actions: 'DialogActions' } },
    'react-native-paper': { Appbar: { Header: 'AppbarHeader', BackAction: 'BackAction', Content: 'AppbarContent' },
      Button: 'Button', Dialog: { Title: 'DialogTitle', Content: 'DialogContent', Actions: 'DialogActions' },
      FAB: 'FAB', Portal: 'Portal', Snackbar: 'Snackbar', Text: 'Text', TextInput: 'TextInput' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { useNavigation: () => ({ setOptions() {} }), usePathname: () => '/owner/pharmacies',
      useRouter: () => ({ push: route => routes.push(['push', route]), replace: route => routes.push(['replace', route]) }) },
    '@chemisttasker/shared-core': {
      ApiError,
      fetchPharmaciesService: async () => { throw failure; },
      fetchMembershipsByPharmacy: async () => [], fetchPharmacyAdminsService: async () => [],
      getPharmacyClaims: async () => [], deletePharmacy: send('deletePharmacy'), updatePharmacyClaim: send('updatePharmacyClaim'),
    },
    '../../../context/AuthContext': { useAuth: () => ({ user: { id: 5, role: 'OWNER' } }) },
    '../forms/UnsavedChangesRegistryProvider': { useGuardedNavigation: () => action => action() },
    './PharmaciesListView': { __esModule: true, default: 'PharmaciesListView' },
    '@/components/ui': { ContentState: 'ContentState' },
    './PharmacyForm': { __esModule: true, default: 'PharmacyForm' },
    './PharmacyDetailView': { __esModule: true, default: 'PharmacyDetailView' },
    './types': { surfaceTokens: {} },
    '@/utils/mobilePersona': { getRoleHome: role => role === 'OWNER' ? '/owner/dashboard' : '/' },
  }).default;
  return {
    routes, sent,
    tree: () => engine.settle(component),
    state: async () => (await engine.settle(component)).find(node => node.type === 'ContentState')?.props,
    close: engine.unmount,
  };
}

// F20: a 403 means the account is no longer a member or admin; only the pharmacy's owner or admin can restore it.
test('403 explains who can restore access and offers only Back to overview', async () => {
  const h = screen(new ApiError('Forbidden', 403));
  const state = await h.state();
  assert.equal(state.kind, 'forbidden');
  assert.equal(state.title, 'You don’t have access to manage these pharmacies.');
  assert.equal(state.description, 'If you think this is a mistake, contact the pharmacy’s owner or admin.');
  assert.equal(state.actionLabel, 'Back to overview');
  assert.equal(state.secondaryAction, undefined);
  const tree = await h.tree();
  assert.equal(tree.some(node => node.type === 'FAB'), false);
  assert.equal(JSON.stringify(tree).includes('Ask for access'), false);
  state.onAction();
  assert.deepEqual(h.routes, [['replace', '/owner/dashboard']]);
  assert.deepEqual(h.sent, []);
  h.close();
});

test('503 offers Retry and no access request', async () => {
  const h = screen(new ApiError('Unavailable', 503));
  const state = await h.state();
  assert.equal(state.title, 'We couldn’t check your pharmacy access.');
  assert.equal(state.description, 'Try again to continue.');
  assert.equal(state.actionLabel, 'Retry');
  assert.equal(state.secondaryAction, undefined);
  assert.equal((await h.tree()).some(node => node.type === 'FAB'), false);
  assert.deepEqual(h.routes, []);
  h.close();
});

test('any other failure keeps the generic retry state', async () => {
  for (const failure of [new ApiError('Server error', 500), Error('Network Error')]) {
    const h = screen(failure);
    const state = await h.state();
    assert.equal(state.title, 'We couldn’t load your pharmacies');
    assert.equal(state.description, 'Check your connection and try again.');
    assert.equal(state.secondaryAction, undefined);
    assert.equal((await h.tree()).some(node => node.type === 'FAB'), true);
    h.close();
  }
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler } = require('./m4-notification-harness.cjs');

function harness(initialToken, getInfo) {
  const scheduler = createHookScheduler();
  const reads = [];
  const routes = [];
  const modules = {
    react: scheduler.react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: (styles) => styles } },
    'expo-router': {
      useLocalSearchParams: () => ({ token: initialToken }),
      useRouter: () => ({ replace: (href) => routes.push(href) }),
    },
    '@/components/security/GuardedModal': { GuardedDatePickerModal: 'DatePickerModal' },
    'react-native-paper': { Button: 'Button', Chip: 'Chip', Surface: 'Surface', Text: 'Text', TextInput: 'TextInput' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@chemisttasker/shared-core': {
      browserMagicMembershipInfo: async (_options, token) => {
        reads.push(token);
        return getInfo(reads.length);
      },
      browserSubmitMagicMembership: async () => { assert.fail('Retry must not submit a membership application'); },
    },
    '@/context/AuthContext': { useAuth: () => ({ user: null, isLoading: false }) },
    '@/components/ui': { ContentState: 'ContentState' },
    '@/constants/tokens': {
      colors: { status: { red: {} } }, font: { outfit: {}, inter: {} }, radius: {}, space: {}, touch: {},
      type: { headlineMedium: {}, titleLarge: {}, bodyMedium: {}, bodySmall: {} },
    },
    '@/utils/apiUrl': { resolveApiBaseUrl: () => 'https://example.test/api/v1' },
    './magicApply': { newMagicMembershipForm: () => ({ role: 'PHARMACIST' }), membershipRoles: [], roleClassificationOptions: {} },
  };
  const Screen = load('roles/shared/memberships/MagicMembershipApplyScreen.tsx', modules).default;
  return { render: () => scheduler.settle(Screen), reads, routes };
}

test('actual Expo invite screen retries a transient read using the same token only', async () => {
  const h = harness('synthetic-invitation', (attempt) => {
    if (attempt === 1) throw { status: 503 };
    return { pharmacy_name: 'Synthetic Pharmacy', category: 'LOCUM_CASUAL' };
  });
  const error = (await h.render()).find((node) => node.type === 'ContentState');
  assert.equal(error.props.actionLabel, 'Retry invitation');
  error.props.onAction();
  const latest = await h.render();
  assert.ok(latest.some((node) => node.type === 'Text' && node.props.children === 'Synthetic Pharmacy'));
  assert.deepEqual(h.reads, ['synthetic-invitation', 'synthetic-invitation']);
  assert.deepEqual(h.routes, []);
});

for (const [label, code, message] of [
  ['expired', 410, 'This invitation has expired.'],
  ['invalid', 404, 'This invitation is invalid.'],
  ['missing', null, 'This invitation is missing its link.'],
]) {
  test(`actual Expo ${label} invite offers a safe exit, not a retry`, async () => {
    const h = harness(code ? 'synthetic-invitation' : '', () => { throw { status: code }; });
    const state = (await h.render()).find((node) => node.type === 'ContentState');
    assert.match(state.props.description, new RegExp(message.replace('.', '\\.')));
    assert.equal(state.props.actionLabel, 'Back to ChemistTasker');
    state.props.onAction();
    assert.deepEqual(h.routes, ['/']);
    assert.equal(h.reads.length, code ? 1 : 0);
  });
}

test('actual Expo organization invite screen retries options without sending', async () => {
  const scheduler = createHookScheduler();
  const calls = [];
  const paper = Object.fromEntries(['Button', 'Checkbox', 'Chip', 'HelperText', 'IconButton', 'Modal', 'Portal', 'Snackbar', 'Text', 'TextInput'].map((name) => [name, name]));
  paper.Card = Object.assign('Card', { Content: 'CardContent' });
  paper.Menu = Object.assign('Menu', { Item: 'MenuItem' });
  let ready = false;
  const user = { id: 3, role: 'ORG_ADMIN', memberships: [{ organization_id: 301, role: 'ORG_ADMIN', capabilities: ['invite_staff'] }] };
  const Screen = load('roles/organization/invite.tsx', {
    react: scheduler.react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': {
      FlatList: ({ ListHeaderComponent }) => ListHeaderComponent,
      ScrollView: 'ScrollView', TouchableOpacity: 'TouchableOpacity', View: 'View',
      StyleSheet: { create: (value) => value },
    },
    'react-native-paper': paper,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/ui': { ContentState: 'ContentState' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Loader' },
    '@/constants/tokens': require('./tokens-fixture.cjs'),
    '@/context/AuthContext': { useAuth: () => ({ user }) },
    '@/roles/shared/dashboard/ManagerHome': { orgCapabilities: () => ({ invite: true }) },
    '@/roles/shared/pharmacies/types': { surfaceTokens: {} },
    '@chemisttasker/shared-core': {
      canDelegateOrganizationRole: () => true,
      canDelegateOrganizationAdminLevel: () => true,
      getOrganizationRoleDefinitions: async () => {
        calls.push('roles');
        if (!ready) throw new Error('Synthetic failure');
        return { roles: [{ key: 'CHIEF_ADMIN', label: 'Chief Admin', allowed_admin_levels: ['FULL_ADMIN'] }],
          admin_levels: [{ key: 'FULL_ADMIN', label: 'Full Admin' }] };
      },
      fetchAccessibleOrganizationPharmacies: async (id) => { calls.push(`pharmacies:${id}`); return []; },
      getOrganizationMemberships: async ({ organization }) => { calls.push(`members:${organization}`); return []; },
      inviteOrgUser: async () => { assert.fail('Retry must not send an invitation'); },
    },
  }).default;
  const prior = await scheduler.settle(Screen);
  const state = prior.find((node) => node.type === 'ContentState');
  assert.equal(state.props.actionLabel, 'Retry invitation options');
  assert.equal(prior.some((node) => node.type === 'TextInput' && node.props.label === 'Email'), false);
  ready = true;
  state.props.onAction();
  const recovered = await scheduler.settle(Screen);
  assert.ok(recovered.some((node) => node.type === 'TextInput' && node.props.label === 'Email'));
  assert.deepEqual(calls, ['roles', 'pharmacies:301', 'roles', 'pharmacies:301', 'members:301']);
});

// Execute the shipped LoginScreen and TextField: native events are isolated; each opening of the
// FasterSignInSheet is recorded in state.alerts with its Not now / Enable actions.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, load, jsx, deferred } = require('./m4-notification-harness.cjs');

const sharedPolicy = load('../shared-core/src/policy/accessPolicy.ts', {
  '../constants/capabilities': load('../shared-core/src/constants/capabilities.ts', {}),
  '../constants/roles': load('../shared-core/src/constants/roles.ts', {}),
});
const admin = { id: 22, pharmacy_id: 102, admin_level: 'MANAGER', capabilities: ['MANAGE_ROSTER'] };
const organization = { organization_id: 5, role: 'REGION_ADMIN', status: 'ACCEPTED', is_active: true };
const owner = { id: 1, role: 'OWNER', email: 'owner@example.test', is_mobile_verified: true, admin_assignments: [admin] };
const dual = { id: 1, role: 'PHARMACIST', email: 'worker@example.test', is_mobile_verified: true, memberships: [organization], admin_assignments: [admin] };
function personaStore(seed = []) {
  const values = new Map(seed), reads = [], writes = [];
  const storage = {
    getItem: async key => { reads.push(key); return values.get(key) ?? null; },
    setItem: async (key, value) => { writes.push([key, value]); values.set(key, value); },
  };
  const persona = load('utils/mobilePersona.ts', {
    '@react-native-async-storage/async-storage': storage,
    '@chemisttasker/shared-core': sharedPolicy,
  });
  return { persona, values, reads, writes };
}

function harness({ available = true, saved = null, verified = true, returnTo, expiredSession, user, store = personaStore(), ownerNextPath = null, captchaSiteKey } = {}) {
  const hooks = createHookScheduler();
  const state = { user: user ?? { id: 1, email: 'first@example.test', role: 'PHARMACIST', is_mobile_verified: verified }, generation: 0,
    alerts: [], routes: [], logins: [], credentials: [], enables: [], authentications: 0, storedLogins: 0,
    authenticate: async () => true,
    availability: async () => ({ available, label: 'device PIN or passcode' }) };
  const router = { canGoBack: () => false, replace: route => state.routes.push(route), push: route => state.routes.push(route) };
  const common = { react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' } };
  const native = {
    Modal: 'Modal', Platform: { OS: 'ios' }, Text: 'Text', View: 'View', StyleSheet: { create: value => value } };
  const tokens = load('constants/tokens.ts', { 'react-native': native });
  const guardedModal = load('components/security/GuardedModal.tsx', {
    ...common, 'react-native': native,
    'react-native-paper': { Button: 'PaperButton', Text: 'PaperText' },
    'react-native-paper-dates': { DatePickerInput: 'DatePickerInput', DatePickerModal: 'DatePickerModal', TimePickerModal: 'TimePickerModal' },
    '@/context/AuthContext': { useAuth: () => ({ user: null }) },
    '@/utils/appLock': {
      useAppLockState: () => ({ isLocked: Boolean(state.appLocked), activeUserId: null, status: 'ready' }),
      getAppLockActions: () => null,
    },
    '@/constants/tokens': tokens,
    '@/components/ui/BrandLoader': { BrandLoader: 'BrandLoader' },
  });
  const Component = load('app/login.tsx', {
    ...common, 'react-native': native,
    '@/components/security/GuardedModal': guardedModal,
    'expo-router': { useRouter: () => router, useLocalSearchParams: () => ({ returnTo }) },
    'react-native-webview': { WebView: 'WebView' }, 'lucide-react-native': { Fingerprint: 'Fingerprint' },
    '../context/AuthContext': { useAuth: () => ({
      expiredSession,
      loginWithCredentials: async (email, password) => { state.logins.push(email); state.credentials.push({ email, password }); return state.loginResult?.() ?? { user: state.user, generation: state.generation }; },
      completeTwoFactor: async () => { throw Error('Unexpected two-factor submission'); },
      loginWithStoredSession: async () => { state.storedLogins++; return state.user; },
    }) },
    '../components/AuthLayout': { __esModule: true, default: 'AuthLayout', AuthLink: 'AuthLink', AuthNotice: 'AuthNotice', AuthPrompt: 'AuthPrompt' },
    '@/components/ui': { Button: 'Button', TextField: 'TextField' },
    '@/features/auth/FasterSignInSheet': { FasterSignInSheet: 'FasterSignInSheet' },
    '@/constants/tokens': tokens,
    '@/features/explore/webLinks': { openWebPage: async () => {} },
    '@/utils/authReturnRoute': load('utils/authReturnRoute.ts', {}),
    '@chemisttasker/shared-core': { SESSION_ENDED_MESSAGE: 'Session ended', rememberRegistrationCorrection: () => {} },
    '../utils/nativeIdentityTransport': { nativeIdentityTransport: {} },
    '../utils/ownerSetup': { getOwnerSetupStatus: async () => ({ nextPath: ownerNextPath }) },
    '../utils/mobilePersona': store.persona,
    '../utils/authSession': { getSessionGeneration: () => state.generation, getExpiredPostingDestination: () => null },
    '../utils/biometricAuth': {
      getBiometricAvailability: () => state.availability(), getSavedBiometricUser: async () => saved,
      enableBiometricLogin: async user => state.enables.push(user), disableBiometricLogin: async () => {},
      authenticateWithBiometrics: async () => { state.authentications++; return state.authenticate(); },
    },
  }, { process: { env: { EXPO_PUBLIC_RECAPTCHA_SITE_KEY: captchaSiteKey } } }).default;
  let nodes = [], sheetOpen = false;
  const settle = async () => {
    nodes = await hooks.settle(Component);
    const sheet = nodes.find(row => row.type === 'FasterSignInSheet');
    const open = Boolean(sheet?.props.open);
    if (open && !sheetOpen) state.alerts.push({ account: sheet.props.account, kinds: sheet.props.kinds, buttons: [
      { text: 'Not now', onPress: sheet.props.onNotNow }, { text: 'Enable', onPress: sheet.props.onEnable }] });
    sheetOpen = open;
    return nodes;
  };
  const press = async (label, type = 'Button') => {
    const node = nodes.find(row => row.type === type && row.props.label === label);
    assert.ok(node, label); assert.notEqual(node.props.disabled, true); node.props.onPress(); await settle();
  };
  const login = async () => {
    await settle();
    for (const [label, value] of [['Email', state.user.email], ['Password', 'SyntheticPassword1234']]) {
      nodes.find(row => row.type === 'TextField' && row.props.label === label).props.onChangeText(value); await settle();
    }
    await press('Sign in');
  };
  const decline = async () => { state.alerts.at(-1).buttons.find(button => button.text === 'Not now').onPress(); await settle(); };
  const field = label => nodes.find(row => row.type === 'TextField' && row.props.label === label);
  return { state, settle, press, login, decline, field, unmount: hooks.unmount };
}

test('keyboard Next focuses the secure password input and Go submits both credentials once', async () => {
  const h = harness(); await h.settle();
  assert.equal(h.field('Email').props.testID, 'login-email-input');
  assert.equal(h.field('Password').props.testID, 'login-password-input');
  assert.equal(h.field('Email').props.focusedTestID, 'login-email-input-focused');
  assert.equal(h.field('Password').props.focusedTestID, 'login-password-input-focused');
  assert.equal(h.field('Password').props.secure, true);
  assert.equal(h.field('Email').props.submitBehavior, 'submit');
  let focusCount = 0;
  h.field('Password').props.ref.current = { focus: () => { focusCount++; } };
  h.field('Email').props.onChangeText('KEYBOARD@EXAMPLE.TEST'); await h.settle();
  h.field('Email').props.onSubmitEditing();
  assert.equal(focusCount, 1, 'The existing native Next action must focus the password ref.');
  h.field('Password').props.onChangeText('SyntheticKeyboard1234'); await h.settle();
  h.field('Password').props.onSubmitEditing(); await h.settle();
  assert.deepEqual(h.state.credentials, [{ email: 'keyboard@example.test', password: 'SyntheticKeyboard1234' }]);
  assert.equal(h.state.alerts.length, 1); assert.equal(h.state.routes.length, 0);
  h.field('Password').props.onSubmitEditing(); await h.settle();
  assert.equal(h.state.logins.length, 1, 'A second Go while enrollment is pending cannot start another login.');
  await h.decline(); assert.equal(h.state.routes[0], '/pharmacist/dashboard'); h.unmount();
});

function textFieldHarness(props) {
  const hooks = createHookScheduler();
  const forwardedRef = { current: null };
  const TextField = load('components/ui/TextField.tsx', {
    react: { ...hooks.react, forwardRef: render => values => render(values, forwardedRef) },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Text: 'Text', TextInput: 'TextInput', View: 'View', StyleSheet: { create: value => value } },
    'lucide-react-native': { Eye: 'Eye', EyeOff: 'EyeOff' },
    './ScalePressable': { ScalePressable: 'ScalePressable' },
    '@/constants/tokens': {
      colors: { status: { red: { solid: 'red', bg: 'pink', fg: 'red' } } },
      font: { inter: { medium: 'medium', regular: 'regular' } }, radius: {}, space: {},
      touch: { min: 44 }, type: { labelLarge: { fontSize: 16 }, bodySmall: { fontSize: 12, lineHeight: 16 } },
    },
  }).TextField;
  const Component = () => jsx(TextField, props);
  let nodes = [];
  const settle = async () => { nodes = await hooks.settle(Component); };
  const input = () => nodes.find(row => row.type === 'TextInput');
  return { settle, input, forwardedRef, unmount: hooks.unmount };
}

test('the focus observation appears only after a native focus event and clears on blur', async () => {
  const events = [];
  const h = textFieldHarness({ label: 'Email', testID: 'login-email-input',
    focusedTestID: 'login-email-input-focused', value: 'synthetic@example.test',
    onFocus: event => events.push(['focus', event]), onBlur: event => events.push(['blur', event]),
    onChangeText: value => events.push(['change', value]),
  });
  await h.settle();
  assert.equal(h.input().props.testID, 'login-email-input');
  h.input().props.onChangeText('typed@example.test'); await h.settle();
  assert.equal(h.input().props.testID, 'login-email-input', 'A value or completed input command is not focus evidence.');
  const nativeEvent = { nativeEvent: { target: 31 } };
  h.input().props.onFocus(nativeEvent); await h.settle();
  assert.equal(h.input().props.testID, 'login-email-input-focused');
  assert.equal(h.input().props.focusedTestID, undefined, 'The custom observation prop is not forwarded to native TextInput.');
  h.input().props.onBlur(nativeEvent); await h.settle();
  assert.equal(h.input().props.testID, 'login-email-input', 'A stale focus observation cannot survive native blur.');
  assert.deepEqual(events, [['change', 'typed@example.test'], ['focus', nativeEvent], ['blur', nativeEvent]]);
  h.unmount();
});

test('focus observation preserves secure input, native ref, and submit callback without exposing a value', async () => {
  let submitted = 0;
  const h = textFieldHarness({ label: 'Password', testID: 'login-password-input',
    focusedTestID: 'login-password-input-focused', secure: true, value: 'SyntheticSecret1234',
    onSubmitEditing: () => { submitted++; }, returnKeyType: 'go', autoComplete: 'current-password',
  });
  await h.settle();
  assert.equal(h.input().props.secureTextEntry, true);
  assert.equal(h.input().props.ref, h.forwardedRef);
  h.input().props.onFocus({ nativeEvent: { target: 32 } }); await h.settle();
  assert.equal(h.input().props.testID, 'login-password-input-focused');
  assert.equal(h.input().props.secureTextEntry, true);
  assert.equal(h.input().props.value, 'SyntheticSecret1234');
  assert.equal(h.input().props.autoComplete, 'current-password');
  assert.equal(h.input().props.returnKeyType, 'go');
  h.input().props.onSubmitEditing(); assert.equal(submitted, 1);
  h.unmount();
});

test('fields without an explicit focus observation retain their original native ID', async () => {
  const h = textFieldHarness({ label: 'Other input', testID: 'existing-input' });
  await h.settle();
  h.input().props.onFocus({ nativeEvent: { target: 33 } }); await h.settle();
  assert.equal(h.input().props.testID, 'existing-input');
  h.input().props.onBlur({ nativeEvent: { target: 33 } }); await h.settle();
  assert.equal(h.input().props.testID, 'existing-input'); h.unmount();
});

test('a missed password input stays a validation failure before authentication or enrollment', async () => {
  const h = harness(); await h.settle();
  h.field('Email').props.onChangeText('native-smoke@example.test'); await h.settle();
  await h.press('Sign in');
  const nodes = await h.settle();
  assert.ok(nodes.some(row => row.type === 'AuthNotice' && row.props.message === 'Please enter both email and password'));
  assert.equal(h.state.logins.length, 0); assert.equal(h.state.alerts.length, 0); assert.equal(h.state.routes.length, 0);
  h.unmount();
});

test('actual Login CAPTCHA sheet stays open under app lock and supports dismissal after unlock', async t => {
  const h = harness({ captchaSiteKey: 'synthetic-site-key' });
  t.after(h.unmount);
  h.state.loginResult = () => Promise.reject({ payload: { captcha_required: true, detail: 'Complete verification.' } });
  await h.login();
  let nodes = await h.settle();
  const modal = () => nodes.find(row => row.type === 'Modal');
  assert.equal(modal().props.visible, false);
  await h.press('Complete verification check', 'AuthLink');
  nodes = await h.settle();
  assert.equal(modal().props.visible, true);
  h.state.appLocked = true;
  nodes = await h.settle();
  assert.ok(nodes.some(row => row.type === 'View' && row.props.accessibilityLabel === 'ChemistTasker app lock'));
  assert.ok(nodes.some(row => row.type === 'View' && row.props.accessibilityElementsHidden === true
    && row.props.pointerEvents === 'none'));
  modal().props.onRequestClose({});
  nodes = await h.settle();
  assert.equal(modal().props.visible, true);
  h.state.appLocked = false;
  nodes = await h.settle();
  modal().props.onRequestClose({});
  nodes = await h.settle();
  assert.equal(modal().props.visible, false);
  assert.deepEqual(h.state.logins, ['first@example.test']);
  assert.deepEqual(h.state.routes, []);
  assert.deepEqual(h.state.alerts, []);
});

test('Not now is not remembered: new and returning accounts are offered enrollment on fresh password login', async () => {
  const h = harness();
  for (const [id, email] of [[1, 'first@example.test'], [2, 'second@example.test'], [1, 'first@example.test']]) {
    h.state.user = { ...h.state.user, id, email };
    const routed = h.state.routes.length;
    await h.login();
    assert.equal(h.state.alerts.length, routed + 1);
    assert.equal(h.state.alerts.at(-1).account, email);
    assert.deepEqual([...h.state.alerts.at(-1).kinds], ['screenLock']);
    assert.equal(h.state.routes.length, routed, 'The login handler still awaits the enrollment decision.');
    await h.decline();
    assert.equal(h.state.routes.at(-1), '/pharmacist/dashboard');
  }
  assert.equal(h.state.enables.length, 0); assert.equal(h.state.authentications, 0); h.unmount();
});

test('delayed native availability may present enrollment after credentials have already succeeded', async () => {
  const destination = '/admin-invitations';
  const h = harness({ returnTo: destination }); await h.settle();
  const delayed = deferred(); h.state.availability = () => delayed.promise;
  await h.login(); assert.equal(h.state.logins.length, 1); assert.equal(h.state.alerts.length, 0);
  assert.equal(h.state.routes.length, 0);
  delayed.resolve({ available: true, label: 'device PIN or passcode' }); await h.settle();
  assert.equal(h.state.alerts.length, 1); assert.equal(h.state.routes.length, 0);
  await h.decline(); assert.equal(h.state.routes[0], destination); h.unmount();
});

test('an unavailable device skips enrollment, so the strict observation is scoped to the evidenced iOS simulator', async () => {
  const h = harness({ available: false }); await h.login();
  assert.equal(h.state.alerts.length, 0); assert.equal(h.state.routes[0], '/pharmacist/dashboard'); h.unmount();
});

test('unverified mobile accounts route to verification without enrollment', async () => {
  const h = harness({ verified: false }); await h.login();
  assert.equal(h.state.alerts.length, 0); assert.equal(h.state.routes[0].pathname, '/mobile-verify'); h.unmount();
});

test('saved-session biometric sign-in does not offer enrollment again', async () => {
  const h = harness({ saved: { id: 1, email: 'first@example.test' } }); await h.settle();
  await h.press('Sign in with device PIN or passcode');
  assert.equal(h.state.alerts.length, 0); assert.equal(h.state.storedLogins, 1);
  assert.equal(h.state.authentications, 1); assert.equal(h.state.routes[0], '/pharmacist/dashboard'); h.unmount();
});

test('GM27-Q04 fresh credential login reopens the exact allowed delegated or organisation workspace without a preference write', async () => {
  for (const [user, recorded, route] of [
    [owner, 'ADMIN:22', '/admin'],
    [dual, 'ORGANIZATION', '/organization/dashboard'],
    [dual, 'ROLE:PHARMACIST', '/pharmacist/dashboard'],
    [{ ...dual, memberships: [] }, 'ORGANIZATION', '/pharmacist/dashboard'],
    [{ ...owner, admin_assignments: [] }, 'ADMIN:22', '/owner/dashboard'],
  ]) {
    const store = personaStore([['ct-active-persona:1', recorded], ['ct-active-persona:2', 'ADMIN:99']]);
    const h = harness({ available: false, user, store });
    await h.login();
    assert.deepEqual(h.state.routes, [route]);
    assert.deepEqual(store.reads, ['ct-active-persona:1']);
    assert.deepEqual(store.writes, []);
    h.unmount();
  }
});

test('GM27-Q04 verification, required setup and an approved return link keep precedence without resetting a saved workspace', async () => {
  for (const [user, setup, returnTo, expected] of [
    [{ ...owner, is_mobile_verified: false }, '/setup/owner/pharmacies', '/personal-calendar', { pathname: '/mobile-verify', params: { returnTo: '/personal-calendar' } }],
    [owner, '/setup/owner/pharmacies', '/personal-calendar', '/setup/owner/pharmacies'],
    [owner, null, '/personal-calendar', '/personal-calendar'],
    [owner, null, 'https://evil.example/link', '/admin'],
  ]) {
    const store = personaStore([['ct-active-persona:1', 'ADMIN:22']]);
    const h = harness({ available: false, user, ownerNextPath: setup, returnTo, store });
    await h.login();
    assert.deepEqual(JSON.parse(JSON.stringify(h.state.routes)), [expected]);
    assert.deepEqual(store.writes, []);
    h.unmount();
  }
});

test('GM27-Q04 cold app reopens an eligible account-only workspace, then falls back on revocation', async () => {
  for (const [user, stored, setup, expected, expiredSession] of [
    [owner, 'ADMIN:22', null, '/admin'],
    [owner, 'ADMIN:22', null, null, { returnTo: '/owner/post-shift?edit=51' }],
    [owner, 'ADMIN:22', '/setup/owner/pharmacies', '/setup/owner/pharmacies'],
    [dual, 'ORGANIZATION', null, '/organization/dashboard'],
    [{ ...dual, memberships: [{ ...organization, is_active: false }] }, 'ORGANIZATION', null, '/pharmacist/dashboard'],
    [{ ...dual, id: 2 }, 'ORGANIZATION', null, '/pharmacist/dashboard'],
    [{ ...owner, is_mobile_verified: false }, 'ADMIN:22', null, '/mobile-verify'],
  ]) {
    const store = personaStore([['ct-active-persona:1', stored]]), engine = createHookScheduler(), calls = [];
    const router = { replace: route => calls.push(route) };
    const Screen = load('app/index.tsx', {
      react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
      'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: x => x } },
      'expo-router': { useRouter: () => router },
      'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
      'react-native-reanimated': { default: { View: 'View' }, __esModule: true, useReducedMotion: () => true },
      './welcome': 'Welcome', '../components/ui': { BrandLoader: 'BrandLoader' },
      '../context/AuthContext': { useAuth: () => ({ user, isLoading: false, expiredSession }) },
      '../utils/ownerSetup': { getOwnerSetupStatus: async () => ({ nextPath: setup }) },
      '../utils/mobilePersona': store.persona,
      '../constants/tokens': { colors: {}, space: {} }, '../constants/motion': { durations: {} },
    }).default;
    await engine.settle(Screen);
    assert.deepEqual(calls, expected ? [expected] : []);
    assert.deepEqual(store.writes, []);
    engine.unmount();
  }
});

test('GM27-Q04 organisation choice persists only for a current eligible account and verifies when reopened', async () => {
  const s = personaStore([['ct-active-persona', 'ORGANIZATION']]);
  assert.equal(await s.persona.selectOrganizationPersona(dual), '/organization/dashboard');
  assert.equal(await s.persona.resolveInitialWorkspace(dual), '/organization/dashboard');
  assert.equal(await s.persona.resolveInitialWorkspace({ ...dual, memberships: [{ ...organization, status: 'REVOKED' }] }), '/pharmacist/dashboard');
  assert.equal(await s.persona.selectOrganizationPersona({ ...dual, memberships: [] }), null);
  assert.equal(await s.persona.resolveInitialWorkspace({ ...dual, id: 2 }), '/pharmacist/dashboard');
  assert.equal(await s.persona.readPersonaSelection({ ...dual, id: undefined }), null);
  assert.deepEqual(s.writes, [['ct-active-persona:1', 'ORGANIZATION']]);
  assert.deepEqual([...new Set(s.reads)], ['ct-active-persona:1', 'ct-active-persona:2']);
});

test('GM27-Q04 a delayed sign-in completion does not navigate after the current session changes', async () => {
  const h = harness({ user: owner });
  await h.login();
  assert.equal(h.state.alerts.length, 1);
  h.state.generation++;
  await h.decline();
  assert.deepEqual(h.state.routes, []);
  h.unmount();
});

test('GM27-Q04 the actual workspace switch persists Organization before reloading its separate scope', async () => {
  const store = personaStore([['ct-active-persona:1', 'ROLE:PHARMACIST']]), steps = [];
  let user = dual, generation = 1, next;
  const { usePersonaSwitch } = load('roles/shared/dashboard/dashboardScope.tsx', {
    react: {}, 'react/jsx-runtime': {}, 'react-native': { StyleSheet: { create: x => x } }, 'react-native-paper': {},
    '@/components/ui/BrandActivityIndicator': {}, '@/constants/tokens': require('./tokens-fixture.cjs'),
    'expo-router': { usePathname: () => '/pharmacist/dashboard', useRouter: () => ({ replace: route => steps.push(route) }) },
    '@chemisttasker/shared-core': sharedPolicy, '@/context/AuthContext': { useAuth: () => ({ user }) },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ reloadWorkspace: async () => steps.push(await store.persona.resolveWorkspacePersona(user)) }) },
    '@/utils/authSession': { getSessionGeneration: () => generation },
    '@/roles/shared/forms/UnsavedChangesRegistryProvider': { useUnsavedChangesRegistry: () => ({ requestNavigation: fn => { next = fn; } }) },
    '@/roles/shared/shifts/shiftSurface': {}, '@/utils/mobilePersona': store.persona,
  });
  const switcher = usePersonaSwitch();
  assert.equal(switcher.canSwitchToOrg, true);
  switcher.openOrganizationWorkspace();
  await next();
  assert.deepEqual(steps, ['ORGANIZATION', '/organization/dashboard']);
  switcher.openOrganizationWorkspace(); generation++; user = { ...dual, id: 2 };
  await next();
  assert.deepEqual(steps, ['ORGANIZATION', '/organization/dashboard']);
  assert.equal(store.values.get('ct-active-persona:2'), undefined);
});

test('GM27-Q04 outdated persona-scope reads cannot reattach another account’s pharmacy', async () => {
  const engine = createHookScheduler(), delayed = deferred();
  const store = personaStore([['ct-active-persona:1', 'ORGANIZATION'], ['ct-active-persona:2', 'ADMIN:22']]);
  let generation = 1, user = dual;
  const requests = [];
  const { WorkspaceProvider } = load('context/WorkspaceContext.tsx', {
    react: { ...engine.react, createContext: () => ({ Provider: 'WorkspaceProvider' }) },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@react-native-async-storage/async-storage': { multiGet: async keys => {
      requests.push([...keys]);
      return requests.length === 1 ? delayed.promise : keys.map(key => [key, key.endsWith(':pharmacy-id') ? '802' : null]);
    } },
    './AuthContext': { useAuth: () => ({ user, isLoading: false }) },
    '@chemisttasker/shared-core': { ...sharedPolicy, hasVerifiedWorkerProfile: () => true },
    '@/utils/mobilePersona': store.persona,
    '@/utils/authSession': { getSessionGeneration: () => generation },
  });
  const Screen = () => jsx(WorkspaceProvider, {});
  const first = await engine.settle(Screen);
  const stale = first.find(node => node.type === 'WorkspaceProvider').props.value;
  assert.match(requests[0][0], /:1:ORGANIZATION:workspace$/);
  generation++; user = { ...dual, id: 2, memberships: [], admin_assignments: [] };
  const latest = await engine.settle(Screen);
  assert.match(requests[1][0], /:2:ROLE:PHARMACIST:workspace$/);
  assert.equal(latest.find(node => node.type === 'WorkspaceProvider').props.value.selectedPharmacyId, 802);
  delayed.resolve([['workspace', 'internal'], ['pharmacy-id', '501'], ['pharmacy-name', 'Old account pharmacy']]);
  const after = await engine.settle(Screen);
  const current = after.find(node => node.type === 'WorkspaceProvider').props.value;
  assert.equal(current.selectedPharmacyId, 802);
  assert.notEqual(current.selectedPharmacyName, 'Old account pharmacy');
  await stale.reloadWorkspace();
  await stale.setSelectedPharmacyId(501);
  await stale.setSelectedPharmacyName('Old account pharmacy');
  const present = (await engine.settle(Screen)).find(node => node.type === 'WorkspaceProvider').props.value;
  assert.equal(requests.length, 2);
  assert.equal(present.selectedPharmacyId, 802);
  assert.notEqual(present.selectedPharmacyName, 'Old account pharmacy');
  engine.unmount();
});

test('a superseded login result or pending availability never shows the older account', async () => {
  for (const stage of ['result', 'availability']) {
    const h = harness({ user: owner });
    await h.settle();
    const held = deferred(), result = { user: owner, generation: h.state.generation };
    if (stage === 'result') h.state.loginResult = () => held.promise;
    else h.state.availability = () => held.promise;
    await h.login();
    assert.equal(h.state.logins.length, 1);
    assert.equal(h.state.alerts.length, 0);
    h.state.generation++;
    h.state.user = { ...dual, id: 2 };
    held.resolve(stage === 'result' ? result : { available: true, label: 'device PIN or passcode' });
    await h.settle();
    assert.deepEqual(h.state.alerts, [], stage);
    assert.deepEqual(h.state.routes, [], stage);
    assert.deepEqual(h.state.enables, [], stage);
    h.unmount();
  }
});

test('a superseded Enable button or pending native device authentication cannot enroll the older account', async () => {
  for (const stage of ['before tap', 'native authentication']) {
    const h = harness({ user: owner });
    const held = deferred();
    h.state.authenticate = () => held.promise;
    await h.login();
    const enable = h.state.alerts[0].buttons.find(button => button.text === 'Enable');
    if (stage === 'native authentication') {
      enable.onPress();
      assert.equal(h.state.authentications, 1);
    }
    h.state.generation++;
    h.state.user = { ...dual, id: 2 };
    if (stage === 'before tap') enable.onPress();
    held.resolve(true);
    await h.settle();
    assert.equal(h.state.authentications, stage === 'native authentication' ? 1 : 0, stage);
    assert.deepEqual(h.state.enables, [], stage);
    assert.deepEqual(h.state.routes, [], stage);
    h.unmount();
  }
});

test('explicit Enable still enrolls the exact current signed-in account', async () => {
  const h = harness({ user: owner });
  await h.login();
  h.state.alerts[0].buttons.find(button => button.text === 'Enable').onPress();
  await h.settle();
  assert.equal(h.state.authentications, 1);
  assert.deepEqual(h.state.enables.map(entry => ({ ...entry })), [{ id: owner.id, email: owner.email, name: owner.email }]);
  assert.deepEqual(h.state.routes, ['/owner/dashboard']);
  h.unmount();
});

test('GM01-Q08 explains a forced expiry and resumes from the auth context when login query params are absent', async () => {
  const destination = '/owner/post-shift?edit=51';
  const h = harness({ available: false, user: owner, expiredSession: { returnTo: destination } });
  const nodes = await h.settle();
  assert.ok(nodes.some(row => row.type === 'AuthNotice' && row.props.tone === 'info' && row.props.message === 'Session ended'));
  await h.login();
  assert.deepEqual(h.state.routes, [destination]);
  h.unmount();
});

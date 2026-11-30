// Execute the shipped LoginScreen and TextField: native events and alert transport are isolated.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, load, jsx, deferred } = require('./m4-notification-harness.cjs');

function harness({ available = true, saved = null, verified = true, returnTo } = {}) {
  const hooks = createHookScheduler();
  const state = { user: { id: 1, email: 'first@example.test', role: 'PHARMACIST', is_mobile_verified: verified },
    alerts: [], routes: [], logins: [], credentials: [], enables: [], authentications: 0, storedLogins: 0,
    availability: async () => ({ available, label: 'device PIN or passcode' }) };
  const router = { canGoBack: () => false, replace: route => state.routes.push(route), push: route => state.routes.push(route) };
  const Component = load('app/login.tsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { Alert: { alert: (title, body, buttons, options) => state.alerts.push({ title, body, buttons, options }) },
      Modal: 'Modal', Text: 'Text', View: 'View', StyleSheet: { create: value => value } },
    'expo-router': { useRouter: () => router, useLocalSearchParams: () => ({ returnTo }) },
    'react-native-webview': { WebView: 'WebView' }, 'lucide-react-native': { Fingerprint: 'Fingerprint' },
    '../context/AuthContext': { useAuth: () => ({
      loginWithCredentials: async (email, password) => { state.logins.push(email); state.credentials.push({ email, password }); return state.user; },
      completeTwoFactor: async () => { throw Error('Unexpected two-factor submission'); },
      loginWithStoredSession: async () => { state.storedLogins++; return state.user; },
    }) },
    '../components/AuthLayout': { __esModule: true, default: 'AuthLayout', AuthLink: 'AuthLink', AuthNotice: 'AuthNotice', AuthPrompt: 'AuthPrompt' },
    '@/components/ui': { Button: 'Button', TextField: 'TextField' },
    '@/constants/tokens': { colors: { textSecondary: 'grey' }, font: { inter: { regular: 'regular' } },
      space: { xxs: 4, lg: 16 }, type: { bodySmall: { fontSize: 12, lineHeight: 16 } } },
    '@/features/explore/webLinks': { openWebPage: async () => {} },
    '@/utils/authReturnRoute': load('utils/authReturnRoute.ts', {}),
    '@chemisttasker/shared-core': { SESSION_ENDED_MESSAGE: 'Session ended', rememberRegistrationCorrection: () => {} },
    '../utils/nativeIdentityTransport': { nativeIdentityTransport: {} },
    '../utils/ownerSetup': { getOwnerSetupStatus: async () => ({ nextPath: null }) },
    '../utils/mobilePersona': { hasOrganizationAccess: () => false, selectRolePersona: async () => {},
      resolveInitialWorkspace: async () => '/pharmacist/dashboard' },
    '../utils/biometricAuth': {
      getBiometricAvailability: () => state.availability(), getSavedBiometricUser: async () => saved,
      enableBiometricLogin: async user => state.enables.push(user), disableBiometricLogin: async () => {},
      authenticateWithBiometrics: async () => { state.authentications++; return true; },
    },
  }, { process: { env: {} } }).default;
  let nodes = [];
  const settle = async () => (nodes = await hooks.settle(Component));
  const press = async label => {
    const node = nodes.find(row => row.type === 'Button' && row.props.label === label);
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

test('Not now is not remembered: new and returning accounts are offered enrollment on fresh password login', async () => {
  const h = harness();
  for (const [id, email] of [[1, 'first@example.test'], [2, 'second@example.test'], [1, 'first@example.test']]) {
    h.state.user = { ...h.state.user, id, email };
    const routed = h.state.routes.length;
    await h.login();
    assert.equal(h.state.alerts.length, routed + 1);
    assert.equal(h.state.alerts.at(-1).title, 'Use device authentication for this account?');
    assert.ok(h.state.alerts.at(-1).body.includes(email));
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

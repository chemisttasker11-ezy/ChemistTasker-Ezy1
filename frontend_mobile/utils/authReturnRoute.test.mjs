import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const transpile = (sourcePath) =>
  ts.transpileModule(readFileSync(new URL(sourcePath, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;

const authReturnExports = {};
vm.runInNewContext(transpile('./authReturnRoute.ts'), { exports: authReturnExports, URLSearchParams });
const { sanitizeReturnTo } = authReturnExports;

test('offer requirement sign-in restoration reconstructs only a finite exact current-offer route', () => {
  assert.equal(sanitizeReturnTo('/offer-requirements/18'), '/offer-requirements/18');
  assert.equal(sanitizeReturnTo('/offer-requirements/18?id=999&action=confirm'), '/offer-requirements/18');
  for (const path of ['/offer-requirements/0', '/offer-requirements/018', '/offer-requirements/9007199254740992',
    '/offer-requirements/%31%38', '/offer-requirements/18/', '/offer-requirements/18/confirm', '//evil.test/offer-requirements/18']) {
    assert.equal(sanitizeReturnTo(path), null, path);
  }
});

test('limited share link survives canonical sign-in without permitting arbitrary return routes', () => {
  assert.equal(sanitizeReturnTo('/shifts/link?token=5bb7b062-c793-40d3-b322-85e13c26e631'), '/shifts/link?token=5bb7b062-c793-40d3-b322-85e13c26e631');
  assert.equal(sanitizeReturnTo('/shifts/link/other?token=secret'), null);
  assert.equal(sanitizeReturnTo('/shifts/link?token=ok&redirect=evil'), '/shifts/link?token=ok');
});

test('allows valid existing membership apply, admin-invitations, and explore routes', () => {
  assert.equal(sanitizeReturnTo('/membership/apply/token123'), '/membership/apply/token123');
  assert.equal(sanitizeReturnTo('/admin-invitations'), '/admin-invitations');
  assert.equal(sanitizeReturnTo('/explore'), '/explore');
  assert.equal(sanitizeReturnTo('/explore/posts/valid-article-slug_42'), '/explore/posts/valid-article-slug_42');
});

test('preserves safe query params and strips fragment junk', () => {
  assert.equal(
    sanitizeReturnTo('/membership/apply/tok1?referral_code=REF1&source=email#heading'),
    '/membership/apply/tok1?referral_code=REF1&source=email'
  );
  assert.equal(sanitizeReturnTo('/admin-invitations?referral_code=ADM42'), '/admin-invitations?referral_code=ADM42');
});

test('rejects external, protocol-relative, backslash, traversal, control chars and escapes', () => {
  for (const bad of [
    'https://evil.com', 'http://evil.com', '//evil.com', '\\evil.com', '/\\evil.com',
    '/membership/apply/tok/../../secret', '/membership/apply/%2e%2e', '/membership/apply/%2f%2fevil',
    '/membership/apply/%5cevil', '/membership/apply/tok%00', '/membership/apply/%252e',
    '/explore/art%255c', '/explore/%zz', '/admin\x00invitations', '/admin-invitations\x1f',
  ]) {
    assert.equal(sanitizeReturnTo(bad), null, `expected rejection of: ${bad}`);
  }
});

function createComponentHarness(Component) {
  let hooks = [], hookIndex = 0, tree = null;
  const replaced = [];
  const router = { replace: (to) => replaced.push(to), back: () => {}, canGoBack: () => true, push: () => {} };
  const React = {
    useState: (init) => {
      const idx = hookIndex++;
      if (hooks[idx] === undefined) hooks[idx] = typeof init === 'function' ? init() : init;
      return [hooks[idx], (v) => { hooks[idx] = typeof v === 'function' ? v(hooks[idx]) : v; render(); }];
    },
    useRef: (init) => { const idx = hookIndex++; if (!hooks[idx]) hooks[idx] = { current: init }; return hooks[idx]; },
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
  };
  const render = () => { hookIndex = 0; tree = Component(); return tree; };
  const find = (node, predicate) => {
    if (!node || typeof node !== 'object') return null;
    if (predicate(node)) return node;
    const ch = Array.isArray(node.props?.children) ? node.props.children : [node.props?.children];
    for (const c of ch.flat(Infinity)) { const res = find(c, predicate); if (res) return res; }
    return null;
  };
  return { React, render, getTree: () => tree, find, replaced, router };
}

function loadHarness(sourcePath, modules = {}) {
  let harness;
  const react = {
    useState: (...args) => harness.React.useState(...args),
    useRef: (...args) => harness.React.useRef(...args),
    createElement: (...args) => harness.React.createElement(...args),
    __esModule: true,
  };
  react.default = react;
  modules.react = react;
  if (!modules['expo-router']) modules['expo-router'] = {};
  modules['expo-router'].useRouter = () => harness.router;

  const exports = {};
  vm.runInNewContext(transpile(sourcePath), { exports, React: react, require: (id) => modules[id] || {}, console });
  harness = createComponentHarness(exports.default);
  harness.render();
  return harness;
}

test('ResetPasswordScreen actual handler: truerejectreset renders reset error', async () => {
  let resetCalled = false;
  const modules = {
    '@chemisttasker/shared-core': { passwordResetConfirm: async () => { resetCalled = true; throw new Error('Token expired'); } },
    '../context/AuthContext': { useAuth: () => ({ logout: async () => {} }) },
    'expo-router': { useLocalSearchParams: () => ({ uid: 'u1', token: 't1' }) },
    '@/components/ui': { TextField: 'TextField', Button: 'Button' },
    '../components/AuthLayout': { default: (p) => p.children, AuthNotice: 'AuthNotice', AuthLink: 'AuthLink', __esModule: true },
    '@/constants/tokens': { space: { md: 8 } },
    'react-native': { View: 'View' },
  };
  const harness = loadHarness('../app/reset-password.tsx', modules);

  harness.find(harness.getTree(), n => n.props?.label === 'New password').props.onChangeText('secret123');
  harness.find(harness.getTree(), n => n.props?.label === 'Confirm new password').props.onChangeText('secret123');
  await harness.find(harness.getTree(), n => n.props?.label === 'Reset password').props.onPress();
  await new Promise(r => setTimeout(r, 0));

  assert.equal(resetCalled, true);
  const notice = harness.find(harness.getTree(), n => n.type === 'AuthNotice');
  assert.equal(notice?.props?.tone, 'error');
  assert.equal(notice?.props?.message, 'Token expired');
});

test('ResetPasswordScreen actual handler: ackreset/rejectlogout shows honest notice and login action', async () => {
  let logoutAttempted = false;
  const modules = {
    '@chemisttasker/shared-core': { passwordResetConfirm: async () => ({ ok: true }) },
    '../context/AuthContext': { useAuth: () => ({ logout: async () => { logoutAttempted = true; throw new Error('Cookie signout failed'); } }) },
    'expo-router': { useLocalSearchParams: () => ({ uid: 'u1', token: 't1' }) },
    '@/components/ui': { TextField: 'TextField', Button: 'Button' },
    '../components/AuthLayout': { default: (p) => p.children, AuthNotice: 'AuthNotice', AuthLink: 'AuthLink', __esModule: true },
    '@/constants/tokens': { space: { md: 8 } },
    'react-native': { View: 'View' },
  };
  const harness = loadHarness('../app/reset-password.tsx', modules);

  harness.find(harness.getTree(), n => n.props?.label === 'New password').props.onChangeText('secret123');
  harness.find(harness.getTree(), n => n.props?.label === 'Confirm new password').props.onChangeText('secret123');
  await harness.find(harness.getTree(), n => n.props?.label === 'Reset password').props.onPress();
  await new Promise(r => setTimeout(r, 0));

  assert.equal(logoutAttempted, true);
  const notice = harness.find(harness.getTree(), n => n.type === 'AuthNotice');
  assert.equal(notice?.props?.tone, 'info');
  assert.match(notice?.props?.message, /Password updated successfully/);
  const loginBtn = harness.find(harness.getTree(), n => n.props?.label === 'Go to login');
  assert.ok(loginBtn, 'login action must be available on logout failure');
});

test('VerifyOTPScreen actual handler: web success routes login, native success routes mobile-verify', async () => {
  for (const os of ['web', 'ios']) {
    let verifiedEmail = '', clearedCorrection = 0;
    const modules = {
      '@chemisttasker/shared-core': { getRegistrationCorrection: () => null, clearRegistrationCorrection: () => { clearedCorrection++; } },
      '@/utils/authReturnRoute': authReturnExports,
      '../context/AuthContext': { useAuth: () => ({ verifyOTP: async (_, e) => { verifiedEmail = e; } }) },
      'expo-router': { useLocalSearchParams: () => ({ email: 'test@example.com' }) },
      '@/components/ui': { Button: 'Button', TextField: 'TextField' },
      '../components/AuthLayout': { default: (p) => p.children, AuthNotice: 'AuthNotice', AuthLink: 'AuthLink', AuthPrompt: 'AuthPrompt', OtpCodeInput: 'OtpCodeInput', __esModule: true },
      '@/constants/tokens': {
        colors: { textSecondary: '#666' },
        font: { inter: { semiBold: 'sb', regular: 'r' } },
        space: { xs: 4, md: 8 },
        type: { bodyMedium: { fontSize: 14, lineHeight: 20 }, bodySmall: { fontSize: 12, lineHeight: 16 } },
      },
      'react-native': { Platform: { OS: os }, StyleSheet: { create: () => ({}) }, Text: 'Text', View: 'View' },
    };
    const harness = loadHarness('../app/verify-otp.tsx', modules);

    harness.find(harness.getTree(), n => n.type === 'OtpCodeInput').props.onChangeText('123456');
    await harness.find(harness.getTree(), n => n.props?.label === 'Verify').props.onPress();
    await new Promise(r => setTimeout(r, 0));

    assert.equal(verifiedEmail, 'test@example.com');
    assert.equal(clearedCorrection, 1);
    if (os === 'web') {
      assert.deepEqual(JSON.parse(JSON.stringify(harness.replaced[0])), { pathname: '/login', params: { email: 'test@example.com', verified: '1' } });
    } else {
      assert.deepEqual(JSON.parse(JSON.stringify(harness.replaced[0])), { pathname: '/mobile-verify', params: {} });
    }
  }
});

test('R #2 QR reference survives native login return while unsafe query values are stripped',()=>{
  const qr='/explore/talent-board?reference_code=BEN.PUBLIC-77&source=qr#ignore-me';
  assert.equal(sanitizeReturnTo(qr),
    '/explore/talent-board?reference_code=BEN.PUBLIC-77&source=qr');
  assert.equal(sanitizeReturnTo('/explore/talent-board?reference_code=//evil.com'),
    null);
  assert.equal(sanitizeReturnTo('/explore/talent-board?reference_code=FOO%0Abar'),
    '/explore/talent-board');
  for(const bad of ['https://evil.test/explore/talent-board?reference_code=BEN.PUBLIC-77',
    '//evil.test/explore/talent-board', '/explore/%2e%2e/talent-board'])
    assert.equal(sanitizeReturnTo(bad),null,bad);
});

test('cancellation receipts and signed replacement tokens survive sign-in only through finite native paths', () => {
  const id = '826ec7d7-c83f-4d48-a048-ac820087e226';
  const token = 'eyJjYXNlIjoic3ludGhldGljIn0:1vTest:synthetic_signature';
  const referral = `/booking-cancellations/referral?token=${encodeURIComponent(token)}`;
  assert.equal(sanitizeReturnTo(`/booking-cancellations/${id}?worker_id=999`), `/booking-cancellations/${id}`);
  assert.equal(sanitizeReturnTo('/booking-cancellations?pharmacy_id=999'), '/booking-cancellations');
  assert.equal(sanitizeReturnTo('/personal-calendar'), '/personal-calendar');
  assert.equal(sanitizeReturnTo(referral), referral);
  for (const path of ['/booking-cancellations/not-a-uuid', '/booking-cancellations/referral',
    '/booking-cancellations/referral?token=bad', `${referral}&token=other`,
    '/booking-cancellations/referral?token=abc%3A1vTest%3A%2F%2Fevil', '//evil.test/booking-cancellations']) {
    assert.equal(sanitizeReturnTo(path), null, path);
  }
});

test('session return parsing rejects a long invalid suffix without nested-regex backtracking', () => {
  const attack = '/' + 'a'.repeat(20000) + '!';
  assert.equal(vm.runInNewContext('sanitizeReturnTo(attack, "session")', { sanitizeReturnTo, attack }, { timeout: 1000 }), null);
  assert.equal(sanitizeReturnTo('/explorer/shifts/18?tab=confirmed', 'session'), '/explorer/shifts/18?tab=confirmed');
  assert.equal(sanitizeReturnTo('/explorer//shifts', 'session'), null);
});

test('session and limited return routes reject Unicode line separators before trimming or fragment removal', () => {
  for (const separator of ['\u2028', '\u2029']) {
    for (const value of [`/explore${separator}`, `${separator}/explore`, `/explore?role=EXPLORER${separator}`, `/explore#${separator}`]) {
      assert.equal(sanitizeReturnTo(value, 'session'), null, JSON.stringify(value));
      assert.equal(sanitizeReturnTo(value), null, JSON.stringify(value));
    }
  }
});

test('referee capability validation cannot accept a final line terminator', () => {
  for (const separator of ['\n', '\r', '\u2028', '\u2029']) {
    assert.equal(authReturnExports.refereeToken(`referee-v2:valid${separator}`), null);
    assert.equal(authReturnExports.refereeDestination(`referee-v2:valid${separator}`), null);
  }
  assert.equal(authReturnExports.refereeToken('referee-v2:valid'), 'referee-v2:valid');
});

test('unmatched paths are never restored after session expiry; valid routes still preserve query context', () => {
  const { updateSessionReturnRoute, getSessionReturnRoute } = authReturnExports;
  updateSessionReturnRoute('/owner/shifts/7', { id: '7', tab: 'active' }, ['owner', 'shifts', '[id]']);
  assert.equal(getSessionReturnRoute(), '/owner/shifts/7?tab=active');
  updateSessionReturnRoute('/explore/old-notification', { token: 'synthetic' }, ['+not-found']);
  assert.equal(getSessionReturnRoute(), null);
  updateSessionReturnRoute('/personal-calendar', {}, ['personal-calendar']);
  assert.equal(getSessionReturnRoute(), '/personal-calendar');
});

test('actual not-found screen has a loading state and explicit guarded canonical recovery for every persona', () => {
  for (const role of [null, 'OWNER', 'PHARMACIST', 'OTHER_STAFF', 'EXPLORER', 'ORG_ADMIN', 'PHARMACY_MANAGER']) {
    let loading = true;
    let guarded = 0;
    const modules = {
      'react-native': { ScrollView: 'ScrollView', StyleSheet: { create: x => x } },
      'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
      'expo-router': {},
      '@/components/ui/ContentState': { ContentState: 'ContentState' },
      '@/constants/tokens': { colors: { pageBg: '#fff' }, space: { xl: 20 } },
      '@/roles/shared/forms/UnsavedChangesRegistryProvider': { useGuardedNavigation: () => action => { guarded++; action(); } },
      '../context/AuthContext': { useAuth: () => ({ user: role ? { role } : null, isLoading: loading }) },
    };
    const h = loadHarness('../app/+not-found.tsx', modules);
    const state = () => h.find(h.getTree(), node => node.type === 'ContentState').props;
    assert.equal(state().kind, 'loading');
    assert.equal(state().onAction, undefined);
    loading = false;
    h.render();
    assert.equal(state().title, 'Page not found');
    assert.equal(state().kind, 'error');
    assert.equal(state().actionLabel, role ? 'Return to my workspace' : 'Return to home');
    assert.deepEqual(h.replaced, []);
    state().onAction();
    assert.equal(guarded, 1);
    assert.deepEqual(h.replaced, ['/']);
  }
});

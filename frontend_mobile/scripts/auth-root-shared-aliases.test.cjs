const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let ts;
try {
  ts = require('typescript');
} catch {
  ts = require(path.resolve(__dirname, '../node_modules/typescript'));
}

const layoutPath = path.resolve(__dirname, '../app/_layout.tsx');
const layoutSource = fs.readFileSync(layoutPath, 'utf8');
const realReturnRoutes = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../utils/authReturnRoute.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: realReturnRoutes, URLSearchParams });

function extractAuthGateBundle(overrideCodeModifier) {
  const sf = ts.createSourceFile('app/_layout.tsx', layoutSource, ts.ScriptTarget.Latest, true);
  let authGateNode = null;
  let hasAdminAccessNode = null;

  sf.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      if (node.name.text === 'AuthGate') authGateNode = node;
      if (node.name.text === 'hasAdminAccess') hasAdminAccessNode = node;
    }
  });

  assert.ok(authGateNode, 'AuthGate function declaration must exist in app/_layout.tsx AST');
  assert.ok(hasAdminAccessNode, 'hasAdminAccess function declaration must exist in app/_layout.tsx AST');

  const printer = ts.createPrinter();
  let rawBundle = [
    printer.printNode(ts.EmitHint.Unspecified, hasAdminAccessNode, sf),
    printer.printNode(ts.EmitHint.Unspecified, authGateNode, sf),
    'exports.AuthGate = AuthGate;',
    'exports.hasAdminAccess = hasAdminAccess;',
  ].join('\n\n');

  if (typeof overrideCodeModifier === 'function') {
    rawBundle = overrideCodeModifier(rawBundle);
  }

  const { outputText } = ts.transpileModule(rawBundle, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });

  return outputText;
}

function runAuthGateInVM(transpiledCode, {
  route = { pathname: '/invoices', segments: ['invoices'], params: {} },
  user = { role: 'PHARMACIST', is_mobile_verified: true, mobile_check_skipped: false },
  ahpra = { summary: { state: 'active', frozen: false }, loading: false, refusal: null, clearRefusal: () => {} },
  hasCapability = () => false,
  selectedPharmacyId = null,
  expiredSession = null,
  resolveWorkspace = async (u) => (u?.role === 'OWNER' ? '/owner/home' : '/pharmacist/home'),
  ownerNextPath = null,
  sanitize = (url) => (url && typeof url === 'string' && url.startsWith('/') ? url : null),
} = {}) {
  const routerCalls = [];
  const routerMock = {
    replace: (target) => routerCalls.push({ action: 'replace', target: JSON.parse(JSON.stringify(target)) }),
    push: (target) => routerCalls.push({ action: 'push', target }),
  };

  let registeredEffect = null;
  let effectCleanup = null;

  const context = {
    exports: {},
    module: { exports: {} },
    require: (id) => {
      if (id === 'react/jsx-runtime') {
        return {
          jsx: (type, props) => ({ type, props }),
          jsxs: (type, props) => ({ type, props }),
          Fragment: 'Fragment',
        };
      }
      return require(id);
    },
    console,
    Date,
    Promise,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Set,
    Map,
    URLSearchParams,
    Error,
    useRouter: () => routerMock,
    usePathname: () => route.pathname,
    useLocalSearchParams: () => route.params || {},
    useGlobalSearchParams: () => route.params || {},
    useRef: value => ({ current: value }),
    useLayoutEffect: fn => fn(),
    updateSessionReturnRoute: () => {},
    accessDeniedRoute: (page, reason = 'role') => ({ pathname: '/access-denied', params: { page, reason } }),
    useSegments: () => route.segments || [],
    useAuth: () => ({ user, isLoading: false, hasCapability, expiredSession }),
    useWorkspace: () => ({ selectedPharmacyId }),
    useAhpra: () => ahpra,
    useEffect: (fn) => { registeredEffect = fn; },
    View: 'View',
    colors: { surfaceBg: '#FFFFFF' },
    BrandLoader: 'BrandLoader',
    AhpraStatus: 'AhpraStatus',
    ownerSetupPaths: { dashboard: '/owner/dashboard' },
    getOwnerSetupStatus: async () => ({ nextPath: ownerNextPath, isComplete: !ownerNextPath }),
    sanitizeReturnTo: sanitize,
    refereeEntry: realReturnRoutes.refereeEntry,
    evaluateRouteDecision: () => ({ type: 'allow' }),
    isPublicShiftRoute: () => false,
    getAssignmentPharmacyId: () => null,
    getRoleHome: (role) => (role === 'OWNER' ? '/owner/home' : role === 'PHARMACIST' ? '/pharmacist/home' : '/otherstaff/home'),
    getSelectedAdminAssignment: async () => null,
    hasOrganizationAccess: () => false,
    readPersonaSelection: async () => null,
    resolveInitialWorkspace: resolveWorkspace,
  };

  vm.runInNewContext(transpiledCode, context);
  const AuthGate = context.exports.AuthGate;
  const tree = AuthGate();

  return {
    tree,
    routerCalls,
    flush: async () => {
      if (registeredEffect) {
        effectCleanup = registeredEffect();
      }
      for (let i = 0; i < 25; i++) await Promise.resolve();
      return {
        routerCalls,
        cleanup: () => {
          if (typeof effectCleanup === 'function') effectCleanup();
        },
      };
    },
  };
}

test('AuthGate AST bundle extracts genuine production functions containing invoices alias', () => {
  const code = extractAuthGateBundle();
  assert.match(code, /function AuthGate\(\)/, 'Must contain genuine AuthGate function');
  assert.match(code, /function hasAdminAccess\(/, 'Must contain genuine hasAdminAccess function');
  assert.match(code, /allowAuthenticatedAccess = new Set\(\[[^\]]*'invoices'[^\]]*\]\)/, 'AuthGate must include invoices in allowAuthenticatedAccess Set');
  assert.match(code, /'notifications'/, 'AuthGate must retain notifications alias');
  assert.match(code, /'app-preferences'/, 'AuthGate must retain app-preferences alias');
});

test('Authenticated roles (OWNER, PHARMACIST, OTHER_STAFF) on root invoices, notifications, and app-preferences allow access without redirect', async () => {
  const code = extractAuthGateBundle();
  const roles = ['OWNER', 'PHARMACIST', 'OTHER_STAFF'];
  const routes = [
    { pathname: '/invoices', segments: ['invoices'] },
    { pathname: '/notifications', segments: ['notifications'] },
    { pathname: '/app-preferences', segments: ['app-preferences'] },
    { pathname: '/access-denied', segments: ['access-denied'] },
    { pathname: '/contact', segments: ['contact'] },
    { pathname: '/ratings', segments: ['ratings'] },
    { pathname: '/offer-requirements/18', segments: ['offer-requirements', '[id]'], params: { id: '18' } },
  ];

  for (const role of roles) {
    for (const route of routes) {
      const runner = runAuthGateInVM(code, {
        route,
        user: { role, is_mobile_verified: true, mobile_check_skipped: false },
      });
      const { routerCalls } = await runner.flush();
      assert.deepEqual(
        routerCalls,
        [],
        `Role ${role} on ${route.pathname} must NOT be redirected (must stay on screen)`
      );
    }
  }
});

test('Negative proof: removing invoices from allowAuthenticatedAccess causes AuthGate to deny the unavailable route for authenticated users', async () => {
  // Synthesize AST bundle where 'invoices' is omitted from allowAuthenticatedAccess Set
  const codeWithoutInvoices = extractAuthGateBundle((src) =>
    src.replace(/'invoices',\s*/, '')
  );

  assert.doesNotMatch(
    codeWithoutInvoices,
    /'invoices'/,
    'Negative proof bundle must have invoices removed'
  );

  // 1. OWNER on /invoices without alias redirects to dashboard/home
  const ownerRunner = runAuthGateInVM(codeWithoutInvoices, {
    route: { pathname: '/invoices', segments: ['invoices'] },
    user: { role: 'OWNER', is_mobile_verified: true, mobile_check_skipped: false },
  });
  const ownerResult = await ownerRunner.flush();
  assert.equal(ownerResult.routerCalls.length, 1, 'OWNER must be redirected when invoices alias is missing');
  assert.deepEqual(ownerResult.routerCalls[0].target, { pathname: '/access-denied', params: { page: '/invoices', reason: 'role' } });

  // 2. PHARMACIST on /invoices without alias redirects to /pharmacist/home
  const pharmRunner = runAuthGateInVM(codeWithoutInvoices, {
    route: { pathname: '/invoices', segments: ['invoices'] },
    user: { role: 'PHARMACIST', is_mobile_verified: true, mobile_check_skipped: false },
  });
  const pharmResult = await pharmRunner.flush();
  assert.equal(pharmResult.routerCalls.length, 1, 'PHARMACIST must be redirected when invoices alias is missing');
  assert.deepEqual(pharmResult.routerCalls[0].target, { pathname: '/access-denied', params: { page: '/invoices', reason: 'role' } });

  // 3. OTHER_STAFF on /invoices without alias redirects to /otherstaff/home
  const staffRunner = runAuthGateInVM(codeWithoutInvoices, {
    route: { pathname: '/invoices', segments: ['invoices'] },
    user: { role: 'OTHER_STAFF', is_mobile_verified: true, mobile_check_skipped: false },
  });
  const staffResult = await staffRunner.flush();
  assert.equal(staffResult.routerCalls.length, 1, 'OTHER_STAFF must be redirected when invoices alias is missing');
  assert.deepEqual(staffResult.routerCalls[0].target, { pathname: '/access-denied', params: { page: '/invoices', reason: 'role' } });
});

test('Guest navigating to /invoices redirects to login with returnTo=/invoices', async () => {
  const code = extractAuthGateBundle();
  const runner = runAuthGateInVM(code, {
    route: { pathname: '/invoices', segments: ['invoices'] },
    user: null,
  });
  const { routerCalls } = await runner.flush();
  assert.equal(routerCalls.length, 1, 'Guest must be redirected');
  assert.equal(routerCalls[0].action, 'replace');
  assert.equal(routerCalls[0].target.pathname, '/login');
  assert.equal(routerCalls[0].target.params.returnTo, '/invoices');
});

test('an exact offer requirements deep link retains sign-in and return-route protection', async () => {
  const returnRoutes = {};
  const helper = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../utils/authReturnRoute.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(helper, { exports: returnRoutes, URLSearchParams });
  const runner = runAuthGateInVM(extractAuthGateBundle(), {
    route: { pathname: '/offer-requirements/18', segments: ['offer-requirements', '[id]'], params: { id: '18' } }, user: null,
    sanitize: returnRoutes.sanitizeReturnTo,
  });
  const { routerCalls } = await runner.flush();
  assert.equal(routerCalls.length, 1);
  assert.equal(routerCalls[0].target.pathname, '/login');
  assert.equal(routerCalls[0].target.params.returnTo, '/offer-requirements/18');
});

test('Mobile-unverified PHARMACIST navigating to /invoices redirects to /mobile-verify', async () => {
  const code = extractAuthGateBundle();
  const runner = runAuthGateInVM(code, {
    route: { pathname: '/invoices', segments: ['invoices'] },
    user: { role: 'PHARMACIST', is_mobile_verified: false, mobile_check_skipped: false },
  });
  const { routerCalls } = await runner.flush();
  assert.equal(routerCalls.length, 1, 'Unverified user must be redirected');
  assert.deepEqual(routerCalls[0], {
    action: 'replace',
    target: '/mobile-verify',
  });
});

test('Frozen AHPRA registration explains the pause (account reason) instead of redirecting silently', async () => {
  const code = extractAuthGateBundle();
  const runner = runAuthGateInVM(code, {
    route: { pathname: '/invoices', segments: ['invoices'] },
    user: { role: 'PHARMACIST', is_mobile_verified: true, mobile_check_skipped: false },
    ahpra: {
      summary: { state: 'active', frozen: true },
      loading: false,
      refusal: null,
      clearRefusal: () => {},
    },
  });
  const { routerCalls } = await runner.flush();
  assert.equal(routerCalls.length, 1, 'Frozen AHPRA must trigger redirection');
  assert.deepEqual(routerCalls[0], {
    action: 'replace',
    target: { pathname: '/access-denied', params: { page: '/invoices', reason: 'account' } },
  });
});

test('User without MANAGE_ROSTER capability navigating to manager route receives an access explanation (caps preserved)', async () => {
  const code = extractAuthGateBundle();
  const runner = runAuthGateInVM(code, {
    route: { pathname: '/manager/roster', segments: ['manager', 'roster'] },
    user: { role: 'PHARMACIST', is_mobile_verified: true, mobile_check_skipped: false },
    hasCapability: () => false,
  });
  const { routerCalls } = await runner.flush();
  assert.equal(routerCalls.length, 1, 'Unauthorized user must be redirected away from manager route');
  assert.deepEqual(routerCalls[0], {
    action: 'replace',
    target: { pathname: '/access-denied', params: { page: '/manager/roster', reason: 'permission' } },
  });
});

test('F21 role mismatches are labelled as the wrong role, never as a missing pharmacy permission', async () => {
  const code = extractAuthGateBundle();
  for (const [role, pathname] of [['OWNER', '/next-shifts'], ['EXPLORER', '/next-shifts'], ['PHARMACIST', '/setup/owner/pharmacy'], ['PHARMACIST', '/owner/dashboard']]) {
    const runner = runAuthGateInVM(code, { route: { pathname, segments: pathname.slice(1).split('/') },
      user: { role, is_mobile_verified: true }, hasCapability: () => true });
    const { routerCalls } = await runner.flush();
    assert.deepEqual(routerCalls, [{ action: 'replace', target: { pathname: '/access-denied', params: { page: pathname, reason: 'role' } } }], `${role} ${pathname}`);
  }
  // Positive control: the intended audience still opens next shifts.
  for (const role of ['PHARMACIST', 'OTHER_STAFF']) {
    const runner = runAuthGateInVM(code, { route: { pathname: '/next-shifts', segments: ['next-shifts'] }, user: { role, is_mobile_verified: true } });
    assert.deepEqual((await runner.flush()).routerCalls, [], role);
  }
});

test('F21 a paused worker stays on the pause notice and support form, and the pause is not cleared there', async () => {
  const code = extractAuthGateBundle();
  for (const pathname of ['/access-denied', '/contact']) {
    let cleared = 0;
    const runner = runAuthGateInVM(code, { route: { pathname, segments: [pathname.slice(1)] },
      user: { role: 'OTHER_STAFF', is_mobile_verified: true },
      ahpra: { summary: { state: 'suspended', frozen: true }, loading: false, refusal: { detail: 'paused' }, clearRefusal() { cleared++; } } });
    assert.deepEqual((await runner.flush()).routerCalls, [], pathname);
    assert.equal(cleared, 0, pathname);
  }
});

test('P4-294 #2 a paused worker sees the pause notice, support form and details page without the status overlay, but not work', async () => {
  const code = extractAuthGateBundle();
  for (const [role, details] of [['PHARMACIST', '/pharmacist/profile-basic-info'], ['OTHER_STAFF', '/otherstaff/profile-regulatory']]) {
    for (const refusal of [null, { detail: 'paused' }]) {
      const ahpra = { summary: { state: 'suspended', frozen: true }, loading: false, refusal, clearRefusal() {} };
      for (const pathname of ['/access-denied', '/contact', details]) {
        const runner = runAuthGateInVM(code, { route: { pathname, segments: pathname.slice(1).split('/') }, user: { role, is_mobile_verified: true }, ahpra });
        assert.deepEqual((await runner.flush()).routerCalls, [], `${role} ${pathname}`);
        assert.equal(runner.tree, null, `${role} ${pathname}: no full-screen overlay over a safe page`);
      }
      // Negative control: protected work stays behind the overlay and the redirect.
      for (const pathname of [`/${role === 'PHARMACIST' ? 'pharmacist' : 'otherstaff'}/shifts`, '/my-roster', '/invoices', '/manager/roster']) {
        const runner = runAuthGateInVM(code, { route: { pathname, segments: pathname.slice(1).split('/') }, user: { role, is_mobile_verified: true }, ahpra });
        assert.deepEqual((await runner.flush()).routerCalls, [{ action: 'replace', target: { pathname: '/access-denied', params: { page: pathname, reason: 'account' } } }], `${role} ${pathname}`);
        assert.equal(runner.tree?.props?.children?.type, 'AhpraStatus', `${role} ${pathname}: overlay covers work`);
      }
    }
  }
});

test('frozen workers can read their own alert inbox but cannot reopen work or another persona inbox', async () => {
  const code = extractAuthGateBundle();
  for (const path of ['/notifications', '/pharmacist/notifications', '/pharmacist/shifts', '/owner/notifications']) {
    const runner = runAuthGateInVM(code, {
      route: { pathname: path, segments: path.slice(1).split('/') },
      user: { role: 'PHARMACIST', is_mobile_verified: true },
      ahpra: { summary: { state: 'suspended', frozen: true }, loading: false, refusal: null, clearRefusal() {} },
    });
    const result = await runner.flush();
    if (path === '/notifications' || path === '/pharmacist/notifications') {
      assert.deepEqual(result.routerCalls, [], path);
      assert.equal(runner.tree, null, 'own inbox remains mounted');
    } else assert.deepEqual(result.routerCalls, [{ action: 'replace', target: { pathname: '/access-denied', params: { page: path, reason: 'account' } } }], path);
  }
});

test('actual root gate allows calendar and cancellation maintenance without granting new-work authority', async () => {
  const code = extractAuthGateBundle();
  for (const role of ['OWNER', 'PHARMACIST', 'OTHER_STAFF', 'PHARMACY_MANAGER', 'ORG_ADMIN', 'EXPLORER']) {
    for (const pathname of ['/personal-calendar', '/booking-cancellations', '/booking-cancellations/826ec7d7-c83f-4d48-a048-ac820087e226', '/booking-cancellations/referral']) {
      const runner = runAuthGateInVM(code, { route: { pathname, segments: pathname.slice(1).split('/') },
        user: { role, is_mobile_verified: true }, hasCapability: () => false });
      const result = await runner.flush();
      assert.deepEqual(result.routerCalls, [], `${role}: ${pathname}`);
    }
  }
  for (const pathname of ['/personal-calendar', '/booking-cancellations', '/booking-cancellations/referral', '/pharmacist/shifts', '/manager/roster']) {
    const runner = runAuthGateInVM(code, { route: { pathname, segments: pathname.slice(1).split('/') },
      user: { role: 'PHARMACIST', is_mobile_verified: true },
      ahpra: { summary: { state: 'suspended', frozen: true }, loading: false, refusal: null, clearRefusal() {} } });
    const result = await runner.flush();
    if (pathname === '/personal-calendar' || pathname === '/booking-cancellations') {
      assert.deepEqual(result.routerCalls, [], pathname); assert.equal(runner.tree, null);
    } else assert.deepEqual(result.routerCalls, [{ action: 'replace', target: { pathname: '/access-denied', params: { page: pathname, reason: 'account' } } }], pathname);
  }
});

test('personal calendar is reachable through the real role gate, including permission withdrawal for frozen accounts', async () => {
  const code = extractAuthGateBundle();
  for (const role of ['OWNER', 'PHARMACIST', 'OTHER_STAFF', 'EXPLORER', 'PHARMACY_MANAGER', 'ORG_ADMIN']) {
    for (const frozen of [false, true]) {
      const runner = runAuthGateInVM(code, {
        route: { pathname: '/personal-calendar', segments: ['personal-calendar'] },
        user: { role, is_mobile_verified: true },
        ahpra: { summary: { state: frozen ? 'suspended' : 'active', frozen }, loading: false, refusal: null, clearRefusal() {} },
      });
      assert.deepEqual((await runner.flush()).routerCalls, [], `${role}: frozen=${frozen}`);
      assert.equal(runner.tree, null);
    }
  }
});

test('real root gate permits signed email references anonymously, including an expired prior app session', async () => {
  const token = 'referee-v2:826ec7d7-c83f-4d48-a048-ac820087e226:1vTest:synthetic_signature';
  for (const prefix of ['referee/questionnaire', 'onboarding/referee-reject']) {
    for (const expiredSession of [null, { returnTo: '/my-roster' }]) {
      const pathname = `/${prefix}/${encodeURIComponent(token)}`;
      const runner = runAuthGateInVM(extractAuthGateBundle(), { user: null, expiredSession,
        route: { pathname, segments: [...prefix.split('/'), '[token]'], params: { token } },
        sanitize: realReturnRoutes.sanitizeReturnTo });
      assert.deepEqual((await runner.flush()).routerCalls, []); assert.equal(runner.tree, null);
    }
  }
});

test('root notifications preserve the exact inbox when the visitor signs in', async () => {
  const route = { pathname: '/notifications', segments: ['notifications'], params: { source: 'ignored' } };
  const sanitize = realReturnRoutes.sanitizeReturnTo;
  assert.equal(sanitize('/notifications?source=ignored'), '/notifications');
  assert.equal(sanitize('/notifications/history'), null);
  assert.equal(sanitize('/explorer/notifications'), null);
  const guest = runAuthGateInVM(extractAuthGateBundle(), { user: null, route, sanitize });
  assert.deepEqual((await guest.flush()).routerCalls, [
    { action: 'replace', target: { pathname: '/login', params: { returnTo: '/notifications' } } },
  ]);
});

test('real root gate preserves account-request return and allows recipients without unrelated work permissions', async () => {
  const token = '826ec7d7-c83f-4d48-a048-ac820087e226', pathname = `/referee/questionnaire/${token}`;
  const route = { pathname, segments: ['referee', 'questionnaire', '[token]'], params: { token } };
  const guest = runAuthGateInVM(extractAuthGateBundle(), { user: null, route, sanitize: realReturnRoutes.sanitizeReturnTo });
  assert.deepEqual((await guest.flush()).routerCalls, [{ action: 'replace', target: { pathname: '/login', params: { returnTo: pathname } } }]);
  for (const role of ['OWNER', 'PHARMACIST', 'OTHER_STAFF', 'EXPLORER', 'ORG_ADMIN', 'PHARMACY_MANAGER']) {
    for (const loading of [false, true]) {
      const runner = runAuthGateInVM(extractAuthGateBundle(), { route,
        user: { id: 29, role, is_mobile_verified: false },
        ahpra: { summary: { state: 'suspended', frozen: true }, loading, refusal: null, clearRefusal() {} } });
      assert.deepEqual((await runner.flush()).routerCalls, [], `${role}, loading=${loading}`); assert.equal(runner.tree, null);
    }
  }
});

test('referee exception does not open unrelated or escaped onboarding routes', async () => {
  for (const pathname of ['/referee/admin/29', '/onboarding/admin/29', '/referee/questionnaire/bad%2fprivate']) {
    const runner = runAuthGateInVM(extractAuthGateBundle(), {
      route: { pathname, segments: pathname.slice(1).split('/'), params: {} },
      user: { id: 29, role: 'PHARMACIST', is_mobile_verified: false } });
    assert.equal((await runner.flush()).routerCalls[0]?.target, '/mobile-verify');
  }
});

test('GM27-Q04 root auth gate honours verification, owner setup and validated return links before the saved workspace', async () => {
  const bundle = extractAuthGateBundle();
  const profile = { id: 17, role: 'OWNER', is_mobile_verified: true };
  for (const [user, route, ownerNextPath, target] of [
    [{ ...profile, is_mobile_verified: false }, { pathname: '/login', segments: ['login'], params: { returnTo: '/personal-calendar' } }, null,
      { pathname: '/mobile-verify', params: { returnTo: '/personal-calendar' } }],
    [profile, { pathname: '/login', segments: ['login'], params: { returnTo: '/personal-calendar' } }, '/setup/owner/pharmacies', '/setup/owner/pharmacies'],
    [profile, { pathname: '/login', segments: ['login'], params: { returnTo: '/personal-calendar' } }, null, '/personal-calendar'],
    [profile, { pathname: '/login', segments: ['login'], params: { returnTo: 'https://example.test/outside' } }, null, '/admin'],
    [profile, { pathname: '/welcome', segments: ['welcome'], params: {} }, null, '/admin'],
    [profile, { pathname: '/mobile-verify', segments: ['mobile-verify'], params: { source: 'profile' } }, null, null],
  ]) {
    const run = runAuthGateInVM(bundle, { user, route, ownerNextPath, sanitize: realReturnRoutes.sanitizeReturnTo,
      resolveWorkspace: async () => '/admin' });
    assert.deepEqual((await run.flush()).routerCalls, target ? [{ action: 'replace', target }] : []);
  }
});

function mountMobileVerification({ role = 'OWNER', params = {}, verify = async () => {}, mark = async () => {}, skip = async () => {} } = {}) {
  const { createHookScheduler, load, jsx } = require('./m4-notification-harness.cjs');
  const engine = createHookScheduler(), routes = [], timers = [], verified = [], skipped = [];
  let generation = 4;
  let user = { id: 17, role, is_mobile_verified: false, first_name: 'Fixture', last_name: 'Worker',
    username: 'fixture', mobile_number: '0410000000' };
  const Screen = load('app/mobile-verify.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { StyleSheet: { create: s => s }, Text: 'Text', View: 'View' },
    'expo-router': { useLocalSearchParams: () => params, useRouter: () => ({ replace: route => routes.push(route) }) },
    '@/utils/authSession': { getSessionGeneration: () => generation },
    '@/utils/authReturnRoute': realReturnRoutes,
    'lucide-react-native': { Globe: 'Globe' },
    '@chemisttasker/shared-core': {
      mobileRequestOtp: async () => ({ debug_otp: '123456' }), mobileVerifyOtp: verify,
      mobileResendOtp: async () => {}, skipMobileOverseas: skip, canSkipOverseasMobileCheck: current => current?.role === 'EXPLORER',
    },
    '../context/AuthContext': { useAuth: () => ({
      user, logout: async () => {},
      markMobileVerified: async details => {
        verified.push(details); await mark();
        user = { ...user, is_mobile_verified: true };
      },
      markMobileCheckSkipped: async details => { skipped.push(details); user = { ...user, mobile_check_skipped: true }; },
    }) },
    '../components/AuthLayout': { default: 'AuthLayout', __esModule: true, AuthLink: 'AuthLink', AuthNotice: 'AuthNotice', OtpCodeInput: 'OtpCodeInput' },
    '@/components/ui': { Button: 'Button', IconTile: 'IconTile', TextField: 'TextField' },
    '@/constants/tokens': load('constants/tokens.ts', { 'react-native': { Platform: { OS: 'android' } } }),
  }, { setTimeout: fn => { timers.push(fn); return timers.length; } }).default;
  const press = async label => {
    const nodes = await engine.settle(Screen);
    const button = nodes.find(node => node.type === 'Button' && node.props.label === label);
    assert.ok(button, label); assert.notEqual(button.props.disabled, true, label);
    button.props.onPress();
    return engine.settle(Screen);
  };
  return { press, routes, timers, verified, skipped, get user() { return user; },
    switchAccount: () => { generation++; user = { ...user, id: 18, is_mobile_verified: false }; },
    flush: () => engine.flush(), unmount: engine.unmount };
}

test('GM27-Q04 actual OTP success cannot supersede AuthGate owner setup, safe return link or saved workspace', async () => {
  const bundle = extractAuthGateBundle();
  for (const [returnTo, ownerNextPath, target] of [
    ['/personal-calendar', '/setup/owner/pharmacies', '/setup/owner/pharmacies'],
    ['/personal-calendar', null, '/personal-calendar'],
    ['https://outside.example/', null, '/admin'],
  ]) {
    const params = { returnTo };
    const mobile = mountMobileVerification({ params, verify: async data => assert.equal(data.otp, '123456') });
    await mobile.press('Send code');
    await mobile.press('Verify');
    assert.equal(mobile.user.is_mobile_verified, true);
    const routing = runAuthGateInVM(bundle, { user: mobile.user, route: { pathname: '/mobile-verify', segments: ['mobile-verify'], params },
      ownerNextPath, sanitize: realReturnRoutes.sanitizeReturnTo, resolveWorkspace: async () => '/admin' });
    assert.deepEqual((await routing.flush()).routerCalls, [{ action: 'replace', target }]);
    mobile.unmount();
    mobile.timers.forEach(fn => fn());
    assert.equal(mobile.timers.length, 0);
    assert.deepEqual(mobile.routes, []);
  }
});

test('GM27-Q04 explicit profile and overseas verification round-trips still navigate once without a delayed timer', async () => {
  const profile = mountMobileVerification({ role: 'PHARMACIST', params: { source: 'profile' } });
  await profile.press('Send code'); await profile.press('Verify');
  assert.deepEqual(profile.routes, ['/pharmacist/profile-basic-info']);
  assert.equal(profile.timers.length, 0);
  profile.unmount();
  const overseas = mountMobileVerification({ role: 'EXPLORER' });
  await overseas.press('Skip and verify with photo ID');
  assert.equal(overseas.skipped.length, 1);
  assert.deepEqual(overseas.routes, ['/explorer/profile-identity']);
  assert.equal(overseas.timers.length, 0);
  overseas.unmount();
});

test('GM27-Q04 verification or skip completed after account handoff or unmount cannot mark or route the next screen', async () => {
  for (const operation of ['Verify', 'Skip and verify with photo ID']) {
    for (const transition of ['account', 'unmount']) {
      let finish;
      const pause = () => new Promise(resolve => { finish = resolve; });
      const mobile = mountMobileVerification({ role: operation === 'Verify' ? 'PHARMACIST' : 'EXPLORER', params: { source: 'profile' }, verify: pause, skip: pause });
      if (operation === 'Verify') await mobile.press('Send code');
      await mobile.press(operation);
      if (transition === 'account') mobile.switchAccount(); else mobile.unmount();
      finish(); await mobile.flush();
      assert.deepEqual(mobile.verified, []);
      assert.deepEqual(mobile.skipped, []);
      assert.deepEqual(mobile.routes, []);
      if (transition === 'account') mobile.unmount();
    }
  }
  let finishMark;
  const mobile = mountMobileVerification({ role: 'PHARMACIST', params: { source: 'profile' }, mark: () => new Promise(resolve => { finishMark = resolve; }) });
  await mobile.press('Send code'); await mobile.press('Verify');
  mobile.switchAccount(); finishMark(); await mobile.flush();
  assert.deepEqual(mobile.routes, []);
  mobile.unmount();
});

test('actual root gate keeps router-confirmed invalid links on the recovery screen, not login or an access denial', async () => {
  const route = { pathname: '/outdated-link', segments: ['+not-found'], params: {} };
  for (const role of [null, 'OWNER', 'PHARMACIST', 'OTHER_STAFF', 'EXPLORER', 'ORG_ADMIN', 'PHARMACY_MANAGER']) {
    const h = runAuthGateInVM(extractAuthGateBundle(), {
      route, user: role ? { id: 31, role, is_mobile_verified: true } : null,
    });
    const result = await h.flush();
    assert.deepEqual(result.routerCalls, [], String(role));
  }
});

test('unmatched route does not override regulatory, owner setup or expired-session recovery', async () => {
  const route = { pathname: '/outdated-link', segments: ['+not-found'], params: {} };
  const scenarios = [
    { options: { user: { role: 'PHARMACIST', is_mobile_verified: true },
      ahpra: { summary: { state: 'active', frozen: true }, loading: false, refusal: null, clearRefusal() {} } },
      expected: { pathname: '/access-denied', params: { page: '/outdated-link', reason: 'account' } } },
    { options: { user: { role: 'PHARMACIST', is_mobile_verified: false } }, expected: '/mobile-verify' },
    { options: { user: { role: 'OWNER', is_mobile_verified: true }, ownerNextPath: '/setup/owner/pharmacy' }, expected: '/setup/owner/pharmacy' },
    { options: { user: null, expiredSession: { returnTo: '/outdated-link?source=notice' } },
      expected: { pathname: '/login', params: { sessionEnded: '1' } } },
    { options: { user: null, expiredSession: { returnTo: '/personal-calendar' } },
      expected: { pathname: '/login', params: { sessionEnded: '1', returnTo: '/personal-calendar' } } },
  ];
  for (const { options, expected } of scenarios) {
    const h = runAuthGateInVM(extractAuthGateBundle(), { route, ...options });
    const result = await h.flush();
    assert.deepEqual(result.routerCalls, [{ action: 'replace', target: expected }]);
  }
});

test('real AuthGate admits guest Explore, preserves safe context across sign-in and honors verification and owner setup', async () => {
  const gate = extractAuthGateBundle();
  const explore = '/explore/hubs/owner';
  const segments = ['explore', 'hubs', '[hub]'];
  const worker = { id: 7, role: 'PHARMACIST', is_mobile_verified: true };
  const owner = { id: 8, role: 'OWNER', is_mobile_verified: true };
  const context = `${explore}?source=more`;
  const login = { pathname: '/login', segments: ['login'], params: {
    returnTo: `${context}&unrelated=ignore`,
  } };
  const verify = { pathname: '/mobile-verify', segments: ['mobile-verify'], params: { returnTo: context } };
  const replace = target => [{ action: 'replace', target }];
  const cases = [
    ['guest root', null, { pathname: '/explore', segments: ['explore'] }, null, []],
    ['guest nested', null, { pathname: explore, segments }, null, []],
    ['verified nested', worker, { pathname: explore, segments }, null, []],
    ['unverified direct', { ...worker, is_mobile_verified: false }, { pathname: explore, segments }, null, replace('/mobile-verify')],
    ['unverified from login', { ...worker, is_mobile_verified: false }, login, null, replace({ pathname: '/mobile-verify', params: { returnTo: context } })],
    ['verified return', worker, verify, null, replace(context)],
    ['ordinary login', worker, login, null, replace(context)],
    ['incomplete owner direct', owner, { pathname: explore, segments }, '/setup/owner/onboarding', replace('/setup/owner/onboarding')],
    ['incomplete owner from login', owner, login, '/setup/owner/onboarding', replace('/setup/owner/onboarding')],
    ['completed owner', owner, { pathname: explore, segments }, null, []],
  ];
  for (const [name, user, route, ownerNextPath, expected] of cases) {
    const mounted = runAuthGateInVM(gate, { user, route, ownerNextPath, sanitize: realReturnRoutes.sanitizeReturnTo });
    const result = await mounted.flush();
    assert.deepEqual(result.routerCalls, expected, name);
    result.cleanup();
  }
});

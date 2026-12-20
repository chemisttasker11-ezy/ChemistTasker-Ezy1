import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
import './load-shared-core.mjs';
import { canAccessRoute } from '../src/components/routeAccess.ts';
import { safeHubAttachmentUrl } from '../landing_next/lib/safe-hub-attachment.ts';
import { resolveDashboardPath } from '../src/utils/dashboardPath.ts';

const browserSession = await import('../landing_next/shared/browser-session.ts');
const { browserLogoutQueue, chatDomain, postingPurchaseStorageScope } = await import('@chemisttasker/shared-core');
const apiRoot = 'https://example.test/api/v1';
const { bearerBelongsToDifferentUser, safeNext, loginHref, refreshBrowserSession, logoutSession } = browserSession;

// Model the exclusive browser Web Locks API in plain Node, which otherwise
// has neither Web Locks nor IndexedDB. The fallback intentionally queues
// revocation instead of racing a cookie request without a cross-tab lock.
function installBrowserLocks() {
  const nav = globalThis.navigator;
  const descriptor = Object.getOwnPropertyDescriptor(nav, 'locks');
  const tails = new Map();
  Object.defineProperty(nav, 'locks', { configurable: true, value: {
    request(name, run) {
      const result = (tails.get(name) || Promise.resolve()).then(() => run());
      tails.set(name, result.catch(() => undefined));
      return result;
    },
  } });
  return () => {
    if (descriptor) Object.defineProperty(nav, 'locks', descriptor);
    else delete nav.locks;
  };
}


test('Next API fences a session change during CSRF lookup', async () => {
  const ts = createRequire(import.meta.url)('typescript');
  const source = fs.readFileSync(new URL('../landing_next/lib/chemisttasker-api.ts', import.meta.url), 'utf8');
  let generation = 1, release, config, sent = 0;
  const csrf = new Promise(resolve => { release = resolve; });
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    module, exports: module.exports, Headers, fetch: async () => { sent++; return new Response(); },
    require: id => id.includes('shared-core') ? { createChemistTaskerApi: value => { config = value; return {}; } } : {
      csrfToken: () => csrf, refreshBrowserSession: async () => ({ access: 'token' }), getSessionGeneration: () => generation,
    },
  });
  assert.equal(config.getSessionGeneration(), 1);
  const request = config.fetchImpl('/post', { method: 'POST' });
  generation++; release('csrf');
  await assert.rejects(request);
  assert.equal(sent, 0);
});

test('organization Invoices menu resolves the existing received workspace through the actual route guard', async () => {
  const shared = await import('@chemisttasker/shared-core');
  const ts = createRequire(import.meta.url)('typescript');
  const jsx = (type, props, key) => ({ type, props, key });
  const componentModule = id => new Proxy({ __esModule: true, default: id }, { get: (value, key) => value[key] ?? String(key) });
  const react = { useEffect: () => {}, lazy: load => ({ load }) };
  let user = null, loading = true, routes;
  const redirects = [];
  const location = { pathname: '/dashboard/organization/invoice', search: '', hash: '' };
  const auth = { useAuth: () => ({ user, isLoading: loading, isAdminUser: false, hasCapability: () => false }) };
  const runtime = {
    window: { location: { ...location, replace: destination => redirects.push(destination) } },
    document: { getElementById: () => ({}) }, URLSearchParams,
  };
  function execute(file, mocks, allowVisualStubs = false) {
    const module = { exports: {} };
    const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText;
    vm.runInNewContext(compiled, { ...runtime, module, exports: module.exports, require: id => {
      if (id === 'react') return react;
      if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (id in mocks) return mocks[id];
      if (id.startsWith('@mui/') || id === 'lucide-react' || allowVisualStubs) return componentModule(id);
      throw new Error(`Unmocked production dependency: ${id}`);
    } });
    return module.exports;
  }
  const nav = execute('../src/navigation.tsx', {
    '@chemisttasker/shared-core': shared, './constants/adminCapabilities': shared,
    './components/ui/DestinationSpot': componentModule('DestinationSpot'),
  });
  for (const capabilities of [[], ['manage_roster'], ['manage_staff', 'view_all_pharmacies']]) {
    const invoices = nav.getOrganizationNav(false, capabilities).filter(item => item.title === 'Invoices');
    assert.equal(invoices.length, 1);
    assert.equal('/' + invoices[0].segment, location.pathname);
  }
  const guard = execute('../src/components/ProtectedRoute.tsx', {
    '../contexts/AuthContext': auth,
    '../contexts/AhpraContext': { useAhpra: () => ({ loading: false, summary: null, refusal: null }) },
    './AhpraStatus': componentModule('AhpraStatus'),
    '../../landing_next/shared/browser-session': { loginHref },
    'react-router-dom': { Navigate: 'Navigate', Link: 'Link', useLocation: () => location },
    '@chemisttasker/shared-core': shared,
    '../utils/dashboardPath': { resolveDashboardPath }, './routeAccess': { canAccessRoute },
    './RouteAccessDenied': componentModule('RouteAccessDenied'),
  });
  const issuerPolicy = execute('../src/utils/invoiceIssuer.ts', {});
  const invoicePage = execute('../src/pages/dashboard/sidebar/Invoices/InvoiceManagePage.tsx', {
    'react-router-dom': { useLocation: () => location, useSearchParams: () => [new URLSearchParams(location.search)] },
    '../../../../../landing_next/shared/browser-session': { getSessionGeneration: () => 3 },
    '../../../../contexts/AuthContext': auth, '../../../../utils/invoiceIssuer': issuerPolicy,
    '../../../finance/FinanceWorkspace': componentModule('FinanceWorkspace'),
    '../../../finance/FinanceTheme': componentModule('FinanceTheme'),
  });
  execute('../src/main.tsx', {
    './components/ProtectedRoute': guard,
    './pages/dashboard/sidebar/Invoices/InvoiceManagePage': invoicePage,
    './config/api': { initSharedCoreApi: () => {} },
    'react-dom/client': { createRoot: () => ({ render: () => {} }) },
    'react-router-dom': { Outlet: 'Outlet', Navigate: 'Navigate', RouterProvider: 'RouterProvider',
      createBrowserRouter: value => { routes = value; return {}; } },
  }, true);
  const findRoute = (rows, path) => rows.find(row => row.path === path)
    ?? rows.map(row => findRoute(row.children ?? [], path)).find(Boolean);
  const organization = findRoute(routes, 'dashboard/organization');
  assert.ok(organization, 'the real router must retain the organization destination');
  const boundary = organization.Component();
  assert.equal(boundary.type, guard.default);
  assert.equal(boundary.props.requiredRole, 'ORGANIZATION');
  assert.match(guard.default(boundary.props).props.children, /Loading authentication/);
  assert.deepEqual(redirects, []);
  loading = false;
  assert.equal(guard.default(boundary.props).props.role, 'status');
  assert.equal(redirects.length, 1, 'signed-out users are handed to sign-in');
  const invoice = organization.children.find(row => row.path === 'invoice').children.find(row => row.index);
  assert.equal((await invoice.element.type.load()).default, invoicePage.default);
  for (const role of ['ORG_STAFF', 'PHARMACIST']) {
    user = { id: 71, role, is_mobile_verified: true,
      memberships: [{ organization_id: 8, role: 'REGION_ADMIN', is_active: true }] };
    assert.equal(guard.default(boundary.props), boundary.props.children);
    const page = invoicePage.default();
    assert.equal(page.props.children.type, 'FinanceWorkspace');
    assert.equal(page.props.children.props.receivedMode, true, 'organization persona must never become an invoice issuer');
    assert.equal(page.props.children.key, 'received:71:3:/dashboard/organization/invoice:internal:all');
    location.search = '?workspace=internal&pharmacy_id=104';
    assert.equal(invoicePage.default().props.children.key, 'received:71:3:/dashboard/organization/invoice:internal:104');
    location.search = '';
  }
  for (const role of ['PHARMACIST', 'OWNER', 'EXPLORER']) {
    user = { id: 72, role, is_mobile_verified: true, memberships: [] };
    assert.equal(guard.default(boundary.props).type, 'RouteAccessDenied', 'no organization role cannot enter the private destination');
  }
});

test('web transports track session generation before logout awaits and on login', async () => {
  assert.equal(typeof browserSession.getSessionGeneration, 'function');
  for (const file of ['../src/config/api.ts', '../landing_next/migrated/config/api.ts']) {
    assert.match(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), /getSessionGeneration\s*[,}]/);
  }
  const oldWindow = globalThis.window, oldStorage = globalThis.localStorage, oldFetch = globalThis.fetch;
  const restoreLocks = installBrowserLocks();
  globalThis.window = new EventTarget();
  window.alert = () => {};
  const store = new Map();
  globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) };
  globalThis.fetch = async () => { throw Error('offline'); };
  try {
    const before = browserSession.getSessionGeneration();
    const leaving = logoutSession();
    assert.ok(browserSession.getSessionGeneration() > before);
    await leaving;
    assert.equal(store.get('ct:signed-out'), '1');
    assert.equal(JSON.parse(store.get('ct:pending-logout')).length, 1);
    const after = browserSession.getSessionGeneration();
    browserSession.announceSession('login');
    assert.ok(browserSession.getSessionGeneration() > after);
  } finally { restoreLocks(); globalThis.window = oldWindow; globalThis.localStorage = oldStorage; globalThis.fetch = oldFetch; }
});

test('expiry forms are short-lived, route-bound and cleared by signing out', () => {
  const previous = { window: globalThis.window, localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage };
  function storage() {
    return Object.defineProperties({}, {
      getItem: { value(key) { return this[key] ?? null; } },
      setItem: { value(key, value) { this[key] = value; } },
      removeItem: { value(key) { delete this[key]; } },
    });
  }
  globalThis.window = new EventTarget();
  globalThis.localStorage = storage();
  globalThis.sessionStorage = storage();
  const pathname = '/dashboard/owner/post-shift';
  window.location = { origin: 'https://example.test', pathname, search: '?pharmacy_id=13', hash: '#form', replace() {} };
  const { claimUserBrowserStorage, saveFormOnSessionExpiry, expireBrowserSession, takeSessionExpiryForm, announceSession } = browserSession;
  const stop = saveFormOnSessionExpiry('13', () => ({ description: 'Synthetic posting' }));
  try {
    claimUserBrowserStorage(13);
    expireBrowserSession();
    const interrupted = sessionStorage.getItem('ct:expired-form');
    assert.ok(interrupted);
    assert.match(loginHref(pathname + '?pharmacy_id=13#form'), /&sessionEnded=1$/);
    assert.equal(takeSessionExpiryForm('13'), undefined);
    claimUserBrowserStorage(13);
    window.location.search = '?pharmacy_id=14';
    assert.equal(takeSessionExpiryForm('13'), undefined);
    window.location.search = '?pharmacy_id=13';
    assert.deepEqual(takeSessionExpiryForm('13', false), { description: 'Synthetic posting' });
    assert.equal(sessionStorage.getItem('ct:expired-form'), interrupted);
    const identity = browserSession.sessionExpiryFormIdentity('13');
    assert.ok(identity);
    const competing = JSON.stringify({ ...JSON.parse(interrupted), payload: { description: 'Competing recovery' } });
    sessionStorage.setItem('ct:expired-form', competing);
    assert.equal(takeSessionExpiryForm('13', true, identity), undefined);
    assert.equal(sessionStorage.getItem('ct:expired-form'), competing);
    sessionStorage.setItem('ct:expired-form', interrupted);
    assert.deepEqual(takeSessionExpiryForm('13', true, identity), { description: 'Synthetic posting' });
    assert.equal(takeSessionExpiryForm('13'), undefined);
    sessionStorage.setItem('ct:expired-form', JSON.stringify({ ...JSON.parse(interrupted), expiresAt: Date.now() - 1 }));
    assert.equal(takeSessionExpiryForm('13'), undefined);
    assert.equal(sessionStorage.getItem('ct:expired-form'), null);
    sessionStorage.setItem('ct:expired-form', JSON.stringify({ ...JSON.parse(interrupted), payload: { description: 'x'.repeat(33000) } }));
    assert.equal(takeSessionExpiryForm('13'), undefined);
    assert.equal(sessionStorage.getItem('ct:expired-form'), null);
    sessionStorage.setItem('ct:expired-form', interrupted);
    claimUserBrowserStorage(99);
    assert.equal(sessionStorage.getItem('ct:expired-form'), null);
    assert.equal(takeSessionExpiryForm('13'), undefined);
    sessionStorage.setItem('ct:expired-form', interrupted);
    announceSession('logout');
    assert.equal(sessionStorage.getItem('ct:expired-form'), null);
  } finally {
    stop();
    Object.assign(globalThis, previous);
  }
});

test('forced sign-in retains all validated purchase recovery states for their original account only', () => {
  const previous = { window: globalThis.window, localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage };
  const storage = () => Object.defineProperties({}, {
    getItem: { value(key) { return this[key] ?? null; } },
    setItem: { value(key, value) { this[key] = value; } },
    removeItem: { value(key) { delete this[key]; } },
  });
  const { announceSession, claimUserBrowserStorage, expireBrowserSession, watchSession } = browserSession;
  const keyFor = userId => postingPurchaseStorageScope({ environment: '/api/v1', userId, pharmacyId: 16, surface: 'owner', platform: 'web' });
  const key = keyFor(13);
  const requestKey = '4a46a623-c894-4d5d-b891-48e79508ff7c';
  const marker = 'ct:expired-posting-purchase';
  for (const ending of ['same account', 'different account', 'timed out', 'explicit logout']) {
    globalThis.window = new EventTarget();
    window.location = { origin: 'https://example.test', pathname: '/dashboard/owner/post-shift', search: '', hash: '', replace() {} };
    globalThis.localStorage = storage();
    globalThis.sessionStorage = storage();
    const stop = watchSession(() => {});
    try {
      claimUserBrowserStorage(13);
      const blank = scope => ({ version: 1, scope, purchaseId: null, pending: null, draftWrite: null, savedDraft: null });
      const command = JSON.stringify({ ...blank(key), pending: { kind: 'replacement', purchaseId: requestKey,
        body: { request_key: requestKey, expired_attempt_id: requestKey, reviewed_policy_hash: 'a'.repeat(64) } } });
      localStorage.setItem(key, command);
      const other = keyFor(17);
      localStorage.setItem(other, command.replace(key, other));
      const retained = new Map();
      const firstCheckoutKey = '03f25356-9bad-4380-b82e-d0aa0435dd2d';
      const postingPayload = { pharmacy: 23, employment_type: 'FULL_TIME', role_needed: 'PHARMACIST' };
      const quote = {
        quote_token: 'signed-synthetic-token', expires_at: '2099-01-01T00:00:00Z',
        pharmacy_id: 23, draft_id: requestKey, draft_revision: 1,
        payload_hash: 'a'.repeat(64), posting_payload: postingPayload,
        billing_account: { billing_scope: 'owner', owner_id: 13, organization_id: null },
        policy: {
          version: 'synthetic-reviewed-v1', amount_cents: 3000, currency: 'aud',
          charging_unit: 'One posting', entitlement: { postings: 1 },
          later_fee_terms: 'Later fee terms', publication_terms: 'Publication terms',
          refund_resolution_terms: 'Refund terms', lifecycle_terms: 'Lifecycle terms',
          subscriber_trial_terms: 'Subscriber terms',
        },
      };
      for (const [pharmacyId, change] of [
        [23, { pending: { kind: 'create', quote, body: {
          pharmacy_id: quote.pharmacy_id, draft_id: quote.draft_id, draft_revision: quote.draft_revision,
          posting_payload: postingPayload, quote_token: quote.quote_token, request_key: firstCheckoutKey,
          platform: 'web', surface: 'owner',
        } } }],
        [18, { purchaseId: requestKey }],
        [19, { draftWrite: { id: requestKey, pharmacy_id: 19, expected_revision: 0, payload: {} } }],
        [20, { savedDraft: { id: requestKey, pharmacy_id: 20, revision: 1, payload: {} } }],
      ]) {
        const scope = postingPurchaseStorageScope({ environment: '/api/v1', userId: 13, pharmacyId, surface: 'owner', platform: 'web' });
        const raw = JSON.stringify({ ...blank(scope), ...change });
        retained.set(scope, raw);
        localStorage.setItem(scope, raw);
      }
      const invalid = postingPurchaseStorageScope({ environment: '/api/v1', userId: 13, pharmacyId: 21, surface: 'owner', platform: 'web' });
      localStorage.setItem(invalid, JSON.stringify({ ...blank(invalid), draftWrite: { id: requestKey, pharmacy_id: 99, expected_revision: 0, payload: {} } }));
      const empty = postingPurchaseStorageScope({ environment: '/api/v1', userId: 13, pharmacyId: 22, surface: 'owner', platform: 'web' });
      localStorage.setItem(empty, JSON.stringify(blank(empty)));
      if (ending === 'explicit logout') {
        announceSession('logout');
        assert.equal(localStorage.getItem(key), null);
        assert.equal(localStorage.getItem(marker), null);
        for (const scope of retained.keys()) assert.equal(localStorage.getItem(scope), null);
        continue;
      }

      expireBrowserSession();
      assert.equal(localStorage.getItem(key), command);
      assert.equal(localStorage.getItem(other), null);
      for (const [scope, raw] of retained) assert.equal(localStorage.getItem(scope), raw);
      assert.equal(localStorage.getItem(invalid), null);
      assert.equal(localStorage.getItem(empty), null);
      window.dispatchEvent(Object.assign(new Event('storage'), {
        key: 'ct:session-event', newValue: JSON.stringify({ action: 'logout', expired: true }),
      }));
      assert.equal(localStorage.getItem(key), command);
      if (ending === 'timed out') localStorage.setItem(marker, JSON.stringify({ owner: '13', expiresAt: Date.now() - 1 }));
      claimUserBrowserStorage(ending === 'different account' ? 17 : 13);
      assert.equal(localStorage.getItem(key), ending === 'same account' ? command : null);
      for (const [scope, raw] of retained) assert.equal(localStorage.getItem(scope), ending === 'same account' ? raw : null);
      assert.equal(localStorage.getItem(marker), null);
    } finally {
      stop();
      Object.assign(globalThis, previous);
    }
  }
});

test('the actual exact-offer requirements route waits for authentication before rendering its private detail', async () => {
  const shared = await import('@chemisttasker/shared-core');
  const ts = createRequire(import.meta.url)('typescript');
  const jsx = (type, props) => ({ type, props });
  const visual = id => new Proxy({ __esModule: true, default: id }, { get: (value, key) => value[key] ?? String(key) });
  const react = { useEffect() {}, lazy: load => ({ load }) };
  let user = null, loading = true, routes;
  const location = { pathname: '/dashboard/offer-requirements/18', search: '', hash: '' };
  const redirects = [];
  const auth = { useAuth: () => ({ user, isLoading: loading, isAdminUser: false, hasCapability: () => false }) };
  function execute(file, mocks, visualFallback = false) {
    const module = { exports: {} };
    const compiled = ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
    vm.runInNewContext(compiled, { module, exports: module.exports, URLSearchParams,
      window: { location: { ...location, replace: value => redirects.push(value) } }, document: { getElementById: () => ({}) },
      require(id) {
        if (id === 'react') return react;
        if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx };
        if (id in mocks) return mocks[id];
        if (visualFallback || id.startsWith('@mui/')) return visual(id);
        throw new Error(`Unmocked ${id}`);
      },
    });
    return module.exports;
  }
  const guard = execute('../src/components/ProtectedRoute.tsx', {
    '../contexts/AuthContext': auth,
    '../contexts/AhpraContext': { useAhpra: () => ({ loading: false, summary: null, refusal: null }) },
    './AhpraStatus': visual('AhpraStatus'), '../../landing_next/shared/browser-session': { loginHref },
    'react-router-dom': { Navigate: 'Navigate', Link: 'Link', useLocation: () => location },
    '@chemisttasker/shared-core': shared, '../utils/dashboardPath': { resolveDashboardPath },
    './routeAccess': { canAccessRoute }, './RouteAccessDenied': visual('RouteAccessDenied'),
  });
  execute('../src/main.tsx', {
    './components/ProtectedRoute': guard, './config/api': { initSharedCoreApi() {} },
    'react-dom/client': { createRoot: () => ({ render() {} }) },
    'react-router-dom': { createBrowserRouter: value => { routes = value; return {}; } },
  }, true);
  const find = rows => rows.find(row => row.path === 'dashboard/offer-requirements/:id')
    ?? rows.map(row => find(row.children ?? [])).find(Boolean);
  const route = find(routes);
  assert.ok(route); assert.equal(route.element.type, guard.default);
  assert.match(guard.default(route.element.props).props.children, /Loading authentication/);
  loading = false;
  assert.equal(guard.default(route.element.props).props.role, 'status'); assert.equal(redirects.length, 1);
  for (const role of ['PHARMACIST', 'OTHER_STAFF', 'EXPLORER', 'OWNER']) {
    user = { id: 7, role, is_mobile_verified: true, memberships: [] };
    assert.equal(guard.default(route.element.props), route.element.props.children);
  }
});

function sessionProviderHarness() {
  const require = createRequire(import.meta.url);
  const ts = require('typescript');
  const source = fs.readFileSync(new URL('../landing_next/shared/session-provider.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const slots = [], effects = [], listeners = new Map();
  let index = 0, mounted = false, sessionListener, current = Promise.resolve({ id: 1, role: 'PHARMACIST' });
  const react = {
    createContext: () => ({ Provider: 'Provider' }), useContext: () => {},
    useCallback: fn => fn,
    useState: initial => { const i = index++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
    useRef: initial => { const i = index++; return slots[i] ||= { current: initial }; },
    useEffect: fn => { if (!mounted) effects.push(fn); },
  };
  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports, window: {
    addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name),
  }, require: id => {
    if (id === '@chemisttasker/shared-core') return { browserSessionIsSignedOut: () => false, startBrowserLogoutRetry: () => () => {} };
    if (id === 'react') return react;
    if (id === 'react/jsx-runtime') return { jsx: (type, props, key) => ({ type, props, key }), jsxs: (type, props, key) => ({ type, props, key }) };
    if (id.includes('browser-session')) return { claimUserBrowserStorage: () => {}, watchSession: fn => { sessionListener = fn; return () => {}; } };
    if (id.includes('chemisttasker-api')) return { chemistTaskerApi: { account: { getCurrentUser: () => current } } };
    throw new Error(id);
  } });
  const render = () => { index = 0; const tree = module.exports.SessionProvider({ children: 'private workspace' }); if (!mounted) { mounted = true; effects.forEach(fn => fn()); } return tree; };
  return { render, reply: value => { current = Promise.resolve(value); }, fail: () => { current = Promise.reject(new Error('Offline')); }, event: (action, remote = true) => sessionListener(action, remote), focus: () => listeners.get('focus')() };
}

test('Next session changes invalidate same-tab state and ignore superseded identity requests', async () => {
  const app = sessionProviderHarness();
  app.render(); await new Promise(setImmediate);
  const alice = app.render();
  let finishBob;
  app.reply(new Promise(resolve => { finishBob = resolve; }));
  app.event('login', false);
  const waitingForBob = app.render();
  assert.equal(waitingForBob.props.value.user, null, 'local login clears the previous identity immediately');
  assert.notEqual(waitingForBob.key, alice.key);
  let finishCarol;
  app.reply(new Promise(resolve => { finishCarol = resolve; }));
  app.event('login');
  assert.notEqual(app.render().key, waitingForBob.key, 'each login discards any pending workspace state');
  finishCarol({ id: 3, role: 'OWNER' }); await new Promise(setImmediate);
  const carol = app.render();
  finishBob({ id: 2, role: 'OWNER' }); await new Promise(setImmediate);
  assert.equal(app.render().props.value.user.id, 3);
  assert.equal(app.render().key, carol.key, 'late responses cannot replace the legitimate current workspace');
});

test('Next session provider discards private workspace state across remote account changes and failures', async () => {
  const app = sessionProviderHarness();
  const loading = app.render(); await new Promise(setImmediate);
  const alice = app.render();
  assert.equal(alice.props.value.user.id, 1);
  assert.equal(alice.key, loading.key, 'first identity check does not remount the page');
  app.focus(); await new Promise(setImmediate);
  assert.equal(app.render().key, alice.key, 'same-account refresh preserves legitimate work');
  app.reply({ id: 2, role: 'OWNER' }); app.event('login');
  assert.notEqual(app.render().key, alice.key, 'unverified identity must unmount private state immediately');
  await new Promise(setImmediate);
  const bob = app.render();
  assert.equal(bob.props.value.user.id, 2);
  assert.notEqual(bob.key, alice.key);
  app.fail(); app.event('login'); await new Promise(setImmediate);
  const unavailable = app.render();
  assert.equal(unavailable.props.value.user, null);
  assert.notEqual(unavailable.key, bob.key);
  app.event('logout');
  assert.equal(app.render().props.value.status, 'anonymous');
  app.reply({ id: 3, role: 'PHARMACIST' }); app.event('login'); await new Promise(setImmediate);
  const restored = app.render();
  assert.equal(restored.props.value.user.id, 3);
  app.fail(); app.focus(); await new Promise(setImmediate);
  const blip = app.render();
  assert.equal(blip.props.value.status, 'unavailable');
  assert.equal(blip.key, restored.key, 'a network blip keeps the same account\'s unsaved work');
  app.reply({ id: 4, role: 'OWNER' }); app.focus(); await new Promise(setImmediate);
  assert.notEqual(app.render().key, restored.key, 'a different verified account remounts even without a session event');
});

test('verification and membership return links use the routed dashboard for the current account', () => {
  const otp = fs.readFileSync(new URL('../src/pages/MobileOTPVerify.tsx', import.meta.url), 'utf8');
  const membership = fs.readFileSync(new URL('../src/pages/MembershipApplyPage.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(otp, /location\.assign\('\/dashboard'\)/);
  assert.match(otp, /resolveDashboardPath\(/);
  assert.doesNotMatch(membership, /user\?'\/dashboard'/);
  assert.match(membership, /resolveDashboardPath\(user\.role\)/);
  const pricing = fs.readFileSync(new URL('../src/pages/PricingPage.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(pricing, /navigate\('\/dashboard'\)/);
  for (const role of ['OWNER', 'PHARMACIST', 'OTHER_STAFF', 'EXPLORER', 'ORG_ADMIN', 'PHARMACY_MANAGER']) {
    assert.notEqual(resolveDashboardPath(role), '/dashboard');
  }
  assert.match(membership, /:'\/login'/, 'anonymous visitors keep their legitimate login destination');
});

test('account connection errors reuse the styled recovery state and keep legitimate sessions mounted', () => {
  const auth = fs.readFileSync(new URL('../src/contexts/AuthContext.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(auth, /<button/);
  assert.match(auth, /<DashboardContentState[\s\S]*?kind="error"[\s\S]*?actionLabel="Reconnect"/);
  assert.match(auth, /await logoutSession\(API_BASE_URL\)/);
  const session = fs.readFileSync(new URL('../landing_next/shared/browser-session.ts', import.meta.url), 'utf8');
  assert.match(session, /window\.alert\(LOGOUT_QUEUED_MESSAGE\)/);
  const operations = fs.readFileSync(new URL('../../shared-core/src/domains/auth/browserOperations.ts', import.meta.url), 'utf8');
  assert.match(operations, /addEventListener\('online', retry\)/);
  assert.match(auth, /<AhpraProvider[^>]*>[{]children[}]<\/AhpraProvider>/);
});

for (const root of ['../landing_next/migrated/pages/', '../src/pages/']) test(`role-ineligible public shifts disable both whole-shift and slot application controls (${root})`, () => {
  const read = path => fs.readFileSync(new URL(root + path, import.meta.url), 'utf8');
  const board = read('PublicJobBoardPage.tsx');
  assert.match(board, /canApply: raw\.can_apply \?\? raw\.canApply/);
  const list = read('dashboard/sidebar/ShiftsBoard/components/ShiftList.tsx');
  for (const name of ['shiftActionsDisabled', 'slotActionsDisabled']) {
    const expression = list.match(new RegExp(`const ${name} = (.*);`))[1];
    const disabled = vm.runInNewContext(`shift => ${expression}`, { actionsDisabled: false, disableActionGuards: true, interactionLocked: false, slotLevelLocked: false });
    assert.equal(disabled({ canApply: false }), true);
    assert.equal(disabled({ canApply: true }), false);
    assert.equal(disabled({}), false, 'anonymous visitors can still start sign-in');
  }
});

test('reported phone targets retain at least 44px and desktop shell targets stay 46px', () => {
  const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  const map = read('../landing_next/migrated/pages/dashboard/sidebar/ShiftsBoard/components/ShiftList.tsx');
  assert.match(map, /aria-label={`Show map[\s\S]*?sx={{[^}]*minWidth: 44[^}]*minHeight: 44/);
  const report = read('../shared/ReportButton.tsx');
  assert.match(report, /minHeight: 44, minWidth: 44/);
  const css = read('../landing_next/app/globals.css');
  for (const rule of css.matchAll(/\.hero-personas>a\s*\{([^}]+)\}/g)) {
    for (const height of rule[1].matchAll(/min-height:\s*(\d+)px/g)) assert.ok(Number(height[1]) >= 44);
  }
  const shell = read('../src/layouts/DashboardTopShell.tsx');
  assert.match(shell, /width: { xs: 44, md: 46 }/);
  assert.match(shell, /height: { xs: 44, md: 46 }/);
});

test('return links preserve permitted destinations and reject external or login loops',()=>{
 for(const path of ['/content','/content/invite/example','/hubs/posts/12?reply=4#comments','/dashboard/pharmacist/overview'])assert.equal(safeNext(path),path);
 for(const path of ['https://example.com','//example.com','/\\example.com','/login?next=/login','javascript:alert(1)','/hubs/../../login','/dashboard/owner/logout?workspace=internal&pharmacy_id=2','/dashboard/admin/1/logout/','/dashboard/pharmacist/%6cogout',null])assert.equal(safeNext(path),null);
});

test('sign-in preserves Vite kiosk notice destinations',()=>{
 for(const path of ['/kiosk-link?source=kiosk&authorization_id=42','/attendance-pin?show_setup_code=1']){
  assert.equal(safeNext(path),path);
  assert.equal(new URL(loginHref(path),'https://example.test').searchParams.get('next'),path);
 }
 assert.equal(safeNext('/kiosk-link/other'),null);
 assert.equal(safeNext('/attendance-pin/other'),null);
});

test('logout route cannot force generic dashboard return after a different user logs in',()=>{
 assert.equal(loginHref('/dashboard/owner/logout'),'/login');
 assert.equal(loginHref('/dashboard/admin/101/logout/?foo=bar'),'/login');
 assert.equal(loginHref('/dashboard/owner/manage-pharmacies?view=detail'),'/login?next=%2Fdashboard%2Fowner%2Fmanage-pharmacies%3Fview%3Ddetail');
});

test('cookie authority only reconciles a known cross-user bearer identity',()=>{
 assert.equal(bearerBelongsToDifferentUser(11,12),true);
 assert.equal(bearerBelongsToDifferentUser(12,12),false);
 assert.equal(bearerBelongsToDifferentUser(null,12),false);
 assert.equal(bearerBelongsToDifferentUser(12,null),false);
});
test('concurrent consumers share one cookie refresh and failures release the pending request',async()=>{
 const original=globalThis.fetch;let rotations=0;
 globalThis.fetch=async url=>{await new Promise(resolve=>setTimeout(resolve,5));if(String(url).endsWith('/csrf/'))return Response.json({csrfToken:'test-csrf'});rotations++;return Response.json({access:'test-access',refresh:'test-refresh'});};
 try{const [a,b]=await Promise.all([refreshBrowserSession(apiRoot),refreshBrowserSession(apiRoot)]);assert.equal(rotations,1);assert.equal(a.access,b.access);
 globalThis.fetch=async()=>{throw new TypeError('Network unavailable');};await assert.rejects(refreshBrowserSession(apiRoot),/Network unavailable/);
 globalThis.fetch=async url=>Response.json(String(url).endsWith('/csrf/')?{csrfToken:'new-csrf'}:{access:'new-access',refresh:'new-refresh'});
 assert.equal((await refreshBrowserSession(apiRoot)).access,'new-access');
 }finally{globalThis.fetch=original;}
});

test('logout announces locally, waits for refresh and sends once',async()=>{
 const originalFetch=globalThis.fetch,originalWindow=globalThis.window,originalStorage=globalThis.localStorage;
 const restoreLocks=installBrowserLocks();
 const store=new Map();globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)};
 globalThis.window=new EventTarget();window.alert=()=>assert.fail('successful logout must not warn');const order=[];window.addEventListener('ct:session-changed',()=>order.push('announced'));
 let started, release;const requested=new Promise(resolve=>{started=resolve;});const pendingRefresh=new Promise(resolve=>{release=resolve;});
 globalThis.fetch=async url=>{if(String(url).endsWith('/csrf/'))return Response.json({csrfToken:'csrf'});if(String(url).includes('/refresh/')){started();await pendingRefresh;order.push('refresh');return Response.json({access:'access',refresh:'refresh'});}order.push('logout');return new Response(null,{status:204});};
 try{const refreshing=refreshBrowserSession(apiRoot);await requested;const first=logoutSession(apiRoot),second=logoutSession(apiRoot);assert.equal(first,second);assert.equal(refreshBrowserSession(apiRoot),refreshing);release();await assert.rejects(refreshing,/Session changed/);await first;assert.deepEqual(order,['announced','refresh','logout']);}
 finally{restoreLocks();globalThis.fetch=originalFetch;globalThis.window=originalWindow;globalThis.localStorage=originalStorage;}
});

test('failed logout queues revocation and retries without restoring the session',async()=>{
 const originalFetch=globalThis.fetch,originalWindow=globalThis.window,originalStorage=globalThis.localStorage;
 const restoreLocks=installBrowserLocks();
 const store=new Map();globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)};
 globalThis.window=new EventTarget();let announcements=0,alerts=0;window.alert=()=>alerts++;window.addEventListener('ct:session-changed',()=>announcements++);
 globalThis.fetch=async url=>String(url).endsWith('/csrf/')?Response.json({csrfToken:'csrf'}):Response.json({detail:'Try again'},{status:503});
 try{
  await logoutSession(apiRoot);
  assert.equal(announcements,1);assert.equal(alerts,1);assert.equal(store.get('ct:signed-out'),'1');
  assert.equal(JSON.parse(store.get('ct:pending-logout')).length,1);
  await assert.rejects(refreshBrowserSession(apiRoot),error=>error.status===401);
  let revocations=0;globalThis.fetch=async url=>{if(String(url).endsWith('/csrf/'))return Response.json({csrfToken:'csrf'});revocations++;return new Response(null,{status:204});};
  await browserLogoutQueue.retry();
  assert.equal(revocations,1);assert.equal(store.has('ct:pending-logout'),false);assert.equal(store.get('ct:signed-out'),'1');assert.equal(announcements,1);
 }finally{restoreLocks();globalThis.fetch=originalFetch;globalThis.window=originalWindow;globalThis.localStorage=originalStorage;}
});

test('refresh cannot signal signed-out state before the pending logout response is consumed',async()=>{
 const originalFetch=globalThis.fetch,originalWindow=globalThis.window,originalStorage=globalThis.localStorage;
 const restoreLocks=installBrowserLocks();
 const store=new Map();globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)};
 globalThis.window=new EventTarget();window.alert=()=>assert.fail('successful logout must not warn');let announcements=0;window.addEventListener('ct:session-changed',()=>announcements++);
 let release,started;const response=new Promise(resolve=>{release=resolve;});const requested=new Promise(resolve=>{started=resolve;});
 let refreshRequests=0;
 globalThis.fetch=async url=>{if(String(url).endsWith('/csrf/'))return Response.json({csrfToken:'csrf'});if(String(url).includes('/token/refresh/'))refreshRequests++;started();return response;};
 const leaving=logoutSession(apiRoot);
 try{
  await requested;
  let settled=false;const blocked=refreshBrowserSession(apiRoot).catch(error=>{settled=true;return error;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(settled,false,'401 handlers must not redirect while logout is still pending');
  assert.equal(announcements,1);
  release(new Response(null,{status:204}));await leaving;
  assert.equal((await blocked).status,401);
  assert.equal(announcements,1);assert.equal(refreshRequests,0);
 }finally{release(new Response(null,{status:204}));await leaving.catch(()=>{});restoreLocks();globalThis.fetch=originalFetch;globalThis.window=originalWindow;globalThis.localStorage=originalStorage;}
});

test('pharmacy admins inherit the owner-side workspace while capabilities remain separately enforceable',()=>{
 assert.equal(canAccessRoute({userRole:'PHARMACIST',requiredRole:'OWNER',isAdminUser:true}),true);
 assert.equal(canAccessRoute({userRole:'OWNER',requiredRole:'OWNER',isAdminUser:false}),true);
 assert.equal(canAccessRoute({userRole:'PHARMACIST',requireAdmin:true,isAdminUser:true}),true);
 assert.equal(canAccessRoute({userRole:'PHARMACIST',requiredRole:'ORG_ADMIN',hasOrgRole:true}),true);
 assert.equal(canAccessRoute({userRole:'PHARMACIST',requiredRole:'OWNER',isAdminUser:true,requiresCapability:true,hasRequiredCapability:false}),false);
});


test('public hub attachment URLs stay on the protected same-site endpoint',()=>{
 assert.equal(safeHubAttachmentUrl('/api/hub/attachments/42/',42),'/api/hub/attachments/42/');
 assert.equal(safeHubAttachmentUrl('/api/v1/public-hub/attachments/42/',42),'/api/hub/attachments/42/');
 for(const value of ['javascript:alert(1)','https://evil.example/file.pdf','//evil.example/file.pdf','/api/hub/attachments/43/','/media/private.pdf','data:text/html,x']){
  assert.equal(safeHubAttachmentUrl(value,42),undefined);
 }
});


test('capability-gated manager routes reject authenticated users without the capability',()=>{
 assert.equal(canAccessRoute({userRole:'PHARMACIST',requiresCapability:true,hasRequiredCapability:false}),false);
 assert.equal(canAccessRoute({userRole:'PHARMACIST',requiresCapability:true,hasRequiredCapability:true}),true);
 assert.equal(canAccessRoute({userRole:'OWNER',requiresCapability:true,hasRequiredCapability:true}),true);
});

const require = createRequire(import.meta.url);
const ts = require('typescript');

function evaluateInvoiceCode(code, context = {}) {
  return vm.runInNewContext(ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
}

for (const [editor, file, handler] of [
  ['web', '../src/pages/finance/InvoiceComposer.tsx', 'submit'],
  ['mobile', '../../frontend_mobile/roles/shared/invoices/FinanceInvoiceEditor.tsx', 'save'],
]) {
  for (const [scenario, customerId, assignments, expectedSaves] of [
    ['accepted shift without a saved customer', 0, [9], 1],
    ['external invoice without a customer', 0, [], 0],
    ['legitimate external customer', 7, [], 1],
  ]) test(`${editor} invoice save: ${scenario}`, async () => {
    const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    const start = source.indexOf(`  const ${handler} = async`);
    const code = source.slice(start, source.indexOf('  const field =', start));
    const saved = [], errors = [];
    const value = { customer_id: customerId, source_assignment_ids: assignments,
      issuer_name: 'Legitimate worker', lines: [{ description: 'Accepted work' }] };
    await evaluateInvoiceCode(`${code}\n${handler}({preventDefault() {}});`, {
      value, submitting: { current: false }, running: { current: false }, initial: undefined,
      setAttempted() {}, setBusy() {}, setBusinessOpen() {}, setError: error => errors.push(error),
      showError: error => errors.push(error), errorMessage: String,
      finance: { saveInvoice: async draft => saved.push(draft) }, onSaved: async () => {}, onClose() {},
    });
    assert.equal(saved.length, expectedSaves, errors.join('; '));
    if (expectedSaves) assert.equal(saved[0], value);
    else assert.ok(errors.some(Boolean), 'Missing external customer must still be rejected');
  });
}

test('legacy invoice recipients follow the active dashboard, including worker admin accounts', () => {
  const policy = fs.readFileSync(new URL('../src/utils/invoiceIssuer.ts', import.meta.url), 'utf8');
  const detail = fs.readFileSync(new URL('../src/pages/dashboard/sidebar/InvoiceDetailPage.tsx', import.meta.url), 'utf8');
  const decision = detail.match(/const is(?:Owner|Recipient) = (.+);/)[1];
  for (const [role, pathname, expected] of [
    ['ORG_ADMIN', '/dashboard/organization/invoice/42', true],
    ['PHARMACIST', '/dashboard/admin/101/invoice/42', true],
    ['OWNER', '/dashboard/owner/invoice/42', true],
    ['PHARMACIST', '/dashboard/pharmacist/invoice/42', false],
    ['OTHER_STAFF', '/dashboard/otherstaff/invoice/42', false],
  ]) {
    const exports = {};
    const recipient = evaluateInvoiceCode(`${policy}\n${decision}`, { exports, user: { role }, location: { pathname } });
    assert.equal(recipient, expected, `${role} in ${pathname}`);
  }
});

// Mobile invoice super defaults and onboarding overrides are exercised through
// the actual screen in frontend_mobile/scripts/invoice-generation.test.cjs.
test('cached chat activation refreshes missed messages before marking them read', async () => {
  const source = fs.readFileSync(new URL('../src/pages/dashboard/sidebar/chat/ChatPage.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const start = source.indexOf('  useEffect(() => {\n    if (!activeRoomId) return;');
  const boundary = '  }, [activeRoomId, roomReadKey, sessionGeneration]);';
  const boundaryStart = source.indexOf(boundary, start);
  assert.ok(start >= 0 && boundaryStart > start, 'the real room-activation effect must be evaluated');
  const end = boundaryStart + boundary.length;
  const output = ts.transpileModule(source.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const calls = [];
  let state = { 11: { messages: [{ id: 20, body: 'Seen', created_at: '2026-10-26T00:00:00Z' }], nextUrl: null, hasMore: false } };
  let releaseRoom;
  const room = new Promise(resolve => { releaseRoom = resolve; });
  const readAuthority = { current: { key: '4:7:11', status: 'pending' } };
  const context = vm.createContext({ activeRoomId: 11, activeRoomInInbox: true, roomReadKey: '4:7:11', sessionGeneration: 7, readAuthority, chatDomain,
    getSessionGeneration: () => 7, deniedRooms: { current: { ids: new Set() } },
    lostRoomAccess: error => error?.status === 403 || error?.status === 404,
    useEffect: fn => fn(), setTypingState: () => {}, setIsLoadingMore: () => {}, setRoomRead: () => {},
    setMessagesMap: update => { state = update(state); calls.push('render'); },
    fetchRoomMessagesService: async id => {
      assert.equal(id, 11);
      calls.push('fetch');
      return { messages: [{ id: 21, body: 'Missed', created_at: '2026-10-26T00:01:00Z' }, ...state[11].messages], next: '/page2' };
    },
    fetchRoom: async id => { assert.equal(id, 11); calls.push('authority'); return room; },
    markRoomAsReadService: async id => { assert.equal(id, 11); calls.push('read'); return null; },
    setRooms: () => {}, refreshUnreadCount: () => {}, console,
  });
  vm.runInContext(output, context);
  await new Promise(resolve => setTimeout(resolve, 0));
  // Phase 4 (32eb462a) starts the room authority read first; the history read still runs in parallel for inbox rooms.
  assert.deepEqual(calls, ['authority', 'fetch'], 'no read receipt before the room authority responds');
  releaseRoom({ id: 11 });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(calls, ['authority', 'fetch', 'render', 'read']);
  assert.equal(readAuthority.current.status, 'ready');
  assert.deepEqual(Array.from(state[11].messages, msg => msg.body), ['Seen', 'Missed']);
  assert.equal(state[11].nextUrl, '/page2');
  assert.equal(state[11].hasMore, true, 'missed messages beyond the latest page must remain reachable');
});

test('publishing workspace remounts private state on logout and account switch', () => {
  let session = { user: { id: 4 }, status: 'authenticated' };
  const code = fs.readFileSync(new URL('../landing_next/app/content/workspace.tsx', import.meta.url), 'utf8');
  const output = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  const context = vm.createContext({ module, exports: module.exports, require: id => {
    if (id.includes('session-provider')) return { useSession: () => session };
    if (id === 'react/jsx-runtime') return { jsx: (type, props, key) => ({ type, props, key }), jsxs: (type, props, key) => ({ type, props, key }), Fragment: 'Fragment' };
    if (id === 'react') return { useState: value => [typeof value === 'function' ? value() : value, () => {}], useEffect: () => {}, useCallback: value => value, useRef: current => ({ current }) };
    if (id.includes('rich-content')) return { emptyDocument: {} };
    return {};
  }});
  vm.runInContext(output, context);
  const workspaceFor = node => [node, ...[node?.props?.children].flat()].find(child =>
    child?.type?.name === 'ContentWorkspace');
  const signedIn = workspaceFor(module.exports.default());
  assert.equal(signedIn?.key, 4);
  assert.equal(signedIn.props.accountId, 4);
  session = { user: null, status: 'anonymous' };
  const signedOut = module.exports.default();
  assert.equal(signedOut.type.name, 'WorkspaceWelcome');
  assert.equal(workspaceFor(signedOut), undefined, 'logout must unmount the private workspace and its pending requests');
  session = { user: { id: 5 }, status: 'authenticated' };
  const switched = workspaceFor(module.exports.default());
  assert.equal(switched?.key, 5, 'another user must receive a fresh workspace');
  assert.notEqual(switched.key, signedIn.key);
  assert.equal(workspaceFor(module.exports.default()).key, switched.key, 'the same signed-in user keeps their draft');
});

function loadTokenService({ localStorage, sessionStorage, window, refreshBrowserSession, watchSession }) {
  const code = fs.readFileSync(new URL('../landing_next/migrated/utils/tokenService.ts', import.meta.url), 'utf8');
  const transpiled = (ts.transpileModule || ts.default?.transpileModule)(code, {
    compilerOptions: {
      module: (ts.ModuleKind || ts.default?.ModuleKind).CommonJS,
      target: (ts.ScriptTarget || ts.default?.ScriptTarget).ES2022,
    },
  }).outputText;

  const module = { exports: {} };
  const customRequire = (id) => {
    if (id.includes('browser-session')) return { refreshBrowserSession, watchSession: watchSession || (() => {}) };
    if (id.includes('api')) return { API_BASE_URL: 'https://example.test' };
    if (id.includes('shared-core')) return { browserWebSocketTicket: async () => 'ws-ticket' };
    return require(id);
  };

  const context = vm.createContext({
    module,
    exports: module.exports,
    require: customRequire,
    localStorage,
    sessionStorage,
    window,
    Event: globalThis.Event || class Event { constructor(type) { this.type = type; } },
    atob: globalThis.atob,
    Date: globalThis.Date,
    console: globalThis.console,
  });

  vm.runInContext(transpiled, context);
  return module.exports;
}

test('tokenService restoreTokensFromStorage cleans legacy tokens and retains local access in memory', async () => {
  const localMap = new Map([
    ['ct_access', 'legacy-local-access'],
    ['ct_refresh', 'legacy-local-refresh'],
    ['ct_auth_storage', 'local'],
  ]);
  const sessionMap = new Map([
    ['ct_access', 'legacy-session-access'],
    ['ct_refresh', 'legacy-session-refresh'],
  ]);
  const localStorage = {
    getItem: (k) => localMap.get(k) ?? null,
    setItem: (k, v) => localMap.set(k, String(v)),
    removeItem: (k) => localMap.delete(k),
  };
  const sessionStorage = {
    getItem: (k) => sessionMap.get(k) ?? null,
    setItem: (k, v) => sessionMap.set(k, String(v)),
    removeItem: (k) => sessionMap.delete(k),
  };
  const window = new EventTarget();
  const tokenService = loadTokenService({ localStorage, sessionStorage, window });

  await tokenService.restoreTokensFromStorage();
  assert.equal(tokenService.getAccessToken(), 'legacy-local-access');
  assert.equal(tokenService.getRefreshToken(), null);

  assert.equal(localMap.has('ct_access'), false);
  assert.equal(localMap.has('ct_refresh'), false);
  assert.equal(sessionMap.has('ct_access'), false);
  assert.equal(sessionMap.has('ct_refresh'), false);
  assert.equal(localMap.get('ct_auth_storage'), 'local');
});

test('tokenService restoreTokensFromStorage uses sessionStorage when configured and purges storage refresh', async () => {
  const localMap = new Map([
    ['ct_access', 'legacy-local-access'],
    ['ct_refresh', 'legacy-local-refresh'],
    ['ct_auth_storage', 'session'],
  ]);
  const sessionMap = new Map([
    ['ct_access', 'session-access-token'],
    ['ct_refresh', 'session-refresh-token'],
  ]);
  const localStorage = {
    getItem: (k) => localMap.get(k) ?? null,
    setItem: (k, v) => localMap.set(k, String(v)),
    removeItem: (k) => localMap.delete(k),
  };
  const sessionStorage = {
    getItem: (k) => sessionMap.get(k) ?? null,
    setItem: (k, v) => sessionMap.set(k, String(v)),
    removeItem: (k) => sessionMap.delete(k),
  };
  const window = new EventTarget();
  const tokenService = loadTokenService({ localStorage, sessionStorage, window });

  await tokenService.restoreTokensFromStorage();
  assert.equal(tokenService.getAccessToken(), 'session-access-token');
  assert.equal(tokenService.getRefreshToken(), null);

  assert.equal(localMap.has('ct_access'), false);
  assert.equal(localMap.has('ct_refresh'), false);
  assert.equal(sessionMap.has('ct_access'), false);
  assert.equal(sessionMap.has('ct_refresh'), false);
});

test('tokenService performs cookie-only refresh and clears in-memory tokens on logout', async () => {
  const localMap = new Map();
  const sessionMap = new Map();
  const localStorage = {
    getItem: (k) => localMap.get(k) ?? null,
    setItem: (k, v) => localMap.set(k, String(v)),
    removeItem: (k) => localMap.delete(k),
  };
  const sessionStorage = {
    getItem: (k) => sessionMap.get(k) ?? null,
    setItem: (k, v) => sessionMap.set(k, String(v)),
    removeItem: (k) => sessionMap.delete(k),
  };
  const window = new EventTarget();
  let watchCallback = null;
  const tokenService = loadTokenService({
    localStorage,
    sessionStorage,
    window,
    watchSession: (cb) => { watchCallback = cb; },
    refreshBrowserSession: async () => ({ access: 'cookie-access-token' }),
  });

  const refreshed = await tokenService.refreshCookieSession(true);
  assert.equal(refreshed?.access, 'cookie-access-token');
  assert.equal(tokenService.getAccessToken(), 'cookie-access-token');
  assert.equal(tokenService.getRefreshToken(), '');

  assert.equal(typeof watchCallback, 'function');
  watchCallback('logout');
  assert.equal(tokenService.getAccessToken(), null);
  assert.equal(tokenService.getRefreshToken(), null);
});

test('resolveDashboardPath maps roles to valid dashboard routes with optional subpath', () => {
  // Negative controls: non-standard roles or roles with underscores must not produce broken paths like /dashboard/orgstaff/shifts/123
  assert.equal(resolveDashboardPath('ORG_STAFF', 'shifts/123'), '/dashboard/organization/shifts/123');
  assert.equal(resolveDashboardPath('ORG_ADMIN', 'shifts/123'), '/dashboard/organization/shifts/123');
  assert.equal(resolveDashboardPath('ORG_OWNER', 'shifts/123'), '/dashboard/organization/shifts/123');
  assert.equal(resolveDashboardPath('CHIEF_ADMIN', 'shifts/123'), '/dashboard/organization/shifts/123');
  assert.equal(resolveDashboardPath('REGION_ADMIN', 'shifts/123'), '/dashboard/organization/shifts/123');
  assert.equal(resolveDashboardPath('ORGANIZATION', 'shifts/123'), '/dashboard/organization/shifts/123');
  assert.equal(resolveDashboardPath('PHARMACY_MANAGER', 'shifts/123'), '/dashboard/admin-invitations');

  // Positive controls: standard roles resolve to their respective dashboard paths
  assert.equal(resolveDashboardPath('OWNER', 'shifts/123'), '/dashboard/owner/shifts/123');
  assert.equal(resolveDashboardPath('PHARMACIST', 'shifts/123'), '/dashboard/pharmacist/shifts/123');
  assert.equal(resolveDashboardPath('OTHER_STAFF', 'shifts/123'), '/dashboard/otherstaff/shifts/123');
  assert.equal(resolveDashboardPath('EXPLORER', 'shifts/123'), '/dashboard/explorer/shifts/123');

  // Default overview path
  assert.equal(resolveDashboardPath('PHARMACIST'), '/dashboard/pharmacist/overview');
  assert.equal(resolveDashboardPath('ORG_STAFF'), '/dashboard/organization/overview');
  assert.equal(resolveDashboardPath(null), '/dashboard');
});


test('explicit logout routes are terminal routes outside protected dashboard shells', () => {
  const ts = createRequire(import.meta.url)('typescript');
  const source = fs.readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
  const ast = ts.createSourceFile('main.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let router;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === 'createBrowserRouter') router = node.arguments[0];
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(router && ts.isArrayLiteralExpression(router));
  const prop = (obj, name) => obj.properties.find(p => ts.isPropertyAssignment(p) && p.name.getText(ast) === name);
  const paths = ['owner', 'pharmacist', 'otherstaff', 'explorer', 'organization', 'admin/:pharmacyId'].map(role => 'dashboard/' + role + '/logout');
  const topLevel = router.elements.filter(ts.isObjectLiteralExpression);
  for (const path of paths) {
    const route = topLevel.find(obj => prop(obj, 'path')?.initializer.text === path);
    assert.ok(route, path + ' must not depend on authentication guards');
    assert.equal(prop(route, 'element')?.initializer.getText(ast), '<LogoutPage />');
    assert.equal(prop(route, 'children'), undefined);
  }
  assert.doesNotMatch(source, /path:\s*['"]logout['"]/);
  const guard = fs.readFileSync(new URL('../src/components/ProtectedRoute.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(guard, /endsWith\(['"]\/logout['"]\)/);
  assert.match(guard, /if \(!user\)\s*\{[\s\S]*?window\.location\.replace\(loginHref/);
});

test('logout page waits for revocation and does not navigate from a disposed effect', async () => {
  const ts = createRequire(import.meta.url)('typescript');
  const source = fs.readFileSync(new URL('../src/pages/dashboard/sidebar/LogoutPage.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  let effect, resolve;
  const pending = new Promise(r => { resolve = r; });
  const redirects = [];
  vm.runInNewContext(compiled, {
    module, exports: module.exports,
    require: id => {
      if (id === 'react') return { useEffect: callback => { effect = callback; } };
      if (id === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }) };
      if (id === '@mui/material') return { Typography: 'Typography' };
      if (id.endsWith('/AuthContext')) return { useAuth: () => ({ logout: () => pending }) };
      throw new Error(id);
    },
    window: { location: { replace: path => redirects.push(path) } },
  });
  const status = module.exports.default();
  assert.equal(status.props.role, 'status');
  const dispose = effect();
  dispose();
  module.exports.default();
  effect();
  assert.deepEqual(redirects, []);
  resolve(true);
  await pending;
  await Promise.resolve();
  assert.deepEqual(redirects, ['/login']);
});

test('F21 web access denials: wrong role vs missing permission reach the right reason, and only the account reason offers support', async () => {
  const shared = await import('@chemisttasker/shared-core');
  const ts = createRequire(import.meta.url)('typescript');
  const jsx = (type, props) => ({ type, props });
  const flat = (node, out = []) => {
    if (Array.isArray(node)) node.forEach(child => flat(child, out));
    else if (node && typeof node === 'object') { out.push(node); flat(node.props?.children, out); }
    return out;
  };
  let user = { id: 5, role: 'PHARMACIST', is_mobile_verified: true, memberships: [] };
  let capability = false;
  const location = { pathname: '/dashboard/owner/manage-pharmacies', search: '', hash: '' };
  const auth = { useAuth: () => ({ user, isLoading: false, isAdminUser: false, hasCapability: () => capability }) };
  const execute = (file, mocks) => {
    const module = { exports: {} };
    const compiled = ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
    vm.runInNewContext(compiled, { module, exports: module.exports, window: { location: { replace() {} } }, require(id) {
      if (id === 'react') return { useEffect() {}, useState: initial => [initial, () => {}], useRef: current => ({ current }) };
      if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
      if (id in mocks) return mocks[id];
      if (id.startsWith('@mui/')) return new Proxy({}, { get: (_, key) => String(key) });
      throw new Error(`Unmocked ${id}`);
    } });
    return module.exports;
  };
  const denied = execute('../src/components/RouteAccessDenied.tsx', {
    'react-router-dom': { Link: 'Link' }, '@chemisttasker/shared-core': shared, '../contexts/AuthContext': auth,
    '../theme/sleekTheme': { EnsureColorMode: 'EnsureColorMode' },
  });
  const guard = execute('../src/components/ProtectedRoute.tsx', {
    '../contexts/AuthContext': auth,
    '../contexts/AhpraContext': { useAhpra: () => ({ loading: false, summary: null, refusal: null }) },
    './AhpraStatus': { __esModule: true, default: 'AhpraStatus' }, '../../landing_next/shared/browser-session': { loginHref: x => x },
    'react-router-dom': { Navigate: 'Navigate', Link: 'Link', useLocation: () => location },
    '@chemisttasker/shared-core': shared, '../utils/dashboardPath': { resolveDashboardPath }, './routeAccess': { canAccessRoute },
    './RouteAccessDenied': denied,
  });
  const render = element => flat(element.type(element.props));
  const words = nodes => nodes.filter(n => n.type === 'Typography').map(n => n.props.children).join(' | ');
  const supportOffered = nodes => nodes.some(n => n.type === denied.ContactSupportButton);

  const role = guard.default({ children: 'owner content', requiredRole: 'OWNER' });
  assert.equal(role.props.reason, 'role');
  let nodes = render(role);
  assert.match(words(nodes), /This page is for pharmacy owners\. You’re signed in as a pharmacist\./);
  assert.equal(supportOffered(nodes), false);
  assert.equal(nodes.find(n => n.type === 'Button' && n.props.to)?.props.children, 'Back to my dashboard');

  location.pathname = '/dashboard/workforce/leave';
  const permission = guard.default({ children: 'leave', requiredCapability: 'MANAGE_ROSTER' });
  assert.equal(permission.props.reason, 'permission');
  nodes = render(permission);
  assert.match(words(nodes), /You don’t have access to this at the pharmacy\. If you think this is a mistake, contact the pharmacy’s owner or admin\./);
  assert.equal(supportOffered(nodes), false);
  assert.doesNotMatch(words(nodes), /support|ChemistTasker team/i);

  nodes = render(jsx(denied.default, { requestedPath: '/dashboard/pharmacist/chat', dashboardPath: '/d', reason: 'account' }));
  assert.match(words(nodes), /Account Access Paused/);
  assert.equal(supportOffered(nodes), true);

  // Positive controls: the owner and a capable manager still get the protected content.
  user = { ...user, role: 'OWNER' };
  assert.equal(guard.default({ children: 'owner content', requiredRole: 'OWNER' }), 'owner content');
  capability = true; user = { ...user, role: 'PHARMACIST' };
  assert.equal(guard.default({ children: 'leave', requiredCapability: 'MANAGE_ROSTER' }), 'leave');
});

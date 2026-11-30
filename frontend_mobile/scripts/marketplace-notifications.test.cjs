const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createHookScheduler, createInbox, deferred, load } = require('./m4-notification-harness.cjs');
const navigation = load('utils/notificationNavigation.ts', {
  '@/roles/shared/shifts/shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
  '@/features/explore/publicHubRoutes': load('features/explore/publicHubRoutes.ts', {}),
});
const resolve = navigation.resolveMarketplaceNotificationRoute;
const payload = { kind: 'marketplace_update', category: 'marketplace', important: true };
const destinations = ['/marketplace', '/marketplace/mine', '/marketplace/exchanges', '/marketplace/transfers', '/marketplace/catalogue', '/terms-of-service'];
const row = (id = 901, action_url = '/marketplace/mine', data = payload) => ({ id, action_url, payload: data,
  title: 'Marketplace update', body: 'Review your marketplace account.', type: 'alert', read_at: null, created_at: '2026-11-30T00:00:00Z' });
const response = (id = 901, action_url = '/marketplace/mine', data = payload) => ({ notification: { request: { content: { data: { ...data, notification_id: id, action_url } } } } });

test('marketplace kinds accept only the six finite relative destinations', () => {
  for (const kind of ['marketplace_update', 'marketplace_terms_changed', 'marketplace_moderation']) {
    for (const actionUrl of destinations) assert.equal(resolve({ actionUrl, payload: { kind } }), actionUrl === '/terms-of-service' ? '/marketplace' : actionUrl);
  }
  for (const actionUrl of [null, true, [], {}, '/marketplace/', '/marketplace//mine', '/marketplace?listing=13', '/marketplace#private',
    '/marketplace/catalogue?access_token=secret', '//evil.test/marketplace', 'https://chemisttasker.com.au/marketplace',
    'https://evil.test/marketplace', '/marketplace/../dashboard/ratings', '/marketplace%2ftransfers', '/marketplace\\mine',
    ' /marketplace', '/marketplace\n', '/dashboard/ratings', '/dashboard/calendar?date=2026-11-30']) {
    assert.equal(resolve({ actionUrl, payload }), null, String(actionUrl));
  }
  assert.equal(resolve({ actionUrl: '/marketplace', payload: { kind: 'marketplace_unknown' } }), null);
  assert.equal(resolve({ actionUrl: '/marketplace', payload: { category: 'marketplace' } }), null);
  assert.equal(resolve({ actionUrl: '/dashboard/ratings', payload: { kind: 'rating_received' } }), undefined);
});

function gate(options = {}) {
  const engine = createHookScheduler();
  const state = { user: options.signedOut ? null : { id: 4 }, session: 0, routes: [], pending: [], requests: [], listeners: [], last: options.last || null, cleared: 0 };
  const router = { push: value => state.routes.push(value) };
  const registry = { requestNavigation: callback => {
    if (!options.defer) { callback(); return Promise.resolve(true); }
    const request = deferred(); state.pending.push({ callback, ...request }); return request.promise;
  } };
  const component = load('features/ratings/RatingNotificationGate.tsx', {
    react: engine.react,
    'expo-notifications': {
      addNotificationResponseReceivedListener: callback => { state.listeners.push(callback); return { remove() {} }; },
      getLastNotificationResponse: () => state.last,
      clearLastNotificationResponse: () => { state.cleared++; state.last = null; },
    },
    'expo-router': { useRouter: () => router },
    '@chemisttasker/shared-core': { getAlertById: id => { const request = deferred(); state.requests.push({ id, ...request }); return request.promise; } },
    '@/context/AuthContext': { useAuth: () => ({ user: state.user }) },
    '@/roles/shared/forms/UnsavedChangesRegistryProvider': { useUnsavedChangesRegistry: () => registry },
    '@/utils/authSession': { getSessionGeneration: () => state.session },
    '@/utils/notificationNavigation': navigation,
  }).default;
  return { state, settle: () => engine.settle(component), unmount: engine.unmount };
}

test('cold-start marketplace waits for authentication, verifies persisted destination and deduplicates the live tap', async () => {
  const h = gate({ signedOut: true, last: response() }); await h.settle();
  assert.equal(h.state.listeners.length, 0); assert.equal(h.state.requests.length, 0);
  h.state.user = { id: 4 }; await h.settle();
  h.state.listeners[0](response()); await h.settle();
  assert.equal(h.state.requests.length, 1); assert.equal(h.state.requests[0].id, 901);
  assert.deepEqual(h.state.routes, []);
  h.state.requests[0].resolve(row(901, '/marketplace/transfers')); await h.settle();
  assert.deepEqual(h.state.routes, ['/marketplace/transfers']); assert.equal(h.state.cleared, 1);
  h.state.listeners[0](response()); await h.settle();
  assert.equal(h.state.requests.length, 1); h.unmount();
});

test('private alert lookup failure, mismatched id, unsupported kind or bad persisted path cannot restore a push route', async () => {
  for (const record of [Error('404 denied'), row(902), row(901, '/dashboard/ratings', { kind: 'rating_received' }),
    row(901, 'https://evil.test/marketplace'), row(901, '/marketplace', { kind: 'marketplace_future_kind' })]) {
    const h = gate(); await h.settle(); h.state.listeners[0](response());
    if (record instanceof Error) h.state.requests[0].reject(record); else h.state.requests[0].resolve(record);
    await h.settle(); assert.deepEqual(h.state.routes, []); assert.equal(h.state.cleared, 0); h.unmount();
  }
});

test('malformed push intent or identifier never reaches private alert lookup', async () => {
  const h = gate(); await h.settle();
  for (const id of [0, true, '01', '1.0', [], {}, 9007199254740992]) h.state.listeners[0](response(id));
  for (const action of ['//evil.test/marketplace', '/dashboard/ratings', '/marketplace?private=1']) h.state.listeners[0](response(901, action));
  h.state.listeners[0](response(901, '/marketplace', { kind: 'marketplace_future' }));
  assert.equal(h.state.requests.length, 0); assert.deepEqual(h.state.routes, []); h.unmount();
});

for (const transition of ['logout', 'account', 'access-scope', 'unmount']) {
  test(`pending marketplace push completion is ignored after ${transition}`, async () => {
    const h = gate(); await h.settle(); h.state.listeners[0](response());
    if (transition === 'logout') h.state.session++;
    if (transition === 'account') { h.state.user = { id: 9 }; await h.settle(); }
    if (transition === 'access-scope') { h.state.user = { id: 4, memberships: [] }; await h.settle(); }
    if (transition === 'unmount') h.unmount();
    h.state.requests[0].resolve(row()); await h.settle();
    assert.deepEqual(h.state.routes, []); h.unmount();
  });
}

test('marketplace respects cancelled unsaved navigation and fences a delayed confirmation after logout', async () => {
  const h = gate({ defer: true }); await h.settle();
  h.state.listeners[0](response()); h.state.requests[0].resolve(row()); await h.settle();
  h.state.pending[0].resolve(false); await h.settle();
  h.state.listeners[0](response()); assert.equal(h.state.requests.length, 2);
  h.state.requests[1].resolve(row()); await h.settle();
  h.state.session++;
  h.state.pending[1].callback(); h.state.pending[1].resolve(true); await h.settle();
  assert.deepEqual(h.state.routes, []); h.unmount();
});

test('native inbox re-fetches the alert, uses persisted terms destination and marks read only after verification', async () => {
  const h = createInbox(), request = deferred();
  h.waitFor(1, { results: [row()], next: null }); h.waitForAlert(901, request);
  await h.focus(); await h.press(901); await h.press(901);
  assert.equal(h.calls.filter(call => call[0] === 'GET_ALERT').length, 1);
  assert.equal(h.calls.filter(call => call[0] === 'POST').length, 0);
  assert.deepEqual(h.routes, []);
  request.resolve(row(901, '/terms-of-service', { ...payload, kind: 'marketplace_terms_changed' }));
  await h.settle();
  assert.deepEqual(h.routes, ['/marketplace']); assert.equal(h.calls.filter(call => call[0] === 'POST').length, 1); h.unmount();
});

for (const transition of ['logout', 'account', 'scope', 'blur', 'unmount']) {
  test(`native inbox cannot navigate or mark a late marketplace alert after ${transition}`, async () => {
    const h = createInbox(), request = deferred();
    h.waitFor(1, { results: [row()], next: null }); h.waitForAlert(901, request);
    await h.focus(); await h.press(901);
    if (transition === 'logout') h.scope.sessionGeneration = 1;
    if (transition === 'account') { h.waitFor(1, { results: [], next: null }); h.scope.user = { id: 2222, role: 'OWNER' }; await h.settle(); }
    if (transition === 'scope') { h.scope.pathname = '/alert-settings'; await h.settle(); }
    if (transition === 'blur') h.blur();
    if (transition === 'unmount') h.unmount();
    request.resolve(row()); await h.flush();
    assert.deepEqual(h.routes, []); assert.equal(h.calls.filter(call => call[0] === 'POST').length, 0); h.unmount();
  });
}

test('native inbox leaves denied and malformed marketplace alerts in place without a legacy route', async () => {
  for (const detail of [Error('Not found'), row(902), row(901, '/dashboard/calendar?date=2026-11-30'), row(901, '/marketplace', { kind: 'billing' })]) {
    const h = createInbox(); h.waitFor(1, { results: [row()], next: null }); h.waitForAlert(901, detail);
    await h.focus(); await h.press(901);
    assert.deepEqual(h.routes, []); assert.equal(h.calls.filter(call => call[0] === 'POST').length, 0); h.unmount();
  }
});

// Exercise each production listener's actual effect, including the root kiosk fallback.
test('all persona and kiosk listeners defer marketplace alerts to the verified root gate', () => {
  for (const shell of ['owner', 'organization', 'pharmacist', 'otherstaff', 'explorer', 'kiosk']) {
    const filename = path.resolve(__dirname, '..', 'app', ...(shell === 'kiosk' ? [] : [shell]), '_layout.tsx');
    const source = fs.readFileSync(filename, 'utf8');
    const ast = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const matches = [];
    const visit = node => {
      if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect'
        && node.arguments[0]?.getText(ast).includes('Notifications.addNotificationResponseReceivedListener')) matches.push(node.arguments[0].getText(ast));
      ts.forEachChild(node, visit);
    };
    visit(ast); assert.equal(matches.length, 1, shell);
    const code = ts.transpileModule(`export const register = ${matches[0]};`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const module = { exports: {} }, routes = [];
    let listener;
    vm.runInNewContext(code, { exports: module.exports, module, ...navigation,
      Notifications: { addNotificationResponseReceivedListener: callback => { listener = callback; return { remove() {} }; } },
      getSessionGeneration: () => 0, guardedNavigation: callback => callback(), pushWithGuard: route => routes.push(route),
      router: { push: route => routes.push(route) }, requestNavigation: callback => callback(),
      user: { id: 1, role: 'OWNER' }, organizationRole: 'ORG_ADMIN', persona: shell, adminCan: () => true, hasCapability: () => true,
      ...load('utils/chatRoutes.ts', {}),
    });
    const cleanup = module.exports.register();
    for (const action of ['/marketplace/mine', '/dashboard/calendar?date=2026-11-30', '/dashboard/ratings']) {
      listener(response(901, action, { ...payload, room_id: 88, date: '2026-11-30', kiosk_link_route: '/attendance-pin?show_setup_code=1' }));
    }
    assert.deepEqual(routes, [], shell); cleanup();
  }
});

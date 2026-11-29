const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../node_modules/typescript');
const { createInbox, load, organizationPolicy } = require('./m4-notification-harness.cjs');
const { getOrganizationMembership } = organizationPolicy();

const surface = load('roles/shared/shifts/shiftSurface.ts', {});
const navigation = load('utils/notificationNavigation.ts', {
  '@/roles/shared/shifts/shiftSurface': surface,
  '@/features/explore/publicHubRoutes': load('features/explore/publicHubRoutes.ts', {}),
});
const resolve = navigation.resolveBillingNotificationRoute;
const ownerUrl = '/dashboard/owner/overview?view=billing';
const orgUrl = '/dashboard/organization/overview?billing=1&pharmacy_id=27';
const billing = { kind: 'subscription_payment_failed', pharmacy_id: 27 };
const alertPayload = { kind: 'subscription_payment_failed', category: 'money', important: true };

test('canonical billing alerts reconstruct only the authorized native destination', () => {
  for (const actionUrl of [ownerUrl, `https://chemisttasker.com.au${ownerUrl}`, `https://www.chemisttasker.com.au${ownerUrl}`]) {
    assert.equal(resolve({ actionUrl, payload: billing, userRole: 'OWNER' }), '/owner/subscription-seats');
  }
  for (const actionUrl of [orgUrl, `https://chemisttasker.com.au${orgUrl}`, '/dashboard/organization/overview?pharmacy_id=27&billing=1']) {
    assert.equal(resolve({ actionUrl, payload: billing, userRole: 'ORG_ADMIN' }), '/organization/profile?billing=1&pharmacy_id=27');
  }
  assert.equal(resolve({ payload: billing, userRole: 'OWNER' }), '/owner/subscription-seats');
  assert.equal(resolve({ payload: { ...billing, kind: 'subscription_grace_ended' }, userRole: 'ORG_ADMIN' }), '/organization/profile?billing=1&pharmacy_id=27');
  assert.equal(resolve({ actionUrl: ownerUrl, userRole: 'OWNER' }), '/owner/subscription-seats');
  assert.equal(resolve({ actionUrl: orgUrl, userRole: 'ORG_STAFF', organizationRole: 'ORG_ADMIN' }), '/organization/profile?billing=1&pharmacy_id=27');
  assert.equal(resolve({ actionUrl: '/dashboard/calendar?pharmacy_id=27', userRole: 'OWNER' }), undefined);
});

test('recognized billing alerts reject unsafe URLs, ambiguous parameters and unauthorized roles without fallback', () => {
  const urls = [
    '//chemisttasker.com.au' + ownerUrl, 'http://chemisttasker.com.au' + ownerUrl,
    'https://evil.example' + ownerUrl, 'https://chemisttasker.com.au.evil.example' + ownerUrl,
    'https://user:secret@chemisttasker.com.au' + ownerUrl, 'https://chemisttasker.com.au:444' + ownerUrl,
    'https:\\chemisttasker.com.au' + ownerUrl, ` ${ownerUrl}`, `${ownerUrl} `,
    '/dashboard/owner/over\nview?view=billing', `${ownerUrl}#token`, `${ownerUrl}&access_token=secret`,
    `${ownerUrl}&view=billing`, '/dashboard/owner/overview?view=other',
    '/dashboard/calendar?pharmacy_id=27', 'javascript:alert(1)', 'mailto:owner@example.test',
    orgUrl, '/owner/subscription-seats', '/dashboard/owner/overview?VIEW=billing',
  ];
  for (const actionUrl of urls) assert.equal(resolve({ actionUrl, payload: billing, userRole: 'OWNER' }), null, actionUrl);
  for (const role of ['ORG_MEMBER', 'ORG_USER', 'PHARMACIST', 'OTHER_STAFF', 'EXPLORER', 'ADMIN', '', null]) {
    assert.equal(resolve({ actionUrl: orgUrl, payload: billing, userRole: role }), null, String(role));
    assert.equal(resolve({ actionUrl: ownerUrl, payload: billing, userRole: role }), null, String(role));
  }
  for (const id of ['0', '-2', '1.5', '1e2', '01', 'Infinity', '9007199254740992', '27&pharmacy_id=28']) {
    assert.equal(resolve({ actionUrl: '/dashboard/organization/overview?billing=1&pharmacy_id=' + id,
      payload: billing, userRole: 'ORG_ADMIN' }), null, id);
  }
  for (const suffix of ['&billing=1', '&redirect=https://evil.example', '&token=secret']) {
    assert.equal(resolve({ actionUrl: orgUrl + suffix, payload: billing, userRole: 'ORG_ADMIN' }), null);
  }
  assert.equal(resolve({ actionUrl: orgUrl, payload: { ...billing, pharmacy_id: 28 }, userRole: 'ORG_ADMIN' }), null);
  for (const organizationRole of [undefined, 'CHIEF_ADMIN', 'REGION_ADMIN']) {
    assert.equal(resolve({ actionUrl: orgUrl, payload: { ...billing, role: 'ORG_ADMIN' }, userRole: 'ORG_STAFF', organizationRole }), null);
  }
  for (const pharmacy_id of [[], {}, true, null, '27.0', -1]) {
    assert.equal(resolve({ payload: { ...billing, pharmacy_id }, userRole: 'ORG_ADMIN' }), null);
  }
});

const row = (actionUrl, payload = alertPayload) => ({
  id: 901, title: 'Subscription needs attention', body: 'Review billing', type: 'system',
  action_url: actionUrl, payload, created_at: '2026-11-29T10:00:00Z', read_at: null,
});
const page = records => ({ results: records, next: null, count: records.length });
function pressCallback(h) {
  const list = h.list();
  const tree = list.props.renderItem({ item: list.props.data[0] });
  const find = value => {
    if (Array.isArray(value)) return value.map(find).find(Boolean);
    if (!value || typeof value !== 'object') return null;
    return value.type === 'Pressable' ? value.props.onPress : find(value.props?.children);
  };
  const callback = find(tree);
  assert.equal(typeof callback, 'function');
  return callback;
}

for (const [role, url, expected] of [
  ['OWNER', ownerUrl, '/owner/subscription-seats'],
  ['ORG_STAFF', orgUrl, '/organization/profile?billing=1&pharmacy_id=27'],
]) {
  test(`actual ${role} inbox tap opens billing and records its read receipt`, async () => {
    const h = createInbox();
    h.scope.user = { id: 1001, role, memberships: role === 'ORG_STAFF' ? [{ organization_id: 77, role: 'ORG_ADMIN' }] : [] };
    h.scope.pathname = role === 'OWNER' ? '/owner/notifications' : '/organization/notifications';
    h.waitFor(1, page([row(url)])); await h.focus();
    assert.equal(h.calls.filter(call => call[0] === 'POST').length, 0);
    await h.press(901);
    assert.deepEqual(h.routes, [expected]);
    assert.equal(h.calls.filter(call => call[0] === 'POST').length, 1);
    h.unmount();
  });
}

test('actual inbox blocks a malformed billing alert from falling through to the pharmacy calendar', async () => {
  const h = createInbox();
  h.scope.user = { id: 1001, role: 'OWNER' };
  h.waitFor(1, page([row('https://evil.example/dashboard/owner/overview?view=billing')]));
  await h.focus(); await h.press(901);
  assert.deepEqual(h.routes, []);
  h.unmount();
});

test('actual ORG_STAFF inbox rejects chief and missing organization authority, regardless of notice role', async () => {
  for (const role of ['CHIEF_ADMIN', 'REGION_ADMIN', null]) {
    const h = createInbox();
    h.scope.user = { id: 1001, role: 'ORG_STAFF', memberships: role ? [{ organization_id: 77, role }] : [] };
    h.scope.pathname = '/organization/notifications';
    h.waitFor(1, page([row(orgUrl, { ...alertPayload, role: 'ORG_ADMIN' })]));
    await h.focus(); await h.press(901);
    assert.deepEqual(h.routes, []);
    h.unmount();
  }
});

for (const transition of ['session', 'account', 'unmount']) {
  test(`captured inbox callback cannot navigate or mark an old alert after ${transition}`, async () => {
    const h = createInbox();
    h.scope.user = { id: 1001, role: 'OWNER' };
    h.waitFor(1, page([row(ownerUrl)])); await h.focus();
    const onPress = pressCallback(h);
    if (transition === 'session') h.scope.sessionGeneration = 1;
    if (transition === 'account') { h.scope.user = { id: 2002, role: 'OWNER' }; h.list(); }
    if (transition === 'unmount') h.unmount();
    onPress(); await h.flush();
    assert.deepEqual(h.routes, []);
    assert.equal(h.calls.filter(call => call[0] === 'POST').length, 0);
    if (transition !== 'unmount') h.unmount();
  });
}

// Execute the exact effect from each production layout. Only native registration,
// unsaved-form confirmation and navigation are boundaries; the callback and its
// cleanup/session checks remain production code, with the real route resolver.
function createPushListener(shell, deferNavigation = false, membershipRole = 'ORG_ADMIN') {
  const filename = path.resolve(__dirname, '..', 'app', shell, '_layout.tsx');
  const source = fs.readFileSync(filename, 'utf8');
  const ast = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const matches = [];
  const visit = node => {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect'
      && node.arguments[0]?.getText(ast).includes('Notifications.addNotificationResponseReceivedListener')) {
      matches.push(node.arguments[0].getText(ast));
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.equal(matches.length, 1, 'one actual push response registration per shell');
  const code = ts.transpileModule(`export const register = ${matches[0]};`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const state = { session: 0, removed: 0, routes: [], pending: [], listener: null };
  const user = { id: 1001, role: shell === 'owner' ? 'OWNER' : 'ORG_STAFF',
    memberships: shell === 'organization' && membershipRole ? [{ organization_id: 77, role: membershipRole }] : [] };
  const module = { exports: {} };
  vm.runInNewContext(code, {
    exports: module.exports, module, ...navigation,
    getSessionGeneration: () => state.session,
    Notifications: { addNotificationResponseReceivedListener(callback) {
      state.listener = callback; return { remove() { state.removed++; } };
    } },
    guardedNavigation: callback => deferNavigation ? state.pending.push(callback) : callback(),
    router: { push: route => state.routes.push(route) },
    user, organizationRole: getOrganizationMembership(user)?.role,
    persona: shell, adminCan: () => false, hasCapability: () => false,
    ...load('utils/chatRoutes.ts', {}),
  }, { filename });
  const cleanup = module.exports.register();
  return { state, cleanup, receive: data => state.listener({ notification: { request: { content: { data } } } }) };
}

test('actual organization push callback requires ORG_ADMIN membership on the raw ORG_STAFF account', () => {
  for (const role of ['CHIEF_ADMIN', 'REGION_ADMIN', null]) {
    const h = createPushListener('organization', false, role);
    h.receive({ ...alertPayload, role: 'ORG_ADMIN', action_url: orgUrl, notification_id: 901 });
    assert.deepEqual(h.state.routes, []);
    h.cleanup();
  }
});

for (const [shell, url, expected] of [
  ['owner', ownerUrl, '/owner/subscription-seats'],
  ['organization', orgUrl, '/organization/profile?billing=1&pharmacy_id=27'],
]) {
  test(`actual ${shell} push callback honors billing allowlist, session and teardown`, () => {
    const h = createPushListener(shell);
    h.receive({ ...alertPayload, action_url: url, notification_id: 901 });
    assert.deepEqual(h.state.routes, [expected]);
    h.receive({ ...alertPayload, action_url: url + '&access_token=forbidden', notification_id: 901 });
    assert.equal(h.state.routes.length, 1);
    h.state.session++;
    h.receive({ ...alertPayload, action_url: url, notification_id: 901 });
    assert.equal(h.state.routes.length, 1);
    h.cleanup();
    assert.equal(h.state.removed, 1);
    h.receive({ ...alertPayload, action_url: url, notification_id: 901 });
    assert.equal(h.state.routes.length, 1);
  });
  test(`actual ${shell} delayed unsaved-form confirmation cannot cross a session boundary`, () => {
    const h = createPushListener(shell, true);
    h.receive({ ...alertPayload, action_url: url, notification_id: 901 });
    assert.equal(h.state.pending.length, 1);
    h.state.session++;
    h.state.pending[0]();
    assert.deepEqual(h.state.routes, []);
    h.cleanup();
  });
}

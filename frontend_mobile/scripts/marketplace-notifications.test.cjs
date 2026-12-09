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

test('offer requirement receipts admit only a finite exact offer route and never fall through to shifts', () => {
  const payload = { kind: 'offer_requirements_changed', offer_id: 18 };
  assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: '/dashboard/offer-requirements/18', payload }), '/offer-requirements/18');
  assert.equal(navigation.verifiedAccountNotificationFamily(payload), 'offer_requirements_changed');
  for (const actionUrl of ['/dashboard/offer-requirements/018', '/dashboard/offer-requirements/0', '/dashboard/offer-requirements/19',
    '/dashboard/offer-requirements/18?version=3', '/dashboard/offer-requirements/18#confirm', '/dashboard/offer-requirements/18/',
    '/dashboard/offer-requirements/9007199254740992', 'https://chemisttasker.com.au/dashboard/offer-requirements/18',
    '//evil.test/dashboard/offer-requirements/18', '/dashboard/offer-requirements/%31%38', '/dashboard/offer-requirements/18\n']) {
    assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl, payload }), null, actionUrl);
  }
  assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: '/dashboard/offer-requirements/18', payload: { kind: 'offer_requirements_future' } }), null);
  assert.equal(navigation.resolveShiftNotificationRoute({ actionUrl: '/dashboard/offer-requirements/18', payload: { ...payload, shift_id: 9 }, userRole: 'PHARMACIST' }), null);
});
const row = (id = 901, action_url = '/marketplace/mine', data = payload) => ({ id, action_url, payload: data,
  title: 'Marketplace update', body: 'Review your marketplace account.', type: 'alert', read_at: null, created_at: '2026-11-30T00:00:00Z' });
const response = (id = 901, action_url = '/marketplace/mine', data = payload) => ({ notification: { request: { content: { data: { ...data, notification_id: id, action_url } } } } });

test('booking-note receipts admit only the exact private inbox and never a generic shift fallback', () => {
  const data = { kind: 'booking_note_added', shift_id: 4 };
  assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: '/dashboard/alerts', payload: data }), '/notifications');
  assert.equal(navigation.verifiedAccountNotificationFamily(data), 'booking_note_added');
  for (const actionUrl of ['/dashboard/alerts?shift_id=4', '/dashboard/alerts/', '/dashboard/alerts#note',
    '/dashboard/shifts/4', 'https://chemisttasker.com.au/dashboard/alerts', '//evil.test', '/dashboard/alerts\n']) {
    assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl, payload: data }), null, actionUrl);
  }
  assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: '/dashboard/alerts', payload: { kind: 'booking_note_future' } }), null);
  for (const kind of ['booking_note_added', 'booking_note_future']) {
    assert.equal(navigation.resolveShiftNotificationRoute({ actionUrl: '/dashboard/alerts', payload: { kind, shift_id: 4 }, userRole: 'PHARMACIST' }), null);
  }
});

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
  const state = { user: options.signedOut ? null : { id: 4, role: options.role }, session: 0, routes: [], pending: [], requests: [], listeners: [], last: options.last || null, cleared: 0 };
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

test('offer requirement push verifies the persisted receipt before opening the exact current offer', async () => {
  const data = { kind: 'offer_requirements_changed', offer_id: 18 }, action = '/dashboard/offer-requirements/18';
  const h = gate({ last: response(901, action, data) }); await h.settle();
  assert.equal(h.state.requests.length, 1); assert.deepEqual(h.state.routes, []);
  h.state.requests[0].resolve(row(901, action, data)); await h.settle();
  assert.deepEqual(h.state.routes, ['/offer-requirements/18']); h.unmount();
});

test('offer requirement push denies revoked or wrong-family receipts and late account changes', async () => {
  const data = { kind: 'offer_requirements_changed', offer_id: 18 }, action = '/dashboard/offer-requirements/18';
  for (const control of ['revoked', 'wrong family', 'wrong id', 'logout', 'account', 'unmount']) {
    const h = gate(); await h.settle(); h.state.listeners[0](response(901, action, data));
    if (control === 'logout') h.state.session++;
    if (control === 'account') { h.state.user = { id: 8 }; await h.settle(); }
    if (control === 'unmount') h.unmount();
    if (control === 'revoked') h.state.requests[0].reject(Object.assign(new Error('Revoked'), { status: 404 }));
    else h.state.requests[0].resolve(control === 'wrong family' ? row() : row(control === 'wrong id' ? 902 : 901, action, data));
    await h.settle(); assert.deepEqual(h.state.routes, []); h.unmount();
  }
});

test('native inbox verifies the current offer requirements receipt before navigation', async () => {
  const data = { kind: 'offer_requirements_changed', offer_id: 18 }, action = '/dashboard/offer-requirements/18';
  const record = row(901, action, data), h = createInbox(), request = deferred();
  h.waitFor(1, { results: [record], next: null }); h.waitForAlert(901, request);
  await h.focus(); await h.press(901); assert.deepEqual(h.routes, []);
  request.resolve(record); await h.settle();
  assert.deepEqual(h.routes, ['/offer-requirements/18']); h.unmount();
});

for (const kind of ['shift_post_withdrawn', 'shift_post_reopened', 'shift_interest_withdrawn']) {
  test(`${kind} opens only the persisted authenticated inbox receipt`, async () => {
    const data = { kind, shift_id: 18 }, action = '/dashboard/alerts';
    assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: action, payload: data }), '/notifications');
    assert.equal(navigation.verifiedAccountNotificationFamily(data), kind);
    for (const bad of ['/dashboard/alerts?offer=18', '/dashboard/pharmacist/shifts/18', 'https://chemisttasker.com.au/dashboard/alerts']) {
      assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: bad, payload: data }), null);
    }
    assert.equal(navigation.resolveShiftNotificationRoute({ actionUrl: action, payload: data, userRole: 'PHARMACIST' }), null);
    const h = gate({ last: response(901, action, data) }); await h.settle();
    assert.equal(h.state.requests.length, 1); assert.deepEqual(h.state.routes, []);
    h.state.requests[0].resolve(row(901, action, data)); await h.settle();
    assert.deepEqual(h.state.routes, ['/notifications']); h.unmount();
  });
  test(`${kind} cannot navigate from a revoked, wrong-family or late session receipt`, async () => {
    const data = { kind }, action = '/dashboard/alerts';
    for (const transition of ['revoked', 'wrong family', 'logout', 'account']) {
      const h = gate(); await h.settle(); h.state.listeners[0](response(901, action, data));
      if (transition === 'logout') h.state.session++;
      if (transition === 'account') { h.state.user = { id: 55 }; await h.settle(); }
      if (transition === 'revoked') h.state.requests[0].reject(Object.assign(new Error('No longer current'), { status: 404 }));
      else h.state.requests[0].resolve(transition === 'wrong family' ? row() : row(901, action, data));
      await h.settle(); assert.deepEqual(h.state.routes, []); h.unmount();
    }
  });
}

test('unknown post lifecycle kinds cannot fall back to generic shift navigation', () => {
  const payload = { kind: 'shift_post_future', shift_id: 18 };
  assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: '/dashboard/alerts', payload }), null);
  assert.equal(navigation.resolveShiftNotificationRoute({ actionUrl: '/dashboard/alerts', payload, userRole: 'PHARMACIST' }), null);
});

test('booking-note push and native inbox wait for the persisted authorized receipt before opening own notifications', async () => {
  const data = { kind: 'booking_note_added', shift_id: 4 }, action = '/dashboard/alerts';
  const push = gate({ last: response(901, action, data) }); await push.settle();
  assert.equal(push.state.requests.length, 1); assert.deepEqual(push.state.routes, []);
  push.state.requests[0].resolve(row(901, action, data)); await push.settle();
  assert.deepEqual(push.state.routes, ['/notifications']); push.unmount();
  const record = row(901, action, data), inbox = createInbox(), request = deferred();
  inbox.waitFor(1, { results: [record], next: null }); inbox.waitForAlert(901, request);
  await inbox.focus(); await inbox.press(901); assert.deepEqual(inbox.routes, []);
  request.resolve(record); await inbox.settle();
  assert.deepEqual(inbox.routes, ['/notifications']); inbox.unmount();
});

test('booking-note push suppresses revoked, mismatched or late-account receipts', async () => {
  const data = { kind: 'booking_note_added', shift_id: 4 }, action = '/dashboard/alerts';
  for (const control of ['revoked', 'wrong family', 'wrong id', 'logout', 'account', 'unmount']) {
    const h = gate(); await h.settle(); h.state.listeners[0](response(901, action, data));
    if (control === 'logout') h.state.session++;
    if (control === 'account') { h.state.user = { id: 8 }; await h.settle(); }
    if (control === 'unmount') h.unmount();
    if (control === 'revoked') h.state.requests[0].reject(Object.assign(new Error('Revoked'), { status: 404 }));
    else h.state.requests[0].resolve(control === 'wrong family' ? row(901, action, { kind: 'platform_payment_recorded' })
      : row(control === 'wrong id' ? 902 : 901, action, data));
    await h.settle(); assert.deepEqual(h.state.routes, []); h.unmount();
  }
});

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

test('cancellation receipts use the existing private receipt lookup and reject arbitrary or unsupported routes', async () => {
  const id = '826ec7d7-c83f-4d48-a048-ac820087e226';
  const action = `/dashboard/booking-cancellations/${id}`, data = { kind: 'booking_cancellation_update' };
  assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: action, payload: data }), `/booking-cancellations/${id}`);
  assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: '/dashboard/booking-cancellations/', payload: { kind: 'booking_reliability_warning' } }), '/booking-cancellations');
  for (const actionUrl of [action + '?account=99', 'https://evil.test' + action, '/dashboard/booking-cancellations/not-a-uuid', '//evil.test']) {
    assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl, payload: data }), null);
  }
  assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: action, payload: { kind: 'booking_cancellation_support_due' } }), null);
  const h = gate({ last: response(901, action, data) }); await h.settle(); assert.equal(h.state.requests.length, 1);
  h.state.requests[0].resolve(row(901, action, data)); await h.settle();
  assert.deepEqual(h.state.routes, [`/booking-cancellations/${id}`]); h.unmount();
  const stale = gate({ last: response(902, action, data) }); await stale.settle(); stale.state.session++;
  stale.state.requests[0].resolve(row(902, action, data)); await stale.settle(); assert.deepEqual(stale.state.routes, []); stale.unmount();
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

// The same production gate now protects account-owned credential/Pills receipts.
test('credential and Pills routes are finite, keep the current role and reject unrelated destinations', () => {
  const account = navigation.resolveVerifiedAccountNotificationRoute;
  assert.equal(account({ actionUrl: '/dashboard/rewards/pills', payload: { kind: 'pill_balance_changed' } }), '/rewards/pills');
  assert.equal(account({ actionUrl: '/onboarding/pharmacist?step=basic', payload: { kind: 'credential_problem' }, userRole: 'PHARMACIST' }), '/pharmacist/profile-basic-info');
  assert.equal(account({ actionUrl: '/onboarding/pharmacist?step=basic', payload: { kind: 'credential_problem' }, userRole: 'OTHER_STAFF' }), null);
  assert.equal(account({ actionUrl: '/dashboard/alerts', payload: { kind: 'credential_problem' }, userRole: 'PHARMACIST' }), '/notifications');
  for (const actionUrl of ['/dashboard/rewards/pills?token=x', 'https://chemisttasker.com.au/dashboard/rewards/pills', '//evil.test/x', '/dashboard/calendar']) {
    assert.equal(account({ actionUrl, payload: { kind: 'pill_balance_changed' } }), null);
    assert.equal(account({ actionUrl, payload: { kind: 'credential_problem' } }), null);
  }
});

for (const [kind, path, route, role] of [
  ['pill_balance_changed', '/dashboard/rewards/pills', '/rewards/pills', 'OWNER'],
  ['credential_problem', '/onboarding/pharmacist?step=basic', '/pharmacist/profile-basic-info', 'PHARMACIST'],
  ['timesheet_correction_requested', '/dashboard/workforce/timesheets?timesheet=31', '/workforce-timesheets/31', 'OWNER'],
  ['timesheet_correction_responded', '/dashboard/my-hours?timesheet=31', '/my-hours/31', 'PHARMACIST'],
]) {
  test(`${kind} actual cold-start gate and inbox both verify the current receipt before navigation`, async () => {
    const data = { kind };
    const h = gate({ last: response(901, path, data) }); h.state.user = { id: 4, role }; await h.settle();
    assert.equal(h.state.requests.length, 1); assert.deepEqual(h.state.routes, []);
    h.state.requests[0].resolve(row(901, path, data)); await h.settle();
    assert.deepEqual(h.state.routes, [route]); h.unmount();
    const inbox = createInbox(); inbox.scope.user = { id: 4, role };
    inbox.waitFor(1, { results: [row(901, path, data)], next: null });
    const request = deferred(); inbox.waitForAlert(901, request);
    await inbox.focus(); await inbox.press(901);
    assert.deepEqual(inbox.routes, []); assert.equal(inbox.calls.filter(call => call[0] === 'POST').length, 0);
    request.resolve(row(901, path, data)); await inbox.settle();
    assert.deepEqual(inbox.routes, [route]); inbox.unmount();
  });

  test(`${kind} is denied after logout, server revocation, or a forged different-family receipt`, async () => {
    for (const outcome of ['logout', 'denied', 'family']) {
      const h = gate({ last: response(901, path, { kind }) }); h.state.user = { id: 4, role }; await h.settle();
      if (outcome === 'logout') h.state.session++;
      if (outcome === 'denied') h.state.requests[0].reject(Error('404 current scope lost'));
      else h.state.requests[0].resolve(outcome === 'family' ? row() : row(901, path, { kind }));
      await h.settle(); assert.deepEqual(h.state.routes, []); assert.equal(h.state.cleared, 0); h.unmount();
    }
  });
}

test('money receipts use only the authenticated own inbox and retain their verified event family', () => {
  for (const kind of ['platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'invoice_payment_recorded', 'invoice_payment_status_changed']) {
    assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: '/dashboard/alerts', payload: { kind } }), '/notifications');
    assert.equal(navigation.verifiedAccountNotificationFamily({ kind }), kind);
    for (const actionUrl of ['/dashboard/alerts?user_id=2', '/marketplace', '/invoices/99', '//evil.test']) {
      assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl, payload: { kind } }), null);
    }
  }
});

test('correction routes retain exact own or manager destination and reject malformed timesheet context', () => {
  for (const [kind, base] of [['timesheet_correction_requested', '/dashboard/workforce/timesheets'], ['timesheet_correction_responded', '/dashboard/my-hours']]) {
    assert.equal(navigation.verifiedAccountNotificationFamily({ kind }), kind);
    for (const actionUrl of [`${base}?timesheet=01`, `${base}?timesheet=0`, `${base}?timesheet=9007199254740992`, `${base}?timesheet=31\n`,
      `${base}?timesheet=31&timesheet=32`, `${base}?timesheet=31#hidden`, `https://chemisttasker.com.au${base}?timesheet=31`, '/dashboard/alerts']) {
      assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl, payload: { kind } }), null, actionUrl);
    }
  }
});

const workerInvoiceAction = '/dashboard/invoices';
const revisionKind = 'invoice_revision_requested';

test('worker invoice responses use only the current account receipt and role, not push invoice data', async () => {
  for (const [role, segment, kind] of [
    ['PHARMACIST', 'pharmacist', revisionKind],
    ['OTHER_STAFF', 'otherstaff', 'invoice_approved_for_payment'],
  ]) {
    const last = response(901, workerInvoiceAction, { kind, category: 'money' });
    const h = gate({ role, last }); await h.settle();
    assert.deepEqual(h.state.requests.map(r => r.id), [901]); assert.deepEqual(h.state.routes, []);
    h.state.listeners[0](response(901, workerInvoiceAction, { kind, category: 'money', invoice_id: 99 }));
    h.state.requests[0].resolve(row(901, workerInvoiceAction, { kind, finance_invoice_id: 27, invoice_id: 27 }));
    await h.settle();
    assert.deepEqual(h.state.routes, [`/${segment}/invoice?invoice=27`]);
    assert.equal(h.state.cleared, 1); assert.equal(h.state.requests.length, 1); h.unmount();
  }
});

test('worker invoice pushes reject foreign or stale receipts, mismatched references and unauthorized roles', async () => {
  for (const control of ['foreign', 'wrong kind', 'wrong id', 'conflict', 'missing', 'account', 'session']) {
    const h = gate({ role: 'PHARMACIST' }); await h.settle();
    h.state.listeners[0](response(901, workerInvoiceAction, { kind: revisionKind, category: 'money' }));
    assert.equal(h.state.requests.length, 1);
    if (control === 'account') { h.state.user = { id: 8, role: 'PHARMACIST' }; await h.settle(); }
    if (control === 'session') h.state.session++;
    if (control === 'foreign') h.state.requests[0].reject(Object.assign(new Error('Unavailable'), { status: 404 }));
    else h.state.requests[0].resolve(row(control === 'wrong id' ? 902 : 901, workerInvoiceAction,
      { kind: control === 'wrong kind' ? 'invoice_approved_for_payment' : revisionKind,
        ...(control === 'missing' ? {} : { finance_invoice_id: 27, invoice_id: control === 'conflict' ? 28 : 27 }) }));
    await h.settle(); assert.deepEqual(h.state.routes, [], control); h.unmount();
  }
  for (const [role, actionUrl] of [
    ['OWNER', workerInvoiceAction], ['PHARMACIST', '/dashboard/invoices?invoice=27'],
    ['PHARMACIST', 'https://chemisttasker.com.au/dashboard/invoices'],
  ]) {
    const h = gate({ role, last: response(901, actionUrl, { kind: revisionKind, category: 'money' }) });
    await h.settle();
    assert.deepEqual(h.state.requests, []); assert.deepEqual(h.state.routes, []); h.unmount();
  }
});

test('in-app invoice correction opens the existing issued workspace after authenticated verification', async () => {
  const record = row(901, workerInvoiceAction, { kind: revisionKind, finance_invoice_id: 27, invoice_id: '27' });
  const h = createInbox(), request = deferred();
  h.waitFor(1, { results: [record], next: null }); h.waitForAlert(901, request);
  await h.focus(); await h.press(901); assert.deepEqual(h.routes, []);
  assert.ok(h.calls.some(call => call[0] === 'GET_ALERT' && call[1] === 901));
  request.resolve(record); await h.settle();
  assert.deepEqual(h.routes, ['/pharmacist/invoice?invoice=27']); h.unmount();
});

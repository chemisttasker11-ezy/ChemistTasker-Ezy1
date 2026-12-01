const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, createInbox, deferred, load } = require('./m4-notification-harness.cjs');
const navigation = load('utils/notificationNavigation.ts', {
  '@/roles/shared/shifts/shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
  '@/features/explore/publicHubRoutes': load('features/explore/publicHubRoutes.ts', {}),
});
const invitation = '826ec7d7-c83f-4d48-a048-ac820087e226';
const destination = `/referee/questionnaire/${invitation}`;
const payload = { kind: 'referee_request', invitation_id: invitation };
const record = (changes = {}) => ({ id: 901, action_url: destination, payload, title: 'Reference request',
  body: 'Open your current request.', type: 'alert', read_at: null, created_at: '2026-11-30T00:00:00Z', ...changes });
const response = (data = {}) => ({ notification: { request: { content: { data: { ...payload, notification_id: 901, action_url: destination, ...data } } } } });

function gate(options = {}) {
  const engine = createHookScheduler();
  const state = { user: { id: 5, role: 'EXPLORER' }, session: 1, routes: [], requests: [], listeners: [],
    last: options.last || null, deferredNavigation: [], cleared: 0 };
  const router = { push: value => state.routes.push(value) };
  const registry = { requestNavigation: callback => {
    if (options.defer) { const pending = deferred(); state.deferredNavigation.push({ callback, ...pending }); return pending.promise; }
    callback(); return Promise.resolve(true);
  } };
  const Component = load('features/ratings/RatingNotificationGate.tsx', {
    react: engine.react,
    'expo-notifications': {
      addNotificationResponseReceivedListener: callback => { state.listeners.push(callback); return { remove() {} }; },
      getLastNotificationResponse: () => state.last, clearLastNotificationResponse: () => { state.cleared++; state.last = null; },
    },
    'expo-router': { useRouter: () => router },
    '@chemisttasker/shared-core': { getAlertById: id => { const request = deferred(); state.requests.push({ id, ...request }); return request.promise; } },
    '@/context/AuthContext': { useAuth: () => ({ user: state.user }) },
    '@/roles/shared/forms/UnsavedChangesRegistryProvider': { useUnsavedChangesRegistry: () => registry },
    '@/utils/authSession': { getSessionGeneration: () => state.session },
    '@/utils/notificationNavigation': navigation,
  }).default;
  return { state, settle: () => engine.settle(Component), unmount: engine.unmount };
}

test('referee notices accept only the current account UUID locator with its matching payload', () => {
  assert.equal(navigation.verifiedAccountNotificationFamily(payload), 'referee_request');
  assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: destination, payload }), destination);
  for (const actionUrl of [`${destination}?email=private`, `${destination}#fragment`, `${destination}/`, `https://chemisttasker.com.au${destination}`,
    '//evil.test/' + invitation, '/onboarding/referee-reject/' + invitation, '/referee/questionnaire/referee-v2:private:token',
    '/dashboard/calendar?date=2026-11-30', destination + '\n']) {
    assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl, payload }), null, actionUrl);
    assert.equal(navigation.resolveShiftNotificationRoute({ actionUrl, payload: { ...payload, shift_id: 8 }, userRole: 'PHARMACIST' }), null);
  }
  for (const invalid of [{ kind: 'referee_request' }, { ...payload, invitation_id: 'other' }, { ...payload, kind: 'referee_future' }]) {
    assert.equal(navigation.resolveVerifiedAccountNotificationRoute({ actionUrl: destination, payload: invalid }), null);
  }
});

test('cold-start referee push and in-app action reread the authenticated receipt before opening', async () => {
  const h = gate({ last: response() }); await h.settle();
  assert.equal(h.state.requests.length, 1); assert.deepEqual(h.state.routes, []);
  h.state.listeners[0](response()); assert.equal(h.state.requests.length, 1);
  h.state.requests[0].resolve(record()); await h.settle(); assert.deepEqual(h.state.routes, [destination]); assert.equal(h.state.cleared, 1);
  h.state.listeners[0](response()); await h.settle(); assert.equal(h.state.requests.length, 1); h.unmount();

  const inbox = createInbox(), pending = deferred();
  inbox.waitFor(1, { results: [record()], next: null }); inbox.waitForAlert(901, pending);
  await inbox.focus(); await inbox.press(901); assert.deepEqual(inbox.routes, []);
  pending.resolve(record()); await inbox.settle(); assert.deepEqual(inbox.routes, [destination]); inbox.unmount();
});

test('referee push cannot open revoked, foreign-family, mismatched or late-account receipts', async () => {
  for (const change of ['revoked', 'wrong id', 'wrong family', 'mismatched invitation', 'logout', 'account', 'unmount']) {
    const h = gate(); await h.settle(); h.state.listeners[0](response());
    if (change === 'logout') h.state.session++;
    if (change === 'account') { h.state.user = { id: 15, role: 'OWNER' }; await h.settle(); }
    if (change === 'unmount') h.unmount();
    if (change === 'revoked') h.state.requests[0].reject(Object.assign(new Error('No current access'), { status: 404 }));
    else h.state.requests[0].resolve(record(change === 'wrong id' ? { id: 902 } : change === 'wrong family' ? { payload: { kind: 'marketplace_update' }, action_url: '/marketplace' }
      : change === 'mismatched invitation' ? { payload: { ...payload, invitation_id: 'not-this-request' } } : {}));
    if (change !== 'unmount') await h.settle(); else await Promise.resolve();
    assert.deepEqual(h.state.routes, [], change); h.unmount();
  }
});

test('deferred navigation cannot carry a verified referee receipt into a new account', async () => {
  const h = gate({ defer: true }); await h.settle(); h.state.listeners[0](response()); h.state.requests[0].resolve(record()); await h.settle();
  assert.equal(h.state.deferredNavigation.length, 1); h.state.user = { id: 44, role: 'OWNER' }; await h.settle();
  h.state.deferredNavigation[0].callback(); h.state.deferredNavigation[0].resolve(true); await h.settle();
  assert.deepEqual(h.state.routes, []); h.unmount();
});

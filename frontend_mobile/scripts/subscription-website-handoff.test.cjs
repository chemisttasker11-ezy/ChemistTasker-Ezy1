const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHookScheduler, deferred, jsx, load } = require('./m4-notification-harness.cjs');

const active = { exists: true, active: true, status: 'active', staffCount: 8, extraSeatCount: 3, accountName: 'Synthetic billing' };
const inactive = { exists: false, active: false, status: 'inactive', staffCount: 5, extraSeatCount: 0 };
const text = value => typeof value === 'string' || typeof value === 'number' ? String(value)
  : Array.isArray(value) ? value.map(text).join('') : value && typeof value === 'object' ? text(value.props?.children) : '';
const rendered = rows => rows.filter(row => ['Text', 'HelperText'].includes(row.type)).map(text).join('\n');
const plain = value => JSON.parse(JSON.stringify(value));
const admin = { organization_id: 21, role: 'ORG_ADMIN' };
const origin = 'https://qa.chemisttasker.com.au';
const ownerTarget = origin + '/dashboard/owner/overview?view=billing';
const orgTarget = origin + '/dashboard/organization/overview?billing=1&pharmacy_id=42';
const paymentUrl = 'https://invoices.example.test/synthetic-renewal';

function fixture({ org = false, membership = admin, pharmacyId, checkout } = {}) {
  const hooks = createHookScheduler();
  const scope = {
    user: { id: 12, role: org ? 'ORGANIZATION' : 'OWNER' }, session: 1, ready: true,
    pharmacyId, params: { checkout, url: 'https://untrusted.example/?token=secret', pharmacy_id: org ? '42' : '99' }, membership,
  };
  const calls = { reads: [], opens: [], alerts: [], replace: [], nativePurchases: [], dashboard: [], previews: [], cancel: [] };
  const replies = { subscriptions: [], opens: [], dashboards: [] };
  const router = { replace: path => { calls.replace.push(path); delete scope.params.checkout; } };
  const auth = { useAuth: () => ({ user: scope.user, isLoading: !scope.ready }) };
  const paper = Object.fromEntries(['Button', 'TextInput', 'HelperText', 'Surface', 'Text'].map(name => [name, name]));
  paper.Card = Object.assign(props => jsx('Card', props), { Content: 'Card.Content' });
  paper.useTheme = () => ({ colors: {} });
  const rn = { View: 'View', ScrollView: 'ScrollView', StyleSheet: { create: value => value },
    Alert: { alert: (...args) => calls.alerts.push(args) },
    Linking: { openURL: async url => {
      calls.opens.push(url);
      const pending = replies.opens.shift();
      if (pending instanceof Error) throw pending;
      return pending;
    } },
  };
  const core = {
    LOCUM_SUBSCRIBER_BOOKING_FEE_TEXT: 'Simulated locum fee policy',
    LOCUM_BOOKING_HISTORY_TEXT: 'Simulated locum history policy',
    async getCurrentSubscription(id) {
      calls.reads.push({ pharmacyId: id ?? null, user: scope.user?.id });
      if (!replies.subscriptions.length) return active;
      const value = replies.subscriptions.shift();
      if (value instanceof Error) throw value;
      return value;
    },
    async createSubscriptionCheckout(...args) {
      calls.nativePurchases.push(['initial', ...args]); throw Error('Native initial purchase must not be used.');
    },
    async updateSubscriptionSeats(...args) {
      calls.nativePurchases.push(['seats', ...args]); throw Error('Native seat changes must not be used.');
    },
    getOrganizationMembership: user => user ? scope.membership : null,
    async getOrganizationDashboard(id, options) {
      calls.dashboard.push([id, plain(options)]);
      return replies.dashboards.length ? replies.dashboards.shift() : { selected_pharmacy: { id: 42 } };
    },
    async previewSubscriptionCancellation(id) {
      calls.previews.push(id ?? null);
      return { token: 'synthetic-preview', components: [{ component: 'base', endsAt: '2026-12-20T00:00:00Z', scheduled: false, ended: false }] };
    },
    async cancelSubscriptionRenewal(payload) {
      calls.cancel.push(plain(payload));
      return { status: 'confirmed', message: 'Renewal cancellation confirmed' };
    },
  };
  const common = { react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': rn, 'react-native-paper': paper, 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@chemisttasker/shared-core': core, '@/context/AuthContext': auth, '@/utils/authSession': { getSessionGeneration: () => scope.session },
    'expo-router': { useLocalSearchParams: () => scope.params, useRouter: () => router },
    '@/constants/tokens': { colors: {}, radius: {}, space: {}, touch: { min: 44 } },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
  };
  const web = load('features/explore/webLinks.ts', {
    'react-native': rn,
    'expo-web-browser': { openBrowserAsync() { throw Error('Purchase handoff uses the ordinary system browser'); } },
    './publicHubRoutes': load('features/explore/publicHubRoutes.ts', {}),
  }, { process: { env: { EXPO_PUBLIC_WEB_URL: origin + '/unused?private_init=not-a-handoff' } } });
  const cancellation = load('roles/owner/SubscriptionCancellationDialog.tsx', {
    ...common, '@/components/security/GuardedModal': { GuardedModal: 'GuardedModal' },
  });
  const owner = load('roles/owner/subscription-seats.tsx', {
    ...common, '@/features/explore/webLinks': web, './SubscriptionCancellationDialog': cancellation,
  });
  const Screen = org ? load('roles/organization/billing.tsx', { ...common, '../owner/subscription-seats': owner }).default
    : owner.default;
  const render = () => jsx(Screen, org ? {} : { pharmacyId: scope.pharmacyId });
  return { scope, calls, replies, renderNow: () => hooks.render(render), flush: hooks.flush, settle: () => hooks.settle(render), unmount: hooks.unmount };
}

const handoff = 'Open subscription on the website';
function action(rows, label) {
  const control = rows.find(row => row.type === 'Button' && text(row) === label);
  assert.ok(control, 'visible button: ' + label);
  return control.props;
}

test('inactive Owner can start only on the normal ChemistTasker website and cannot submit a native purchase', async () => {
  const h = fixture();
  const slow = deferred();
  h.replies.subscriptions.push(slow.promise);
  const loading = await h.settle();
  assert.ok(loading.some(row => row.type === 'Spinner'));
  assert.doesNotMatch(rendered(loading), /No active subscription/);
  slow.resolve(inactive);
  const rows = await h.settle();
  const press = action(rows, handoff).onPress;
  assert.match(rendered(rows), /No active subscription/);
  assert.match(rendered(rows), /5 seats for AUD \$30 a month/);
  assert.match(rendered(rows), /return here and refresh your status/);
  assert.ok(!rows.some(row => row.type === 'TextInput'));
  assert.ok(!rows.some(row => /^(Buy extra seats|Subscribe with card)$/.test(text(row))));
  const pendingBrowser = deferred();
  h.replies.opens.push(pendingBrowser.promise);
  press(); press();
  assert.deepEqual(h.calls.opens, [ownerTarget], 'same-render presses open only the canonical website');
  assert.deepEqual(h.calls.nativePurchases, []);
  pendingBrowser.resolve();
  await h.settle();
  h.unmount();
});

test('active owner sees read-only server seat counts and explicitly refreshes after a web change', async () => {
  const h = fixture();
  const initial = await h.settle();
  assert.match(rendered(initial), /Current seats: 8[\s\S]*Extra seats: 3/);
  assert.match(rendered(initial), /Synthetic billing/);
  assert.ok(!initial.some(row => row.type === 'TextInput'));
  h.replies.opens.push(new Error('PRIVATE BROWSER DETAIL'));
  action(initial, handoff).onPress();
  const failed = await h.settle();
  assert.match(rendered(failed), /Could not open the website/);
  assert.doesNotMatch(rendered(failed), /PRIVATE BROWSER DETAIL/);
  h.replies.subscriptions.push({ ...active, staffCount: 9, extraSeatCount: 4 });
  action(failed, 'Refresh status').onPress();
  assert.match(rendered(await h.settle()), /Current seats: 9[\s\S]*Extra seats: 4/);
  assert.deepEqual(h.calls.nativePurchases, []);
  h.unmount();
});

test('existing Organization Admin pathway sends only the approved site and unprivileged members cannot hand off', async () => {
  const authorized = fixture({ org: true });
  const rows = await authorized.settle();
  assert.deepEqual(authorized.calls.dashboard, [[21, { workspace: 'internal', pharmacy_id: 42 }]]);
  assert.deepEqual(authorized.calls.reads, [{ pharmacyId: 42, user: 12 }]);
  action(rows, handoff).onPress();
  assert.deepEqual(authorized.calls.opens, [orgTarget]);
  assert.deepEqual(authorized.calls.nativePurchases, []);
  authorized.unmount();

  const unprivileged = fixture({ org: true, membership: { organization_id: 21, role: 'REGION_ADMIN' } });
  const denied = await unprivileged.settle();
  assert.match(rendered(denied), /Only an Organization Admin/);
  assert.ok(!denied.some(row => row.type === 'Button' && text(row) === handoff));
  assert.deepEqual(unprivileged.calls.reads, []);
  assert.deepEqual(unprivileged.calls.opens, []);
  unprivileged.unmount();
});

test('native cancellation preview/confirmation and outstanding renewal invoice recovery remain separate authorized actions', async () => {
  const h = fixture();
  h.replies.subscriptions.push({ ...active,
    cancellation: { base: { subscriptionId: 'synthetic-subscription', scheduled: false, endsAt: null, pendingRequestKey: 'pending' } },
    renewalPayments: [{ component: 'base', graceUntil: '2026-12-20T00:00:00Z', paymentUrl }],
  });
  const rows = await h.settle();
  assert.match(rendered(rows), /Seat changes are paused.*awaiting confirmation/);
  assert.match(rendered(rows), /renewal payment is overdue/);
  action(rows, 'Pay renewal on the website').onPress();
  assert.deepEqual(h.calls.opens, [paymentUrl]);
  action(rows, 'Cancel subscription at renewal').onPress();
  const dialog = await h.settle();
  assert.deepEqual(h.calls.previews, [null]);
  assert.match(rendered(dialog), /Review cancellation at renewal/);
  action(dialog, 'Confirm cancellation at renewal').onPress();
  await h.settle();
  assert.equal(h.calls.cancel.length, 1);
  assert.equal(h.calls.cancel[0].scope, 'subscription');
  assert.equal(h.calls.cancel[0].previewToken, 'synthetic-preview');
  assert.deepEqual(h.calls.alerts, [['Subscription', 'Renewal cancellation confirmed']]);
  assert.deepEqual(h.calls.nativePurchases, []);
  h.unmount();
});

for (const [checkout, title, message] of [
  ['success', 'Subscription', 'Checking your current subscription status.'],
  ['seat_success', 'Extra seats', 'Checking your current subscription status.'],
  ['cancel', 'Subscription', 'Checkout was cancelled.'],
  ['seat_cancel', 'Extra seats', 'Checkout was cancelled.'],
]) {
  test('legacy owner browser return is safely mapped and consumed: ' + checkout, async () => {
    const h = fixture({ checkout });
    await h.settle();
    assert.deepEqual(h.calls.alerts, [[title, message]]);
    assert.deepEqual(h.calls.replace, ['/owner/subscription-seats']);
    assert.deepEqual(h.calls.opens, []);
    assert.deepEqual(h.calls.nativePurchases, []);
    h.unmount();
  });
}

test('held actions and old status cannot cross renewed session or invalid organization site', async () => {
  const h = fixture({ pharmacyId: 42 });
  const rows = await h.settle();
  const press = action(rows, handoff).onPress;
  const late = deferred();
  h.replies.subscriptions.push(late.promise);
  action(rows, 'Refresh status').onPress();
  h.scope.session++;
  h.scope.pharmacyId = Number.NaN;
  press();
  late.resolve({ ...active, accountName: 'PREVIOUS PRIVATE BILLING' });
  const after = await h.settle();
  assert.doesNotMatch(rendered(after), /PREVIOUS PRIVATE BILLING|Current seats/);
  assert.deepEqual(h.calls.opens, []);
  assert.deepEqual(h.calls.reads, [{ pharmacyId: 42, user: 12 }, { pharmacyId: 42, user: 12 }]);
  assert.ok(!after.some(row => row.type === 'Button' && text(row) === handoff));
  h.unmount();
});

test('malformed or unavailable status never shows fabricated inactive counts or an unscoped purchase handoff', async () => {
  const h = fixture();
  h.replies.subscriptions.push({ detail: 'PRIVATE RAW DETAIL' });
  const failed = await h.settle();
  assert.match(rendered(failed), /Could not load your subscription/);
  assert.doesNotMatch(rendered(failed), /PRIVATE RAW DETAIL|No active subscription|Current seats/);
  assert.ok(!failed.some(row => row.type === 'Button' && text(row) === handoff));
  action(failed, 'Refresh status').onPress();
  assert.match(rendered(await h.settle()), /Current seats: 8/);
  h.unmount();
});

test('retained owner identity waits for auth hydration then performs one scoped read', async () => {
  const h = fixture();
  h.scope.ready = false;
  assert.ok((await h.settle()).some(row => row.type === 'Spinner'));
  assert.deepEqual(h.calls.reads, []);
  h.scope.ready = true;
  const rows = await h.settle();
  assert.match(rendered(rows), /Current seats: 8/);
  assert.deepEqual(h.calls.reads, [{ pharmacyId: null, user: 12 }]);
  h.unmount();
});

test('organization route cannot keep the previous site available while a different site is checked', async () => {
  const h = fixture({ org: true });
  const first = await h.settle();
  const oldPress = action(first, handoff).onPress;
  const nextSite = deferred();
  h.replies.dashboards.push(nextSite.promise);
  h.scope.params.pharmacy_id = '43';
  assert.doesNotMatch(rendered(h.renderNow()), /Current seats|Synthetic billing/, 'old site is hidden before passive effects');
  oldPress();
  assert.deepEqual(h.calls.opens, []);
  await h.flush();
  assert.match(rendered(await h.settle()), /Loading billing account/);
  assert.deepEqual(h.calls.reads, [{ pharmacyId: 42, user: 12 }]);
  nextSite.resolve({ selected_pharmacy: { id: 43 } });
  const second = await h.settle();
  action(second, handoff).onPress();
  assert.deepEqual(h.calls.reads, [{ pharmacyId: 42, user: 12 }, { pharmacyId: 43, user: 12 }]);
  assert.deepEqual(h.calls.opens, [origin + '/dashboard/organization/overview?billing=1&pharmacy_id=43']);
  h.unmount();
});

test('a different account in the same organization must resolve the site again before any billing handoff', async () => {
  const h = fixture({ org: true });
  const first = await h.settle();
  const oldPress = action(first, handoff).onPress;
  const nextAccount = deferred();
  h.replies.dashboards.push(nextAccount.promise);
  h.scope.user = { ...h.scope.user, id: 13 };
  assert.doesNotMatch(rendered(h.renderNow()), /Current seats|Synthetic billing/);
  oldPress();
  assert.deepEqual(h.calls.opens, []);
  await h.flush();
  assert.match(rendered(await h.settle()), /Loading billing account/);
  assert.deepEqual(h.calls.reads, [{ pharmacyId: 42, user: 12 }]);
  assert.deepEqual(h.calls.dashboard, [
    [21, { workspace: 'internal', pharmacy_id: 42 }], [21, { workspace: 'internal', pharmacy_id: 42 }],
  ]);
  nextAccount.resolve({ selected_pharmacy: { id: 42 } });
  const second = await h.settle();
  oldPress();
  assert.deepEqual(h.calls.opens, []);
  action(second, handoff).onPress();
  assert.deepEqual(h.calls.opens, [orgTarget]);
  assert.deepEqual(h.calls.reads, [{ pharmacyId: 42, user: 12 }, { pharmacyId: 42, user: 13 }]);
  h.unmount();
});

test('a mismatched site payload cannot substitute any other organization billing account', async () => {
  const h = fixture({ org: true });
  h.scope.params.pharmacy_id = '43';
  h.replies.dashboards.push({ selected_pharmacy: { id: 42 }, claimed_pharmacies: [{ pharmacy_id: 43 }] });
  const rows = await h.settle();
  assert.match(rendered(rows), /This pharmacy is not available for your organization billing account/);
  assert.ok(!rows.some(row => row.type === 'Button' && text(row) === handoff));
  assert.deepEqual(h.calls.reads, []);
  assert.deepEqual(h.calls.opens, []);
  h.unmount();
});

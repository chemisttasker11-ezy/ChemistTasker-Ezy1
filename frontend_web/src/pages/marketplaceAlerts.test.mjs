import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const { createHookScheduler, deferred, jsx } = require('../../../frontend_mobile/scripts/m4-notification-harness.cjs');

function compile(filename, modules = {}, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(filename, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, { exports, module: { exports }, URL, URLSearchParams, Date, ...globals,
    require(name) { assert.ok(name in modules, name); return modules[name]; },
  });
  return exports;
}
const marketplace = compile('../features/notifications/marketplaceNotification.ts');
const invoiceDestination = compile('../features/notifications/invoiceAlertDestination.ts');
const payload = { kind: 'marketplace_update', category: 'marketplace' };
const row = (action_url = '/marketplace/mine', extra = {}) => ({ id: 901, action_url, payload,
  title: 'Marketplace account update', body: 'Review your marketplace account.', read_at: null, created_at: '2026-11-30T00:00:00Z', ...extra });

test('web offer requirements have one finite exact route and a distinct receipt family', () => {
  const payload = { kind: 'offer_requirements_changed', offer_id: 18 };
  assert.equal(marketplace.verifiedAccountAlertPath('/dashboard/offer-requirements/18', payload), '/dashboard/offer-requirements/18');
  assert.equal(marketplace.verifiedAccountAlertFamily(payload), 'offer_requirements_changed');
  for (const path of ['/dashboard/offer-requirements/018', '/dashboard/offer-requirements/19', '/dashboard/offer-requirements/18/',
    '/dashboard/offer-requirements/18?version=3', '/dashboard/offer-requirements/18#confirm', '/dashboard/offer-requirements/9007199254740992',
    'https://chemisttasker.com.au/dashboard/offer-requirements/18', '//evil.test/dashboard/offer-requirements/18', '/dashboard/offer-requirements/18\n']) {
    assert.equal(marketplace.verifiedAccountAlertPath(path, payload), null, path);
  }
  assert.equal(marketplace.verifiedAccountAlertPath('/dashboard/offer-requirements/18', { kind: 'offer_requirements_future' }), null);
});

test('web marketplace alerts allow only exact finite destinations and quarantine unsupported kinds', () => {
  for (const kind of ['marketplace_update', 'marketplace_terms_changed', 'marketplace_moderation']) {
    for (const path of ['/marketplace', '/marketplace/mine', '/marketplace/exchanges', '/marketplace/transfers', '/marketplace/catalogue', '/terms-of-service']) {
      assert.equal(marketplace.marketplaceAlertPath(path, { kind }), path);
    }
  }
  for (const path of [null, [], {}, '//evil.test/marketplace', 'https://chemisttasker.com.au/marketplace', '/marketplace/', '/marketplace?listing=13',
    '/marketplace#secret', '/marketplace/catalogue?access_token=secret', '/marketplace/../dashboard/ratings', '/marketplace\\mine', '/marketplace%2fmine',
    '/marketplace\n', ' /marketplace', '/dashboard/ratings']) assert.equal(marketplace.marketplaceAlertPath(path, payload), null, String(path));
  assert.equal(marketplace.marketplaceAlertPath('/dashboard/ratings', { kind: 'marketplace_unknown' }), null);
  assert.equal(marketplace.marketplaceAlertPath('/dashboard/ratings', { category: 'marketplace' }), null);
  assert.equal(marketplace.marketplaceAlertPath('/dashboard/ratings', { kind: 'rating_received' }), undefined);
});

function mount(record = row(), options = {}) {
  const engine = createHookScheduler();
  const scope = { user: { id: 4, role: 'OWNER' }, session: 0, pathname: options.pathname ?? '/dashboard/alerts', rows: [record] };
  const documents = [], routes = [], requests = [], reads = [];
  let refresh = () => {};
  const window = { location: { origin: 'https://chemisttasker.test', assign: path => documents.push(path) },
    addEventListener() {}, removeEventListener() {}, setInterval: callback => { refresh = callback; return 1; },
    clearInterval() {}, dispatchEvent() {},
  };
  const document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  const modules = {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': {
      ...Object.fromEntries(['Box', 'Button', 'Checkbox', 'Chip', 'FormControl', 'FormControlLabel', 'InputLabel', 'NativeSelect', 'List', 'ListItem', 'ListItemText', 'Stack', 'Typography'].map(name => [name, name])),
      Alert: ({ children, action, ...props }) => jsx('Alert', { ...props, children: [children, action] }),
    },
    'lucide-react': { Bell: 'Bell', ChevronRight: 'ChevronRight', Settings2: 'Settings2', SlidersHorizontal: 'SlidersHorizontal' },
    '../components/ui/PageHeader': { default: ({ title, subtitle, actions }) => jsx('PageHeader', { children: [title, subtitle, actions] }) },
    '../components/ui/SectionCard': { default: ({ title, subtitle, action, children }) => jsx('SectionCard', { children: [title, subtitle, action, children] }) },
    '../components/ui/Pill': { Pill: 'Pill' },
    'react-router-dom': { useLocation: () => ({ pathname: scope.pathname }), useNavigate: () => path => routes.push(path) },
    '../contexts/AuthContext': { useAuth: () => ({ user: scope.user }) },
    '../../landing_next/shared/browser-session': { getSessionGeneration: () => scope.session },
    '../features/notifications/marketplaceNotification': marketplace,
    '../features/notifications/invoiceAlertDestination': invoiceDestination,
    '@chemisttasker/shared-core': {
      getAlerts: options.getAlerts ?? (async () => ({ results: scope.rows, next: null })),
      getAlertById: id => { const request = deferred(); requests.push({ id, ...request }); return request.promise; },
      markAlertsRead: async ids => { reads.push(ids); return { marked: 1 }; },
      getAlertPreferences: options.getPreferences ?? (async () => ({ categories: {} })),
      updateAlertPreferences: options.updatePreferences ?? (async () => ({ categories: {} })),
      updateAlertEventPreference: options.updateEventPreference ?? (async () => ({ categories: {} })),
    },
  };
  const component = compile('./AlertsPage.tsx', modules, { window, document, Event: class {} }).default;
  const render = () => engine.settle(component);
  const open = nodes => nodes.find(node => node.type === 'Button' && node.props.children === 'Open')?.props.onClick;
  return { scope, requests, reads, documents, routes, render, open, engine, refreshInbox: () => refresh(), unmount: engine.unmount };
}

const settingsPath = '/dashboard/alerts/settings';
const alertPrefs = email_enabled => ({ categories: { hub_tags: { app_enabled: true, email_enabled } } });
const retrySettings = nodes => nodes.find(node => node.type === 'Button' && node.props.children === 'Retry');
const emailSetting = nodes => nodes.find(node => node.type === 'FormControlLabel' && node.props.label === 'Email')?.props.control;

test('Vite Alert settings retain their retry after a successful background inbox refresh', async () => {
  const gets = [], writes = [];
  const h = mount(row(), { pathname: settingsPath,
    getPreferences() { const get = deferred(); gets.push(get); return get.promise; },
    updatePreferences(...args) { writes.push(args); },
  });
  await h.render(); assert.equal(gets.length, 1);
  gets[0].reject(new Error('Synthetic network failure')); await h.engine.flush();
  assert.ok(retrySettings(await h.render()));
  h.refreshInbox(); await h.engine.flush();
  const retry = retrySettings(await h.render()); assert.ok(retry);
  retry.props.onClick(); retry.props.onClick(); await h.engine.flush();
  assert.equal(gets.length, 2); assert.deepEqual(writes, []);
  gets[1].resolve(alertPrefs(true)); await h.engine.flush();
  const recovered = await h.render();
  assert.equal(retrySettings(recovered), undefined);
  assert.equal(emailSetting(recovered).props.checked, true);
  h.unmount();
});

test('Vite Alert settings reconcile an unconfirmed save by reloading, not sending it again', async () => {
  const writes = []; let reads = 0;
  const save = deferred();
  const h = mount(row(), { pathname: settingsPath,
    async getPreferences() { return alertPrefs(++reads > 1); },
    updatePreferences(category, fields) { writes.push([category, { ...fields }]); return save.promise; },
    async getAlerts() { throw Error('Inbox unavailable'); },
  });
  const initial = await h.render();
  assert.equal(retrySettings(initial), undefined);
  const checkbox = emailSetting(initial); assert.equal(checkbox.props.checked, false);
  checkbox.props.onChange({ target: { checked: true } });
  checkbox.props.onChange({ target: { checked: true } });
  assert.deepEqual(writes, [['hub_tags', { email_enabled: true }]]);
  save.reject(new Error('Uncertain network result')); await h.engine.flush();
  const failed = await h.render();
  assert.equal(emailSetting(failed).props.checked, false);
  assert.equal(emailSetting(failed).props.disabled, true);
  assert.ok(failed.some(node => node.type === 'Alert' && JSON.stringify(node.props.children).includes('confirm your change')));
  checkbox.props.onChange({ target: { checked: true } });
  retrySettings(failed).props.onClick(); await h.engine.flush();
  assert.equal(writes.length, 1); assert.equal(reads, 2);
  const recovered = await h.render();
  assert.equal(emailSetting(recovered).props.checked, true);
  assert.equal(emailSetting(recovered).props.disabled, false);
  assert.equal(retrySettings(recovered), undefined);
  h.unmount();
});

test('Vite Alert settings do not use a held retry or show a late preference from an old account or screen', async () => {
  const gets = [];
  const h = mount(row(), { pathname: settingsPath,
    getPreferences() { const get = deferred(); gets.push(get); return get.promise; },
  });
  await h.render();
  gets[0].reject(new Error('Synthetic offline')); await h.engine.flush();
  const held = retrySettings(await h.render()).props.onClick;
  held(); await h.engine.flush(); assert.equal(gets.length, 2);
  h.scope.pathname = '/dashboard/alerts'; await h.render();
  held(); await h.engine.flush(); assert.equal(gets.length, 2);
  h.scope.user = { id: 6, role: 'PHARMACIST' }; h.scope.session++;
  h.scope.pathname = settingsPath; await h.render();
  assert.equal(gets.length, 3);
  gets[2].resolve(alertPrefs(false)); gets[1].resolve(alertPrefs(true)); await h.engine.flush();
  assert.equal(emailSetting(await h.render()).props.checked, false);
  held(); await h.engine.flush(); assert.equal(gets.length, 3);
  h.unmount();
});

test('Vite individual alert selections use current server values, inheritance and the same mutation fence', async () => {
  const preferences = email_enabled => ({
    categories: { offers: { app_enabled: true, email_enabled: false } },
    events: {
      public_shift_availability_match: { category: 'offers', label: 'Matching shift', channels: { email_enabled } },
      offer_declined: { category: 'offers', label: 'Offer declined', channels: { app_enabled: null, email_enabled: null } },
    },
  });
  const writes = [], responses = [deferred(), deferred()];
  const h = mount(row(), { pathname: settingsPath, getPreferences: async () => preferences(null),
    updateEventPreference(kind, channels) { writes.push([kind, { ...channels }]); return responses[writes.length - 1].promise; },
  });
  const select = (nodes, id) => nodes.find(node => node.type === 'NativeSelect' && node.props.inputProps.id === id);
  let nodes = await h.render();
  select(nodes, 'alert-type').props.onChange({ target: { value: 'public_shift_availability_match' } });
  nodes = await h.render();
  assert.equal(select(nodes, 'alert-email_enabled').props.value, 'default');
  assert.equal(select(nodes, 'alert-app_enabled'), undefined);
  const change = select(nodes, 'alert-email_enabled').props.onChange;
  change({ target: { value: 'true' } });
  change({ target: { value: 'false' } });
  nodes = await h.render();
  assert.equal(select(nodes, 'alert-email_enabled').props.disabled, true);
  assert.equal(select(nodes, 'alert-email_enabled').props.value, 'default');
  responses[0].resolve(preferences(true)); await h.engine.flush();
  nodes = await h.render();
  assert.equal(select(nodes, 'alert-email_enabled').props.value, 'true');
  assert.equal(emailSetting(nodes).props.checked, false);

  const reset = select(nodes, 'alert-email_enabled').props.onChange;
  reset({ target: { value: 'default' } });
  responses[1].resolve(preferences(null)); await h.engine.flush();
  nodes = await h.render();
  assert.equal(select(nodes, 'alert-email_enabled').props.value, 'default');
  assert.deepEqual(writes, [
    ['public_shift_availability_match', { email_enabled: true }],
    ['public_shift_availability_match', { email_enabled: null }],
  ]);
  h.scope.session++;
  reset({ target: { value: 'false' } });
  assert.equal(writes.length, 2);
  assert.equal(select(await h.render(), 'alert-email_enabled'), undefined);
  h.unmount();
});

test('Vite offer requirements navigation waits for the persisted current-account receipt', async () => {
  const record = row('/dashboard/offer-requirements/18', { payload: { kind: 'offer_requirements_changed', offer_id: 18 } });
  const h = mount(record); h.open(await h.render())();
  assert.equal(h.requests.length, 1); assert.deepEqual(h.routes, []);
  h.requests[0].resolve(record); await h.engine.flush();
  assert.deepEqual(h.routes, ['/dashboard/offer-requirements/18']); assert.deepEqual(h.documents, []); assert.equal(h.reads.length, 1); h.unmount();
});

test('booking-note receipts allow only the exact private inbox destination and retain their event family', () => {
  const data = { kind: 'booking_note_added', shift_id: 4 };
  assert.equal(marketplace.verifiedAccountAlertPath('/dashboard/alerts', data), '/dashboard/alerts');
  assert.equal(marketplace.verifiedAccountAlertFamily(data), 'booking_note_added');
  for (const action of ['/dashboard/alerts?shift_id=4', '/dashboard/alerts/', '/dashboard/alerts#note',
    '/dashboard/shifts/4', 'https://chemisttasker.com.au/dashboard/alerts', '//evil.test', '/dashboard/alerts\n']) {
    assert.equal(marketplace.verifiedAccountAlertPath(action, data), null, action);
  }
  assert.equal(marketplace.verifiedAccountAlertPath('/dashboard/alerts', { kind: 'booking_note_future' }), null);
});

test('Vite booking notes open only after the exact current-account persisted receipt is read', async () => {
  const record = row('/dashboard/alerts', { payload: { kind: 'booking_note_added', shift_id: 4 } });
  const h = mount(record); h.open(await h.render())();
  assert.equal(h.requests.length, 1); assert.deepEqual(h.routes, []);
  h.requests[0].resolve(record); await h.engine.flush();
  assert.deepEqual(h.routes, ['/dashboard/alerts']); assert.deepEqual(h.documents, []); assert.equal(h.reads.length, 1); h.unmount();
});

test('Vite booking-note navigation rejects revoked scope, foreign receipt, changed kind and late account/session replacement', async () => {
  const record = row('/dashboard/alerts', { payload: { kind: 'booking_note_added', shift_id: 4 } });
  for (const control of ['revoked', 'wrong family', 'wrong id', 'logout', 'account']) {
    const h = mount(record); h.open(await h.render())();
    if (control === 'logout') h.scope.session++;
    if (control === 'account') { h.scope.user = { id: 55, role: 'PHARMACIST' }; await h.render(); }
    if (control === 'revoked') h.requests[0].reject(Object.assign(new Error('Revoked'), { status: 404 }));
    else h.requests[0].resolve(control === 'wrong family' ? row('/dashboard/alerts', { payload: { kind: 'platform_payment_recorded' } })
      : control === 'wrong id' ? { ...record, id: 902 } : record);
    await h.engine.flush(); assert.deepEqual(h.routes, []); assert.deepEqual(h.documents, []); assert.equal(h.reads.length, 0); h.unmount();
  }
});

test('Vite offer requirements ignore revoked receipts, wrong families and a late session change', async () => {
  const record = row('/dashboard/offer-requirements/18', { payload: { kind: 'offer_requirements_changed', offer_id: 18 } });
  for (const control of ['revoked', 'wrong family', 'logout', 'account']) {
    const h = mount(record); h.open(await h.render())();
    if (control === 'logout') h.scope.session++;
    if (control === 'account') { h.scope.user = { id: 55, role: 'PHARMACIST' }; await h.render(); }
    if (control === 'revoked') h.requests[0].reject(Object.assign(new Error('Revoked'), { status: 404 }));
    else h.requests[0].resolve(control === 'wrong family' ? row() : record);
    await h.engine.flush(); assert.deepEqual(h.routes, []); assert.deepEqual(h.documents, []); assert.equal(h.reads.length, 0); h.unmount();
  }
});

for (const kind of ['shift_post_withdrawn', 'shift_post_reopened', 'shift_interest_withdrawn']) {
  test(`Vite ${kind} requires the current persisted private inbox receipt`, async () => {
    const payload = { kind }, record = row('/dashboard/alerts', { payload });
    assert.equal(marketplace.verifiedAccountAlertFamily(payload), kind);
    for (const bad of ['/dashboard/alerts?offer=18', '/dashboard/pharmacist/shifts/18', 'https://chemisttasker.com.au/dashboard/alerts']) {
      assert.equal(marketplace.verifiedAccountAlertPath(bad, payload), null);
    }
    const h = mount(record); h.open(await h.render())();
    assert.equal(h.requests.length, 1); assert.deepEqual(h.routes, []);
    h.requests[0].resolve(record); await h.engine.flush();
    assert.deepEqual(h.routes, ['/dashboard/alerts']); assert.deepEqual(h.documents, []); h.unmount();
  });
  test(`Vite ${kind} rejects revoked or late account receipt results`, async () => {
    const record = row('/dashboard/alerts', { payload: { kind } });
    for (const transition of ['revoked', 'wrong family', 'logout', 'account']) {
      const h = mount(record); h.open(await h.render())();
      if (transition === 'logout') h.scope.session++;
      if (transition === 'account') { h.scope.user = { id: 55, role: 'PHARMACIST' }; await h.render(); }
      if (transition === 'revoked') h.requests[0].reject(Object.assign(new Error('No longer current'), { status: 404 }));
      else h.requests[0].resolve(transition === 'wrong family' ? row() : record);
      await h.engine.flush(); assert.deepEqual(h.routes, []); assert.equal(h.reads.length, 0); h.unmount();
    }
  });
}

test('unknown Vite post lifecycle kinds remain quarantined from legacy alert paths', () => {
  assert.equal(marketplace.verifiedAccountAlertPath('/dashboard/alerts', { kind: 'shift_post_future' }), null);
});

test('actual Vite Alerts page verifies the persisted record before opening its authoritative Next destination', async () => {
  const h = mount(); const click = h.open(await h.render()); assert.ok(click); click(); click();
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].id, 901);
  assert.deepEqual(h.documents, []); assert.deepEqual(h.routes, []); assert.equal(h.reads.length, 0);
  h.requests[0].resolve(row('/marketplace/transfers')); await h.engine.flush();
  assert.deepEqual(h.documents, ['/marketplace/transfers']); assert.deepEqual(h.routes, []); assert.equal(h.reads.length, 1); h.unmount();
});

test('web terms-change alerts open the existing terms page after current-account verification', async () => {
  const h = mount(row('/terms-of-service', { payload: { ...payload, kind: 'marketplace_terms_changed' } }));
  h.open(await h.render())(); h.requests[0].resolve(row('/terms-of-service', { payload: { ...payload, kind: 'marketplace_terms_changed' } }));
  await h.engine.flush(); assert.deepEqual(h.documents, ['/terms-of-service']); h.unmount();
});

for (const transition of ['logout', 'account', 'access-scope', 'screen', 'unmount']) {
  test(`Vite marketplace alert lookup cannot navigate or mark read after ${transition}`, async () => {
    const h = mount(); h.open(await h.render())();
    if (transition === 'logout') h.scope.session++;
    if (transition === 'account') { h.scope.rows = []; h.scope.user = { id: 9, role: 'OWNER' }; await h.render(); }
    if (transition === 'access-scope') { h.scope.user = { id: 4, role: 'OWNER', memberships: [] }; await h.render(); }
    if (transition === 'screen') { h.scope.pathname = '/dashboard/alerts/settings'; await h.render(); }
    if (transition === 'unmount') h.unmount();
    h.requests[0].resolve(row()); await h.engine.flush();
    assert.deepEqual(h.documents, []); assert.deepEqual(h.routes, []); assert.equal(h.reads.length, 0); h.unmount();
  });
}

test('captured Vite alert handler refuses a new private read after logout invalidates its session', async () => {
  const h = mount(); const click = h.open(await h.render()); h.scope.session++;
  click(); await h.engine.flush(); assert.equal(h.requests.length, 0); assert.equal(h.reads.length, 0); h.unmount();
});

test('denied, mismatched and unsupported persisted marketplace records never fall back to SPA or external navigation', async () => {
  for (const record of [Error('Not found'), row('/marketplace', { id: 902 }), row('/dashboard/ratings', { payload: { kind: 'rating_received' } }),
    row('https://evil.test/marketplace'), row('/marketplace?listing_id=13')]) {
    const h = mount(); h.open(await h.render())();
    if (record instanceof Error) h.requests[0].reject(record); else h.requests[0].resolve(record);
    await h.engine.flush(); assert.deepEqual(h.documents, []); assert.deepEqual(h.routes, []); assert.equal(h.reads.length, 0); h.unmount();
  }
});

test('unknown marketplace intents have no Open action while existing rating alerts preserve their dashboard route', async () => {
  for (const record of [row('/dashboard/ratings'), row('/marketplace', { payload: { kind: 'marketplace_unknown' } })]) {
    const h = mount(record); assert.equal(h.open(await h.render()), undefined); assert.equal(h.requests.length, 0); h.unmount();
  }
  const h = mount(row('/dashboard/ratings', { payload: { kind: 'rating_received' } }));
  h.open(await h.render())(); await h.engine.flush();
  assert.deepEqual(h.routes, ['/dashboard/ratings']); assert.deepEqual(h.documents, []); assert.equal(h.requests.length, 0); h.unmount();
});

for (const [kind, path] of [['pill_balance_changed', '/dashboard/rewards/pills'], ['credential_problem', '/onboarding/pharmacist?step=basic'],
  ['timesheet_correction_requested', '/dashboard/workforce/timesheets?timesheet=31'], ['timesheet_correction_responded', '/dashboard/my-hours?timesheet=31']]) {
  test(`Vite ${kind} receipt verifies before navigating to its existing authenticated surface`, async () => {
    const data = { kind };
    const record = row(path, { payload: data });
    const h = mount(record); h.open(await h.render())();
    assert.equal(h.requests.length, 1); assert.deepEqual(h.routes, []);
    h.requests[0].resolve(record); await h.engine.flush();
    assert.deepEqual(h.routes, [path]); assert.deepEqual(h.documents, []); assert.equal(h.reads.length, 1); h.unmount();
  });
  test(`Vite ${kind} cannot open a revoked or mismatched private receipt`, async () => {
    for (const bad of [Error('404'), row('/marketplace/mine')]) {
      const h = mount(row(path, { payload: { kind } })); h.open(await h.render())();
      if (bad instanceof Error) h.requests[0].reject(bad); else h.requests[0].resolve(bad);
      await h.engine.flush(); assert.deepEqual(h.routes, []); assert.deepEqual(h.documents, []); assert.equal(h.reads.length, 0); h.unmount();
    }
  });
}

test('paused worker Vite guard permits own alerts while preserving restricted work and capability checks', () => {
  const location = { pathname: '/dashboard/alerts', search: '', hash: '' };
  const react = { useEffect() {} }; react.default = react;
  const guard = compile('../components/ProtectedRoute.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '../contexts/AhpraContext': { useAhpra: () => ({ loading: false, summary: { state: 'suspended', frozen: true }, refusal: null }) },
    './AhpraStatus': { __esModule: true, default: 'AhpraStatus' },
    '../../landing_next/shared/browser-session': { loginHref: () => '/login' },
    'react-router-dom': { Navigate: 'Navigate', Link: 'Link', useLocation: () => location },
    '@mui/material': Object.fromEntries(['Box', 'Button', 'CircularProgress', 'Container', 'Paper', 'Typography'].map(name => [name, name])),
    '../contexts/AuthContext': { useAuth: () => ({ user: { role: 'PHARMACIST', is_mobile_verified: true }, isLoading: false, isAdminUser: false, hasCapability: () => false }) },
    '@chemisttasker/shared-core': { hasOrganizationAccess: () => false },
    '../utils/dashboardPath': { resolveDashboardPath: () => '/dashboard/pharmacist' },
    './routeAccess': compile('../components/routeAccess.ts'),
    './RouteAccessDenied': { __esModule: true, default: 'RouteAccessDenied', AccessPage: 'AccessPage' },
  }).default;
  assert.equal(guard({ children: 'private inbox' }), 'private inbox');
  assert.equal(guard({ children: 'privileged content', requiredCapability: 'MANAGE_STAFF' }).type, 'RouteAccessDenied');
  location.pathname = '/dashboard/pharmacist/shifts';
  assert.equal(guard({ children: 'work' }).type, 'AccessPage');
});

test('money receipts accept only the private inbox destination with an exact event family', () => {
  for (const kind of ['platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'invoice_payment_recorded', 'invoice_payment_status_changed']) {
    assert.equal(marketplace.verifiedAccountAlertPath('/dashboard/alerts', { kind }), '/dashboard/alerts');
    assert.equal(marketplace.verifiedAccountAlertFamily({ kind }), kind);
    assert.equal(marketplace.verifiedAccountAlertPath('/dashboard/alerts?user_id=2', { kind }), null);
    assert.equal(marketplace.verifiedAccountAlertPath('/invoices/99', { kind }), null);
  }
});

test('correction receipt destinations retain exact actor journey and one valid timesheet id', () => {
  for (const [kind, base] of [['timesheet_correction_requested', '/dashboard/workforce/timesheets'], ['timesheet_correction_responded', '/dashboard/my-hours']]) {
    assert.equal(marketplace.verifiedAccountAlertPath(`${base}?timesheet=31`, { kind }), `${base}?timesheet=31`);
    assert.equal(marketplace.verifiedAccountAlertFamily({ kind }), kind);
    for (const path of [`${base}?timesheet=01`, `${base}?timesheet=0`, `${base}?timesheet=9007199254740992`, `${base}?timesheet=31\n`,
      `${base}?timesheet=31&timesheet=32`, `${base}?timesheet=31#hidden`, `https://chemisttasker.com.au${base}?timesheet=31`, '/dashboard/alerts']) {
      assert.equal(marketplace.verifiedAccountAlertPath(path, { kind }), null, path);
    }
  }
});

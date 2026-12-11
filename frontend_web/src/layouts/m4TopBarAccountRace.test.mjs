// Executes the complete production TopBarActions component and its real account/bell callbacks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const { createHookScheduler, deferred, jsx, load } = require('../../../frontend_mobile/scripts/m4-notification-harness.cjs');
const marketplace = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../features/notifications/marketplaceNotification.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: marketplace });
const invoiceDestination = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../features/notifications/invoiceAlertDestination.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: invoiceDestination });

function mountBell() {
  const engine = createHookScheduler();
  engine.react.Fragment = 'Fragment';
  const scope = { user: { id: 101, role: 'PHARMACIST' }, session: 0, pharmacy: null, pathname: '/dashboard/pharmacist/overview' };
  const queues = { list: [], read: [], alert: [] };
  const calls = [], sockets = [], routes = [], documents = [], legalReads = [];
  const refreshUnreadCount = () => {};
  const list = () => {
    calls.push(['GET', scope.user?.id]);
    const next = queues.list.shift();
    if (!next) throw Error('Missing bell list fixture');
    return next.promise || (next instanceof Error ? Promise.reject(next) : Promise.resolve(next));
  };
  const read = ids => {
    calls.push(['POST', scope.user?.id, Array.from(ids)]);
    const next = queues.read.shift();
    if (!next) throw Error('Missing bell receipt fixture');
    return next.promise || (next instanceof Error ? Promise.reject(next) : Promise.resolve(next));
  };
  const mui = new Proxy({}, { get: (_, key) => key === '__esModule' ? true : key === 'default' ? 'Mui' : String(key) });
  const component = value => ({ __esModule: true, default: value });
  const modulePath = new URL('./TopBarActions.tsx', import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(modulePath, 'utf8'), {
    fileName: 'TopBarActions.tsx',
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const exports = {};
  const window = {
    location: { origin: 'https://test.example', protocol: 'https:', host: 'test.example', assign: route => documents.push(route) },
    addEventListener() {}, removeEventListener() {}, setInterval: () => 1,
    clearInterval() {}, dispatchEvent() {},
  };
  const legal = load('../frontend_web/src/components/LegalAgreementsPanel.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': mui,
    '@chemisttasker/shared-core': {
      getApiConfig: () => ({ getSessionGeneration: () => scope.session }),
      getLegalAgreements: signal => { const request = { ...deferred(), account: scope.user?.id, signal }; legalReads.push(request); return request.promise; },
    },
  }, { AbortController, window }, ts);
  const modules = {
    react: { __esModule: true, ...engine.react },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material/Autocomplete': { __esModule: true, default: 'Autocomplete',
      createFilterOptions: () => () => [] },
    '@mui/material/styles': { alpha: () => '#eee', useTheme: () => ({
      breakpoints: { down: () => '' }, palette: { primary: { main: '#000' }, common: { white: '#fff' }, divider: '#ccc' },
      transitions: { create: () => '' }, shadows: ['', '', ''],
    }) },
    '@mui/material/useMediaQuery': component(() => true),
    'react-router-dom': { useNavigate: () => route => routes.push(route), useLocation: () => ({ pathname: scope.pathname }) },
    '../theme/sleekTheme': { useColorMode: () => ({ mode: 'light', toggleColorMode() {} }) },
    '../contexts/AuthContext': { useAuth: () => ({
      user: scope.user, logout: async () => true, refreshUnreadCount,
      adminAssignments: [], activePersona: 'staff', activeAdminAssignment: null,
      selectRolePersona() {}, selectAdminPersona() {}, setActivePersona() {}, isAdminUser: false,
    }) },
    '../contexts/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyId: scope.pharmacy }) },
    '../contexts/DashboardNavigationContext': { useDashboardNavigation: () => [] },
    './dashboardRouteScope': { addDashboardScopeParams: s => s, normalizeDashboardSegment: s => s },
    '../api/notifications': { fetchNotifications: list, markNotificationsRead: read },
    '@chemisttasker/shared-core': {
      fetchRooms: async () => [], getOnboarding: async () => null, hasOrganizationAccess: () => false,
      getAlertById: id => { calls.push(['GET_ALERT', id, scope.user?.id]); const value = queues.alert.shift(); if (!value) throw Error('Missing private alert fixture'); return value.promise || (value instanceof Error ? Promise.reject(value) : Promise.resolve(value)); },
    },
    '../components/LegalAgreementsPanel': legal,
    '../../landing_next/shared/browser-session': { getSessionGeneration: () => scope.session },
    '../features/notifications/marketplaceNotification': marketplace,
    '../features/notifications/invoiceAlertDestination': invoiceDestination,
    '../constants/api': { API_BASE_URL: 'https://test.example' },
    '../constants/brandTheme': { BRAND_COLORS: { purple: '#421CAD' } },
    '../utils/tokenService': { fetchWsTicket: async () => 'ticket' },
    '../utils/displayName': { dashboardGreetingName: () => 'Current user' },
    '../utils/roleLabels': { adminAssignmentLabel: () => 'Admin', otherStaffRoleLabel: () => 'Staff', userRoleLabel: () => 'Pharmacist' },
    dayjs: component(Object.assign(() => ({ local() { return this; }, toDate: () => new Date() }), {
      extend() {}, utc: () => ({ local: () => ({ toDate: () => new Date() }) }),
    })),
    'dayjs/plugin/utc': component(() => {}),
    // Destination artwork is decoration here; the account-race assertions do not depend on it.
    '../components/ui/DestinationSpot': { __esModule: true, default: 'DestinationSpot', destinationSpotName: () => null },
    './TopBarActions.model': {
      ADMIN_STAFF_ROLE_LABELS: {}, PROFILE_ROUTES: {},
      onboardingRoleForUserRole: () => null, profilePhotoFromSource: () => '',
      isMessageNotification: n => n.type === 'message',
      normalizeNotification: x => x,
    },
  };
  vm.runInNewContext(outputText, {
    exports, module: { exports }, console, window, WebSocket: class { constructor() { sockets.push(this); } close() {} },
    Event: class { constructor(type) { this.type = type; } }, CustomEvent: class {}, URL, URLSearchParams, Date,
    require(id) {
      if (id in modules) return modules[id];
      if (id.startsWith('@mui/material/') || id.startsWith('@mui/icons-material/') ||
          id === '@mui/material/Box' || id === '@mui/material/Stack') return component(id.split('/').at(-1));
      if (id === 'lucide-react') return mui;
      throw Error('Unknown bell dependency: ' + id);
    },
  }, { filename: 'TopBarActions.tsx' });
  async function render() { return engine.settle(exports.default); }
  const unread = nodes => {
    const notification = nodes.find(n => n.type === 'IconButton' && n.props?.['aria-label'] === 'notifications');
    assert.ok(notification, 'real notification control must render');
    const badge = nodes.find(n => n.type === 'Badge' && n.props.badgeContent != null);
    return { value: badge?.props.badgeContent, click: notification.props.onClick };
  };
  return { scope, queues, calls, sockets, routes, documents, legalReads, engine, render, unread, deferred };
}
const note = (id, unread = true) => ({ id, title: 'Notice ' + id, body: 'Body',
  type: 'task', createdAt: '2026-11-07T02:00:00Z', readAt: unread ? null : '2026-11-07T02:03:00Z' });

test('R old web bell list cannot fill next account; current account response still updates', async () => {
  const h = mountBell(), old = h.deferred(), current = h.deferred();
  h.queues.list.push(old, current);
  await h.render();
  h.scope.user = { id: 202, role: 'EXPLORER' };
  let nodes = await h.render();
  assert.equal(h.unread(nodes).value, 0, 'old account unread is hidden immediately');
  old.resolve({ results: [note(1), note(2)] });
  await h.engine.flush();
  nodes = await h.render();
  assert.equal(h.unread(nodes).value, 0, 'late previous-user list is discarded');
  current.resolve({ results: [note(300)] });
  await h.engine.flush();
  nodes = await h.render();
  assert.equal(h.unread(nodes).value, 1, 'new identity can still update its bell');
  h.engine.unmount();
});

test('R old web mark-all response cannot clear a new account badge; current receipt can', async () => {
  const h = mountBell(), oldRead = h.deferred(), freshRead = h.deferred();
  h.queues.list.push({ results: [note(11), note(12)] });
  let nodes = await h.render();
  assert.equal(h.unread(nodes).value, 2);
  h.queues.read.push(oldRead);
  h.unread(nodes).click({ currentTarget: {} });
  await h.engine.flush();
  h.queues.list.push({ results: [note(99)] });
  h.scope.user = { id: 202, role: 'EXPLORER' };
  nodes = await h.render();
  assert.equal(h.unread(nodes).value, 1);
  oldRead.resolve({ unread: 0, marked: 2 });
  await h.engine.flush();
  nodes = await h.render();
  assert.equal(h.unread(nodes).value, 1, 'previous account receipt must not clear new badge');
  h.queues.read.push(freshRead);
  h.unread(nodes).click({ currentTarget: {} });
  await h.engine.flush();
  freshRead.resolve({ unread: 0, marked: 1 });
  await h.engine.flush();
  nodes = await h.render();
  assert.equal(h.unread(nodes).value, 0, 'current receipt marks current bell');
  h.engine.unmount();
});


test('R pending list cannot restore unread after a successful receipt', async () => {
  const h = mountBell(), pending = h.deferred(), receipt = h.deferred();
  h.queues.list.push({ results: [note(1)] });
  let nodes = await h.render();
  h.queues.list.push(pending);
  h.sockets.at(-1).onmessage({ data: JSON.stringify({ type: 'notification.counter' }) });
  h.queues.read.push(receipt);
  h.unread(nodes).click({ currentTarget: {} });
  receipt.resolve({ marked: 1, unread: 0 });
  await h.engine.flush();
  nodes = await h.render();
  assert.equal(h.unread(nodes).value, 0, 'receipt clears unread before stale list resolves');
  pending.resolve({ results: [note(1)] });
  await h.engine.flush();
  nodes = await h.render();
  assert.equal(h.unread(nodes).value, 0, 'stale list must not restore unread after receipt');
  assert.equal(nodes.find(n => n.type === 'ListItemText' && n.props.primary === 'Notice 1')?.props.primaryTypographyProps.fontWeight, 500);
  h.engine.unmount();
});

test('C current list updates unread after a receipt', async () => {
  const h = mountBell();
  h.queues.list.push({ results: [note(1)] });
  let nodes = await h.render();
  h.queues.read.push({ marked: 1, unread: 0 });
  h.unread(nodes).click({ currentTarget: {} });
  await h.engine.flush();
  h.queues.list.push({ results: [note(1, false), note(2)] });
  h.sockets.at(-1).onmessage({ data: JSON.stringify({ type: 'notification.counter' }) });
  await h.engine.flush();
  nodes = await h.render();
  assert.equal(h.unread(nodes).value, 1, 'new list still updates the current badge');
  h.engine.unmount();
});

test('R silent reload superseding visible load settles spinner', async () => {
  const h = mountBell(), visible = h.deferred(), silent = h.deferred();
  h.queues.list.push(visible);
  let nodes = await h.render();
  assert.ok(nodes.some(n => n.type === 'CircularProgress'), 'visible request starts spinner');
  h.queues.list.push(silent);
  h.sockets.at(-1).onmessage({ data: JSON.stringify({ type: 'notification.counter' }) });
  silent.resolve({ results: [note(2)] });
  await h.engine.flush();
  nodes = await h.render();
  assert.equal(h.unread(nodes).value, 1);
  assert.ok(!nodes.some(n => n.type === 'CircularProgress'), 'current silent request settles spinner');
  visible.resolve({ results: [note(1)] });
  await h.engine.flush();
  h.engine.unmount();
});

test('C visible load settles spinner and displays current rows', async () => {
  const h = mountBell(), visible = h.deferred();
  h.queues.list.push(visible);
  let nodes = await h.render();
  assert.ok(nodes.some(n => n.type === 'CircularProgress'));
  visible.resolve({ results: [note(3)] });
  await h.engine.flush();
  nodes = await h.render();
  assert.ok(!nodes.some(n => n.type === 'CircularProgress'));
  assert.equal(h.unread(nodes).value, 1);
  assert.ok(nodes.some(n => n.type === 'ListItemText' && n.props.primary === 'Notice 3'));
  h.engine.unmount();
});

const marketplaceNote = () => ({ ...note(901, false), actionUrl: '/marketplace/mine', payload: { kind: 'marketplace_update', category: 'marketplace' } });
const marketplaceDetail = (id = 901, action_url = '/marketplace/transfers') => ({ id, action_url, payload: { kind: 'marketplace_update', category: 'marketplace' } });
const noticeClick = nodes => {
  const node = nodes.find(node => node.type === 'ListItemButton' && node.props.children?.props?.primary === 'Notice 901');
  assert.ok(node, 'actual bell row must render'); return node.props.onClick;
};

test('marketplace bell tap verifies the persisted alert and uses document navigation for the Next destination', async () => {
  const h = mountBell(), detail = deferred();
  h.queues.list.push({ results: [marketplaceNote()] }); h.queues.alert.push(detail); h.queues.read.push({ marked: 1 });
  const click = noticeClick(await h.render()); click(); click();
  assert.equal(h.calls.filter(call => call[0] === 'GET_ALERT').length, 1);
  assert.deepEqual(h.documents, []); assert.deepEqual(h.routes, []);
  detail.resolve(marketplaceDetail()); await h.engine.flush();
  assert.deepEqual(h.documents, ['/marketplace/transfers']); assert.deepEqual(h.routes, []);
  h.engine.unmount();
});

for (const transition of ['logout', 'account', 'workspace', 'screen', 'unmount']) {
  test(`marketplace bell does not open a late persisted alert after ${transition}`, async () => {
    const h = mountBell(), detail = deferred();
    h.queues.list.push({ results: [marketplaceNote()] }); h.queues.alert.push(detail);
    const click = noticeClick(await h.render()); click();
    if (transition === 'logout') h.scope.session++;
    if (transition === 'account') { h.queues.list.push({ results: [] }); h.scope.user = { id: 202, role: 'OWNER' }; await h.render(); }
    if (transition === 'workspace') { h.scope.pharmacy = 88; await h.render(); }
    if (transition === 'screen') { h.scope.pathname = '/dashboard/alerts'; await h.render(); }
    if (transition === 'unmount') h.engine.unmount();
    detail.resolve(marketplaceDetail()); await h.engine.flush();
    assert.deepEqual(h.documents, []); assert.deepEqual(h.routes, []);
    assert.equal(h.calls.filter(call => call[0] === 'POST').length, 0);
    h.engine.unmount();
  });
}

test('marketplace bell retains a revoked alert without following arbitrary or mismatched destinations', async () => {
  for (const value of [Error('Not found'), marketplaceDetail(902), marketplaceDetail(901, 'https://evil.test/marketplace'), marketplaceDetail(901, '/marketplace?private=1')]) {
    const h = mountBell(); h.queues.list.push({ results: [marketplaceNote()] }); h.queues.alert.push(value);
    noticeClick(await h.render())(); await h.engine.flush();
    assert.deepEqual(h.documents, []); assert.deepEqual(h.routes, []); h.engine.unmount();
  }
});

test('the actual profile menu offers an always discoverable legal destination without opening or writing agreements', async () => {
  const h = mountBell();
  h.queues.list.push([]);
  const profileItem = nodes => nodes.find(node => node.type === 'ListItemText' && node.props.primary === 'Legal agreements');
  let nodes = await h.render();
  assert.equal(h.legalReads.length, 0, 'other dashboard activity does not fetch agreements');
  const profile = nodes.find(node => node.type === 'IconButton' && node.props['aria-label'] === 'profile menu');
  profile.props.onClick({currentTarget: {}});
  nodes = await h.render();
  assert.equal(h.legalReads.length, 1);
  assert.equal(profileItem(nodes)?.props.secondary, undefined);
  h.legalReads[0].resolve({requires_acceptance: true});
  nodes = await h.render();
  assert.equal(profileItem(nodes).props.secondary, 'Please review your Terms of Service and Privacy Policy.');
  const row = nodes.find(node => node.type === 'MenuItem' && node.props.children?.some(child =>
    child?.props?.primary === 'Legal agreements'));
  assert.ok(row);
  row.props.onClick();
  assert.deepEqual(h.routes, ['/dashboard/legal-agreements']);
  await h.render();
  assert.equal(h.legalReads[0].signal.aborted, true);
  assert.equal(h.legalReads.length, 1);
  h.engine.unmount();
});

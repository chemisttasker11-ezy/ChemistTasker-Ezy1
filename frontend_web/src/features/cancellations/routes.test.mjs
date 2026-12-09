import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import ts from 'typescript';
import { canonicalApiRoot, backendOrigin } from '../../../landing_next/lib/api-root.mjs';
import { page } from './testHarness.mjs';

const require = createRequire(import.meta.url);
const nextRequire = createRequire(new URL('../../../landing_next/package.json', import.meta.url));
const { unstable_getResponseFromNextConfig } = nextRequire('next/experimental/testing/server');
const { prepareDestination } = nextRequire('next/dist/shared/lib/router/utils/prepare-destination');
const { matchRoutes } = require('react-router-dom');
const caseId = '826ec7d7-c83f-4d48-a048-ac820087e226';
const token = 'eyJjYXNlIjoiMTIzIn0:1vTest:synthetic_signature';

function compile(url) {
  return ts.transpileModule(readFileSync(url, 'utf8'), { fileName: fileURLToPath(url),
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
}

function routes() {
  let registry;
  const runtime = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
  const react = { StrictMode: 'StrictMode', Suspense: 'Suspense', lazy: loader => ({ type: 'Lazy', loader }) };
  const router = { createBrowserRouter: rows => { registry = rows; return rows; }, RouterProvider: 'RouterProvider', Navigate: 'Navigate', Outlet: 'Outlet',
    useLocation: () => ({ pathname: '/dashboard/booking-cancellations', search: '', hash: '' }) };
  const imports = {
    react, 'react/jsx-runtime': runtime, 'react-dom/client': { createRoot: () => ({ render() {} }) },
    'react-router-dom': router, './config/api': { initSharedCoreApi() {} },
  };
  new Function('require', 'exports', 'window', 'document', compile(new URL('../../main.tsx', import.meta.url)))(
    name => imports[name] ?? (name.endsWith('.css') ? {} : new Proxy({ __esModule: true, default: name.split('/').slice(-1)[0] }, {
      get: (value, property) => property in value ? value[property] : String(property),
    })), {}, { location: { pathname: '/dashboard/booking-cancellations' } }, { getElementById: () => ({}) });
  return registry;
}

function nextConfig(mode, publicOrigin) {
  const url = new URL('../../../landing_next/next.config.ts', import.meta.url), exports = {};
  new Function('require', 'exports', '__dirname', 'process', compile(url))(
    name => name === './lib/api-root.mjs' ? { canonicalApiRoot, backendOrigin } : require(name), exports,
    path.dirname(fileURLToPath(url)), { env: { NODE_ENV: mode, ...(publicOrigin ? { DASHBOARD_PUBLIC_URL: publicOrigin } : {}), DASHBOARD_INTERNAL_URL: 'http://127.0.0.1:5173' } });
  return exports.default;
}

test('actual Vite route registration puts all cancellation pages under the protected shared dashboard shell', () => {
  const registry = routes();
  for (const pathname of ['/dashboard/booking-cancellations', `/dashboard/booking-cancellations/${caseId}`,
                          '/dashboard/booking-cancellation-referral', '/dashboard/booking-cancellation-invoice']) {
    const matched = matchRoutes(registry, pathname);
    assert.ok(matched, pathname);
    const parent = matched.find(value => value.route.Component && value.route.Component().type === 'ProtectedRoute');
    assert.ok(parent, `${pathname} must have a ProtectedRoute ancestor`);
    const shell = parent.route.Component().props.children.type;
    assert.match(shell.loader.toString(), /SharedDashboardWrapper/);
    const leaf = matched[matched.length - 1].route;
    assert.match(leaf.element.type.loader.toString(), /features\/cancellations/);
  }
});

test('actual Next redirect matching preserves signed referral and invoice parameters into Vite in development', async () => {
  // Next's experimental response helper constructs an origin from hostname and
  // omits the port. Exercise it with a real HTTPS origin, then independently
  // verify the default development port using Next's destination compiler below.
  const publicOrigin = 'https://dashboard.synthetic.example.test';
  const config = nextConfig('development', publicOrigin);
  for (const suffix of [`booking-cancellation-referral?token=${encodeURIComponent(token)}`, `booking-cancellations/${caseId}?pharmacy_id=8&worker_id=12`,
                       `booking-cancellation-invoice?invoice=44&workspace=received&return_case=${caseId}&pharmacy_id=8`]) {
    const source = new URL(`/dashboard/${suffix}`, 'http://localhost:3000');
    const response = await unstable_getResponseFromNextConfig({ url: source.href, nextConfig: config });
    assert.equal(response.status, 307);
    const target = new URL(response.headers.get('location'));
    assert.equal(target.origin, publicOrigin); assert.equal(target.pathname, source.pathname);
    assert.deepEqual([...target.searchParams], [...source.searchParams]);
  }
});

test('focused invoice navigation only retains an exact case and validated filters, never a write intent', () => {
  const ui = page('./BookingCancellationsPage.tsx');
  const { cancellationInvoicePath, cancellationInvoiceReturn } = ui.load(new URL('./links.ts', import.meta.url));
  const invoice = cancellationInvoicePath(44, 'received', { caseId, filters: { pharmacy_id: 8, worker_id: 12, shift_id: 19, intent: 'report_no_show' } });
  const params = new URL(invoice, 'https://dashboard.synthetic.example.test').searchParams;
  assert.equal(params.has('intent'), false);
  assert.equal(cancellationInvoiceReturn(params).path, `/dashboard/booking-cancellations/${caseId}?pharmacy_id=8&worker_id=12&shift_id=19`);
  for (const query of ['return_case=%2F%2Foutside.invalid&pharmacy_id=8', `return_case=${caseId}&return_case=${caseId}&pharmacy_id=8`,
                       'pharmacy_id=8']) {
    assert.equal(cancellationInvoiceReturn(new URLSearchParams(query)).path, '/dashboard/booking-cancellations?pharmacy_id=8');
  }
  assert.equal(cancellationInvoiceReturn(new URLSearchParams(`return_case=${caseId}&pharmacy_id=8&pharmacy_id=9`)).path, '/dashboard/booking-cancellations');
});

test('actual Next destination compilation retains the configured default development port and signed token', async () => {
  const config = nextConfig('development');
  const rule = (await config.redirects()).find(value => value.source === '/dashboard/booking-cancellation-referral/:path*');
  assert.ok(rule);
  const { parsedDestination } = prepareDestination({ destination: rule.destination, appendParamsToQuery: false,
    params: { path: [] }, query: { token } });
  assert.equal(parsedDestination.protocol, 'http:');
  assert.equal(parsedDestination.hostname, 'localhost');
  assert.equal(parsedDestination.port, '5173');
  assert.equal(parsedDestination.pathname, '/dashboard/booking-cancellation-referral');
  assert.equal(parsedDestination.query.token, token);
});

test('production Next preserves the single-origin protected Vite rewrite and query', async () => {
  const config = nextConfig('production');
  const response = await unstable_getResponseFromNextConfig({ url: `https://public.synthetic.example.test/dashboard/booking-cancellation-referral?token=${encodeURIComponent(token)}`, nextConfig: config });
  const target = new URL(response.headers.get('x-middleware-rewrite'));
  assert.equal(target.pathname, '/dashboard/booking-cancellation-referral'); assert.equal(target.searchParams.get('token'), token);
  assert.equal(response.headers.get('location'), null);
});

test('actual navigation makes existing cancellations reachable for workers and authorized pharmacy personas', () => {
  const ui = page('./BookingCancellationsPage.tsx');
  const navigation = ui.load(new URL('../../navigation.tsx', import.meta.url));
  const contains = rows => rows.some(row => row.segment?.startsWith('dashboard/booking-cancellations'));
  assert.equal(contains(navigation.getOwnerNav(100, false)), true);
  assert.equal(contains(navigation.getOrganizationNav(false, ['manage_roster'])), true);
  assert.equal(contains(navigation.getPharmacistNavDynamic(100, 'platform', false)), true);
  assert.equal(contains(navigation.getOtherStaffNavDynamic(100, 'internal', false)), true);
  const admin = navigation.getAdminNav({ assignments: [{ pharmacy_id: 8, capabilities: ['MANAGE_ROSTER'] }],
    activeAssignment: { pharmacy_id: 8, capabilities: ['MANAGE_ROSTER'] }, activePharmacyId: 8, userRole: 'PHARMACIST', hasUnreadMessages: false });
  assert.ok(admin.some(row => row.segment === 'dashboard/booking-cancellations?pharmacy_id=8'));
  assert.equal(contains(navigation.getExplorerNav(100, false)), false);
});

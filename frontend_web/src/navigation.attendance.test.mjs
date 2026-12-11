import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { matchRoutes } = require('react-router-dom');
const runtime = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };

function compile(path) {
  const url = new URL(path, import.meta.url);
  return ts.transpileModule(readFileSync(url, 'utf8'), { fileName: fileURLToPath(url),
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true } }).outputText;
}

const caps = {
  ADMIN_CAPABILITY_MANAGE_ROSTER: 'MANAGE_ROSTER',
  ADMIN_CAPABILITY_MANAGE_STAFF: 'MANAGE_STAFF',
  ADMIN_CAPABILITY_MANAGE_COMMUNICATIONS: 'MANAGE_COMMUNICATIONS',
};
const exports = {};
new Function('require', 'exports', compile('./navigation.tsx'))(name => {
  if (name === 'react/jsx-runtime') return runtime;
  if (name === './constants/adminCapabilities') return caps;
  return new Proxy({ __esModule: true, default: name }, { get: (value, key) => value[key] ?? String(key) });
}, exports);

function paths(rows, parent = '') {
  return rows.flatMap(row => {
    if (!row.segment) return [];
    const path = [parent, row.segment].filter(Boolean).join('/');
    return [...(row.title === 'Attendance approvals' ? [`/${path}`] : []), ...paths(row.children ?? [], path)];
  });
}

function registeredRoutes() {
  let registry;
  const react = { StrictMode: 'StrictMode', Suspense: 'Suspense', lazy: loader => ({ type: 'Lazy', loader }) };
  const router = { createBrowserRouter: rows => { registry = rows; return rows; }, RouterProvider: 'RouterProvider',
    Navigate: 'Navigate', Outlet: 'Outlet' };
  const imports = { react, 'react/jsx-runtime': runtime, 'react-dom/client': { createRoot: () => ({ render() {} }) },
    'react-router-dom': router, './config/api': { initSharedCoreApi() {} } };
  new Function('require', 'exports', 'window', 'document', compile('./main.tsx'))(
    name => imports[name] ?? (name.endsWith('.css') ? {} : new Proxy({ __esModule: true, default: name }, {
      get: (value, key) => value[key] ?? String(key),
    })), {}, { location: { pathname: '/dashboard/attendance/reviews' } }, { getElementById: () => ({}) });
  return registry;
}

function assertMountedReview(path) {
  const routes = matchRoutes(registeredRoutes(), path);
  assert.ok(routes, path);
  assert.match(routes.at(-1).route.element.type.loader.toString(), /ManagerAttendanceReviewPage/);
}

const site = (pharmacy_id, ...capabilities) => ({ pharmacy_id, capabilities });
const admin = (activeAssignment, assignments = [activeAssignment], activePharmacyId = activeAssignment?.pharmacy_id,
  userRole = 'PHARMACIST') => exports.getAdminNav({
  activeAssignment, assignments, activePharmacyId, userRole, hasUnreadMessages: false,
});

test('site roster-only and combined managers see exactly one registered attendance link', () => {
  for (const assignment of [site(8, 'MANAGE_ROSTER'), site(8, 'MANAGE_ROSTER', 'MANAGE_STAFF')]) {
    const [path, ...duplicates] = paths(admin(assignment));
    assert.equal(path, '/dashboard/admin/8/attendance-reviews');
    assert.deepEqual(duplicates, []);
    assertMountedReview(path);
  }
});

test('site staff-only and comms-only cannot inherit an attendance link from another site or account role', () => {
  const roster = site(8, 'MANAGE_ROSTER');
  const staff = site(9, 'MANAGE_STAFF');
  const comms = site(10, 'MANAGE_COMMUNICATIONS');
  assert.deepEqual(paths(admin(staff, [roster, staff])), []);
  assert.deepEqual(paths(admin(roster, [roster, staff], 9)), []);
  assert.deepEqual(paths(admin(comms, [roster, comms], 10, 'OWNER')), []);
  assert.deepEqual(paths(admin(null, [], 8)), []);
});

test('regional roster-only and combined organization roles have usable links; staff-only does not', () => {
  for (const [roles, expected] of [
    [['manage_roster'], '/dashboard/organization/attendance-reviews'],
    [['manage_roster', 'manage_staff'], '/dashboard/organization/manage-pharmacies/attendance-reviews'],
  ]) {
    assert.deepEqual(paths(exports.getOrganizationNav(false, roles)), [expected]);
    assertMountedReview(expected);
  }
  assert.deepEqual(paths(exports.getOrganizationNav(false, ['manage_staff'])), []);
});

test('owner keeps attendance navigation and ordinary worker menus do not expose it', () => {
  const [owner] = paths(exports.getOwnerNav(100, false));
  assertMountedReview(owner);
  assert.deepEqual(paths(exports.getPharmacistNavDynamic(100, 'internal', false)), []);
  assert.deepEqual(paths(exports.getOtherStaffNavDynamic(100, 'internal', false)), []);
});

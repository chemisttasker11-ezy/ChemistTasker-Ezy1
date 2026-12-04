import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const { createHookScheduler, deferred, jsx } = require('../../../../frontend_mobile/scripts/m4-notification-harness.cjs');

function compile(filename, modules = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(filename, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, { exports, module: { exports }, URLSearchParams, Date,
    require(name) { assert.ok(name in modules, name); return modules[name]; },
  });
  return exports;
}
const { createAsyncScope } = compile('../../../../shared-core/src/utils/asyncScope.ts');
const ownRow = { id: 31, revision_number: 2, pharmacy: { id: 7, name: 'Historical invoice pharmacy' },
  start_date: '2026-11-01', end_date: '2026-11-07', status: 'APPROVED', needs_rebuild: false,
  blocking_checks: 0, warning_checks: 0, rostered_minutes: 480, worked_minutes: 480, reviewed_minutes: 480 };
function mount(query = 'timesheet=31') {
  const engine = createHookScheduler(), requests = [], writes = [];
  const env = { user: { id: 9 }, session: 0, query, deferred: false, rows: [ownRow], nextCursor: null, earlier: [], byId: {} };
  const component = compile('./MyHoursPage.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': Object.fromEntries(['Alert', 'Box', 'Button', 'Chip', 'CircularProgress', 'Container', 'Paper', 'Stack', 'Typography'].map(name => [name, name])),
    'react-router-dom': { useSearchParams: () => [new URLSearchParams(env.query)] },
    '@chemisttasker/shared-core': { createAsyncScope, getApiConfig: () => ({ getSessionGeneration: () => env.session }) },
    '../../contexts/AuthContext': { useAuth: () => ({ user: env.user }) },
    './TimesheetDetailDrawer': { __esModule: true, default: 'TimesheetDetailDrawer' },
    './timesheetDisplay': { formatHours: value => `${value} min` },
    './api': { fetchMyHoursHistory: (query = {}) => {
      const request = deferred(); requests.push({ ...request, query });
      if (!env.deferred) {
        if (query.timesheet_id) request.resolve({ items: env.byId[query.timesheet_id] ?? [], next_cursor: null });
        else if (query.cursor) request.resolve({ items: env.earlier, next_cursor: null });
        else request.resolve({ items: env.rows, next_cursor: env.nextCursor });
      }
      return request.promise;
    }, submitMyTimesheet: async (...args) => writes.push(args) },
  }).default;
  return { env, engine, requests, writes, render: () => engine.settle(component),
    drawer: tree => tree.find(node => node.type === 'TimesheetDetailDrawer').props };
}

test('the actual My Hours response link opens an existing own historical invoice timesheet', async () => {
  const h = mount(); const tree = await h.render();
  assert.equal(h.drawer(tree).timesheetId, 31); assert.equal(h.drawer(tree).managerMode, false);
  assert.ok(JSON.stringify(tree).includes('Historical invoice pharmacy')); assert.equal(h.requests.length, 1);
  h.drawer(tree).onClose(); assert.equal(h.drawer(await h.render()).open, false); h.engine.unmount();
});

test('foreign and malformed correction response links cannot open a timesheet drawer', async () => {
  for (const query of ['timesheet=32', 'timesheet=031', 'timesheet=0', 'timesheet=31&timesheet=32', 'timesheet=31%0A']) {
    const h = mount(query); const tree = await h.render(); assert.equal(h.drawer(tree).open, false, query);
    assert.ok(JSON.stringify(tree).includes('not available in your own history')); h.engine.unmount();
  }
});

test('old own-history reads are discarded after an account change or session invalidation', async () => {
  for (const change of ['account', 'session']) {
    const h = mount(); h.env.deferred = true; await h.render();
    if (change === 'account') h.env.user = { id: 77 }; else h.env.session++;
    await h.render(); h.requests[0].resolve({ items: [ownRow], next_cursor: null }); await h.engine.flush();
    let tree = await h.render(); assert.equal(h.drawer(tree).open, false);
    assert.equal(JSON.stringify(tree).includes('Historical invoice pharmacy'), false);
    h.requests[1].resolve({ items: [], next_cursor: null }); tree = await h.render();
    assert.equal(h.drawer(tree).open, false); h.engine.unmount();
  }
});

test('older pages append once and an older own notification link reads only that timesheet', async () => {
  const older = { ...ownRow, id: 18, pharmacy: { id: 7, name: 'Earlier own period' } };
  const h = mount('');
  h.env.nextCursor = 'scope-bound-cursor'; h.env.earlier = [ownRow, older];
  const loadOlder = (await h.render()).find(node => node.type === 'Button' && node.props.children === 'Load earlier timesheets');
  loadOlder.props.onClick(); loadOlder.props.onClick();
  const after = await h.render();
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].query.cursor, 'scope-bound-cursor');
  assert.equal(after.filter(node => node.type === 'Typography' && node.props.children === 'Historical invoice pharmacy').length, 1);
  assert.ok(after.some(node => node.type === 'Typography' && node.props.children === 'Earlier own period'));
  assert.equal(after.some(node => node.type === 'Button' && node.props.children === 'Load earlier timesheets'), false);
  h.engine.unmount();

  const oldLink = mount('timesheet=18');
  oldLink.env.byId[18] = [older];
  assert.equal(oldLink.drawer(await oldLink.render()).timesheetId, 18);
  assert.equal(oldLink.requests[1].query.timesheet_id, 18);
  oldLink.engine.unmount();
});

test('first-page failure offers an in-place retry without a raw transport error or false empty state', async () => {
  const h = mount(''); h.env.deferred = true;
  await h.render(); h.requests[0].reject(Error('Synthetic 503 transport secret'));
  const failed = await h.render();
  assert.doesNotMatch(JSON.stringify(failed),/503|No timesheet periods/);
  const alert = failed.find(node => node.type === 'Alert' && node.props.severity === 'error');
  assert.equal(alert.props.action.props.children, 'Try again');
  h.env.deferred = false;
  alert.props.action.props.onClick();
  const recovered = await h.render();
  assert.equal(h.requests.length, 2);
  assert.ok(recovered.some(node => node.type === 'Typography' && node.props.children === ownRow.pharmacy.name));
  h.engine.unmount();
});

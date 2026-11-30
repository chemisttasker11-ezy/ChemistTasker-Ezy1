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
  const env = { user: { id: 9 }, session: 0, query, deferred: false, rows: [ownRow] };
  const component = compile('./MyHoursPage.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': Object.fromEntries(['Alert', 'Box', 'Button', 'Chip', 'CircularProgress', 'Container', 'Paper', 'Stack', 'Typography'].map(name => [name, name])),
    'react-router-dom': { useSearchParams: () => [new URLSearchParams(env.query)] },
    '@chemisttasker/shared-core': { createAsyncScope, getApiConfig: () => ({ getSessionGeneration: () => env.session }) },
    '../../contexts/AuthContext': { useAuth: () => ({ user: env.user }) },
    './TimesheetDetailDrawer': { __esModule: true, default: 'TimesheetDetailDrawer' },
    './timesheetDisplay': { formatHours: value => `${value} min` },
    './api': { fetchMyHours: () => {
      const request = deferred(); requests.push(request);
      if (!env.deferred) request.resolve(env.rows); return request.promise;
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
    await h.render(); h.requests[0].resolve([ownRow]); await h.engine.flush();
    let tree = await h.render(); assert.equal(h.drawer(tree).open, false);
    assert.equal(JSON.stringify(tree).includes('Historical invoice pharmacy'), false);
    h.requests[1].resolve([]); tree = await h.render();
    assert.equal(h.drawer(tree).open, false); h.engine.unmount();
  }
});

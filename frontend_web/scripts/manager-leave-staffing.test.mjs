import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const hasCapability = () => true;
const coverSource = fs.readFileSync(new URL('../src/features/workforce/LeaveCoverActions.tsx', import.meta.url), 'utf8');
const formatterStart = coverSource.indexOf('export function formatLeaveWindow');
const formatterEnd = coverSource.indexOf('const labels:', formatterStart);
assert.ok(formatterStart >= 0 && formatterEnd > formatterStart);
const coverHelpers = {};
vm.runInNewContext(ts.transpileModule(coverSource.slice(formatterStart, formatterEnd), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: coverHelpers });
const leaveLabels = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../src/features/workforce/leaveLabels.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: leaveLabels });
const balanceHelpers = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../../shared-core/src/domains/workforce/leaveBalance.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: balanceHelpers });

function harness() {
  const state = [], cleanup = [], effects = [];
  let cursor = 0;
  const memo = (fn, deps) => {
    const index = cursor++, old = state[index];
    if (!old || deps.some((value, i) => value !== old.deps[i])) state[index] = { value: fn(), deps };
    return state[index].value;
  };
  return {
    react: {
      useState(initial) { const index = cursor++; if (!(index in state)) state[index] = initial; return [state[index], next => { state[index] = typeof next === 'function' ? next(state[index]) : next; }]; },
      useRef(initial) { return state[cursor++] ??= { current: initial }; },
      useCallback(fn, deps) { return memo(() => fn, deps); },
      useEffect(fn, deps) { const index = cursor++, old = state[index]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); }); state[index] = deps; },
    },
    render(component) { cursor = 0; const tree = component({ pharmacyId: 1, status: 'PENDING' }); while (effects.length) effects.shift()(); return tree; },
    unmount() { cleanup.forEach(fn => fn?.()); },
  };
}
const nodes = (tree, type) => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree) ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];

test('real manager leave component enforces explicit staffing, online commit, retry and stale account isolation', async () => {
  const hooks = harness(), calls = [];
  const occurrence = { assignment_id: 11, start_at: '2026-12-03T09:00:00+10:00', end_at: '2026-12-03T17:00:00+10:00', timezone: 'Australia/Brisbane', can_request_cover: true };
  let rejectSave;
  const navigator = { onLine: true };
  const source = fs.readFileSync(new URL('../src/features/workforce/ManagerLeavePage.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled + '\nexports.Scoped = LeaveRequests;', {
    exports, module: { exports }, navigator, window: { setTimeout, clearTimeout }, Date, console,
    require(name) {
      if (name === 'react') return hooks.react;
      if (name === 'react-router-dom') return { useSearchParams: () => [new URLSearchParams('?pharmacy_id=7'), () => {}] };
      if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
      if (name === '@mui/material') return new Proxy({}, { get: (_, key) => key });
      if (name === '@chemisttasker/shared-core') return balanceHelpers;
      if (name === '../../components/ui/PageHeader') return { default: 'PageHeader' };
      if (name === './LeaveCoverActions') return {
        default: 'LeaveCoverActions',
        formatLeaveWindow: coverHelpers.formatLeaveWindow,
      };
      if (name === './LeavePayTreatment') return { default: 'LeavePayTreatment' };
      if (name === './LeaveBalanceSummary') return { LeaveBalanceAccounts: 'LeaveBalanceAccounts', LeaveBalanceEstimate: 'LeaveBalanceEstimate' };
      if (name === './leaveLabels') return leaveLabels;
      if (name === '../../contexts/AuthContext') return { useAuth: () => ({ user: { id: 2 }, hasCapability }) };
      if (name === './api') return {
        listWorkforceLeaveBalances: async () => [],
        listWorkforceLeave: async () => [{ id: 9, status: 'PENDING', leave_type: 'ANNUAL', start_at: occurrence.start_at, end_at: occurrence.end_at, affected_assignments: [occurrence] }],
        decideWorkforceLeave: (...args) => { calls.push(args); return new Promise((_, reject) => { rejectSave = reject; }); },
      };
      throw new Error(`Unmocked dependency ${name}`);
    },
  });
  const render = () => hooks.render(exports.Scoped);
  render(); await new Promise(setImmediate);
  let tree = render();
  nodes(tree, 'Button').find(button => button.children === 'Review approval').onClick();
  tree = render();
  const approvalCopy = JSON.stringify(nodes(tree, 'Typography'));
  assert.match(approvalCopy, /AEST/);
  assert.ok(approvalCopy.includes(new Intl.DateTimeFormat('en-AU', {
    timeZone: occurrence.timezone, hour: 'numeric', minute: '2-digit',
  }).format(new Date(occurrence.start_at))));
  let approve = nodes(tree, 'Button').find(button => button.children === 'Approve leave');
  assert.equal(approve.disabled, true);
  approve.onClick();
  assert.equal(calls.length, 0);
  nodes(tree, 'Select')[0].onChange({ target: { value: 'NEEDS_COVER' } });
  tree = render();
  approve = nodes(tree, 'Button').find(button => button.children === 'Approve leave');
  navigator.onLine = false;
  approve.onClick();
  assert.equal(calls.length, 0, 'Offline approval is not queued');
  navigator.onLine = true;
  approve.onClick(); approve.onClick();
  assert.equal(calls.length, 1, 'Repeated clicks are fenced before rerender');
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].slice(0, 4))), [9, 'APPROVED', '', [{ assignment_id: 11, start_at: occurrence.start_at, end_at: occurrence.end_at, action: 'NEEDS_COVER' }]]);
  assert.equal(calls[0][4], undefined, 'Unconfigured historical leave sends no invented balance token');
  rejectSave(new Error('Try again'));
  await new Promise(setImmediate);
  tree = render();
  assert.equal(nodes(tree, 'Select')[0].value, 'NEEDS_COVER');
  approve = nodes(tree, 'Button').find(button => button.children === 'Approve leave');
  assert.equal(approve.disabled, false);
  approve.onClick();
  hooks.unmount();
  rejectSave(new Error('Old account response'));
  await new Promise(setImmediate);
  assert.equal(calls.length, 2);
});

test('pharmacy selection exposes loading, failed retry and empty results before leave actions', async () => {
  const hooks = harness(), requests = [];
  const source = fs.readFileSync(new URL('../src/features/workforce/ManagerLeavePage.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled + '\nexports.Account = ManagerLeaveAccount;', {
    exports, module: { exports }, URLSearchParams, Date, console,
    window: { setTimeout, clearTimeout, location: { search: '?pharmacy_id=7' } },
    require(name) {
      if (name === 'react') return hooks.react;
      if (name === 'react-router-dom') return { useSearchParams: () => [new URLSearchParams('?pharmacy_id=7'), () => {}] };
      if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
      if (name === '@mui/material') return new Proxy({}, { get: (_, key) => key });
      if (name === '@chemisttasker/shared-core') return { fetchPharmaciesService: () => new Promise((resolve, reject) => requests.push({ resolve, reject })) };
      if (name === '../../components/ui/PageHeader') return { default: 'PageHeader' };
      if (name === './LeaveCoverActions') return {
        default: 'LeaveCoverActions',
        formatLeaveWindow: coverHelpers.formatLeaveWindow,
      };
      if (name === './LeavePayTreatment') return { default: 'LeavePayTreatment' };
      if (name === './LeaveBalanceSummary') return { LeaveBalanceAccounts: 'LeaveBalanceAccounts', LeaveBalanceEstimate: 'LeaveBalanceEstimate' };
      if (name === './leaveLabels') return leaveLabels;
      if (name === '../../contexts/AuthContext') return { useAuth: () => ({ user: { id: 2 }, hasCapability }) };
      if (name === './api') return {};
      throw new Error(`Unmocked dependency ${name}`);
    },
  });
  const render = () => hooks.render(exports.Account);
  let tree = render();
  assert.equal(nodes(tree, 'Box').some(row => row['aria-label'] === 'Loading pharmacies'), true);
  assert.equal(nodes(tree, 'Select')[0].disabled, true);
  requests[0].reject(new Error('Connection failed'));
  await new Promise(setImmediate);
  tree = render();
  const failure = nodes(tree, 'Alert').find(row => row.severity === 'error');
  assert.equal(failure.children, 'Connection failed');
  failure.action.props.onClick();
  render(); render();
  assert.equal(requests.length, 2);
  requests[1].resolve([]);
  await new Promise(setImmediate);
  tree = render();
  const empty = nodes(tree, 'Alert').find(row => row.children === 'No pharmacies are available for leave management.');
  assert.ok(empty);
  empty.action.props.onClick();
  render();
  requests[2].resolve([{ id: 3, name: 'First' }, { id: 7, name: 'Linked' }]);
  await new Promise(setImmediate);
  tree = render();
  assert.equal(nodes(tree, 'Select')[0].value, 7);
  assert.equal(nodes(tree, 'Select')[0].disabled, false);
  hooks.unmount();
});

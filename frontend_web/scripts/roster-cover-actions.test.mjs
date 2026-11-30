import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../src/pages/dashboard/sidebar/RosterOwnerPage.tsx', import.meta.url), 'utf8');
const syntax = ts.createSourceFile('RosterOwnerPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function actualHandler(name, state) {
  let expression;
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(syntax) === name) expression = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(syntax);
  assert.ok(expression, `Production handler ${name} exists`);
  const code = ts.transpileModule('exports.handler = ' + expression.getText(syntax), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, ...state });
  return exports.handler;
}

test('converting existing roster work opens same-shift cover review without creating another post or deleting history', async () => {
  const actions = [];
  const handle = actualHandler('handleSaveChanges', {
    shiftToEdit: { id: 42 }, editIsOpenShift: true,
    setIsEditDialogOpen: value => actions.push(['edit', value]),
    setEscalationLevel: value => actions.push(['audience', value]),
    setIsEscalateDialogOpen: value => actions.push(['cover', value]),
  });
  await handle();
  assert.deepEqual(actions, [['edit', false], ['audience', ''], ['cover', true]]);
});

test('legacy cover requires a reviewed rate and sends one same-shift command during rapid repeat clicks', async () => {
  const calls = [], messages = [], pending = { current: false };
  let resolveSave;
  const state = {
    selectedAssignment: { shift: 42, shiftDetail: { roleNeeded: 'PHARMACIST' } }, escalationLevel: 'PLATFORM',
    outsideCoverRate: '', coverPending: pending, navigator: { onLine: true },
    showSnackbar: message => messages.push(message), setIsActionLoading() {},
    setIsEscalateDialogOpen() {}, setEscalationLevel() {}, reloadAssignments() {},
    escalateRosterShiftService: (...args) => { calls.push(args); return new Promise(resolve => { resolveSave = resolve; }); },
  };
  await actualHandler('handleConfirmEscalation', state)();
  assert.equal(calls.length, 0);
  assert.match(messages.pop(), /hourly rate/);
  const handle = actualHandler('handleConfirmEscalation', { ...state, outsideCoverRate: '75.00' });
  const first = handle();
  await handle();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [[42, { target_visibility: 'PLATFORM', fixed_rate: '75.00' }]]);
  resolveSave();
  await first;
  assert.equal(pending.current, false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const code = readFileSync(new URL('./PostShiftScreen.tsx', import.meta.url), 'utf8');
test('template mutations ignore late pharmacy or role callbacks', () => {
  assert.match(code, /const templateScope = `\$\{pharmacyId\}:\$\{roleNeeded\}`/);
  assert.match(code, /const templateMutationGen = React\.useRef\(0\)/);
  assert.match(code, /if \(!stillCurrent\(\)\) return;\s*setDescriptionTemplate\(data as ShiftDescriptionTemplate\)/);
  assert.match(code, /if \(stillCurrent\(\)\) setDescriptionTemplateSaving\(false\)/);
});
test('an open delete prompt only acts in its original live pharmacy, role and session', async () => {
  const ast = ts.createSourceFile('PostShiftScreen.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let declaration;
  function find(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'handleDeleteDescriptionTemplate') declaration = node;
    ts.forEachChild(node, find);
  }
  find(ast);
  assert.ok(declaration, 'Real deletion callback must exist');
  const { outputText } = ts.transpileModule(`const ${declaration.getText(ast)}; exports.open = handleDeleteDescriptionTemplate;`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  for (const replacement of ['pharmacy', 'role', 'session', 'unchanged']) {
    const templateScopeRef = { current: '7:PHARMACIST' };
    const roleEditScopeRef = { current: 'owner:7' };
    const templateMutationGen = { current: 0 };
    const writes = [], saving = [], toasts = [];
    let prompt, sessionIsCurrent = true, descriptionTemplate = { id: 47 };
    const globals = {
      exports: {}, useCallback: callback => callback,
      descriptionTemplate, descriptionTemplateSaving: false,
      templateScope: templateScopeRef.current, roleEditScope: roleEditScopeRef.current,
      templateScopeRef, roleEditScopeRef, templateMutationGen,
      historyActionIsCurrent: () => sessionIsCurrent,
      Alert: { alert: (_title, _body, actions) => { prompt = actions; } },
      deleteShiftDescriptionTemplate: async id => { writes.push(id); },
      setDescriptionTemplate: update => { descriptionTemplate = update(descriptionTemplate); },
      setDescriptionTemplateSaving: state => saving.push(state),
      setToast: message => toasts.push(message),
    };
    vm.runInNewContext(outputText, globals);
    globals.exports.open();
    assert.ok(prompt, 'Current route can open confirmation');
    const confirm = prompt.find(action => action.style === 'destructive');
    assert.equal(confirm.text, 'Delete template');
    assert.deepEqual(writes, [], 'Opening the prompt never writes');
    if (replacement === 'pharmacy') templateScopeRef.current = '8:PHARMACIST';
    if (replacement === 'role') roleEditScopeRef.current = 'organization:7';
    if (replacement === 'session') sessionIsCurrent = false;
    confirm.onPress();
    await new Promise(setImmediate);
    if (replacement === 'unchanged') {
      assert.deepEqual(writes, [47]);
      assert.deepEqual(saving, [true, false]);
      assert.equal(descriptionTemplate, null);
      assert.deepEqual(toasts, ['Description template removed']);
    } else {
      assert.deepEqual(writes, []);
      assert.deepEqual(saving, []);
      assert.equal(descriptionTemplate.id, 47);
      assert.deepEqual(toasts, []);
    }
  }
});
test('rate changes cannot overwrite data or busy state for another pharmacy', () => {
  assert.match(code, /const rateMutationGen = React\.useRef\(0\)/);
  assert.match(code, /if \(!stillCurrent\(\)\) return;\s*setPharmacies/);
  assert.match(code, /if \(stillCurrent\(\)\) setSavingPharmacyRates\(false\)/);
});

test('late pharmacy defaults do not overwrite a manually entered rate in the same posting scope', () => {
  assert.match(code, /const manualRateEdits = React\.useRef/);
  assert.match(code, /if \(edits\.pharmacyId !== pharmacyId\)/);
  assert.match(code, /if \(!touched\.has\('rateWeekday'\)\) setRateWeekday/);
  assert.match(code, /if \(!touched\.has\('ratePublicHoliday'\)\) setRatePublicHoliday/);
  assert.match(code, /manualRateEdits\.current\.fields\.add\(field\)/);
  assert.match(code, /setRateWeekday=\{editedRate\('rateWeekday', setRateWeekday\)\}/);
  assert.match(code, /setRateType=\{editedRate\('rateType', setRateType\)\}/);
});

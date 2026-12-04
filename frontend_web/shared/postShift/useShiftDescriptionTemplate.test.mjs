import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(readFileSync(new URL('./useShiftDescriptionTemplate.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const row = (id, description) => ({ id, description });
function fixture(overrides = {}) {
  const cells = [], effects = [], loads = [], saves = [], deletes = [], notices = [];
  let cursor = 0, generation = 1, baseURL = 'https://synthetic.invalid', view;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useState(initial) { const i = cursor++; if (!(i in cells)) cells[i] = { value: typeof initial === 'function' ? initial() : initial }; return [cells[i].value, next => { cells[i].value = typeof next === 'function' ? next(cells[i].value) : next; }]; },
    useRef(initial) { const i = cursor++; if (!(i in cells)) cells[i] = { current: initial }; return cells[i]; },
    useMemo(fn, deps) { const i = cursor++; if (!same(cells[i]?.deps, deps)) cells[i] = { value: fn(), deps }; return cells[i].value; },
    useEffect(fn, deps) { const i = cursor++; if (!same(cells[i]?.deps, deps)) effects.push(() => { cells[i]?.cleanup?.(); cells[i] = { deps, cleanup: fn() }; }); },
  };
  const record = (list, args) => { const pending = deferred(); list.push({ args, ...pending }); return pending.promise; };
  const core = {
    getApiConfig: () => ({ baseURL, getSessionGeneration: () => generation }),
    listShiftDescriptionTemplates: (...args) => record(loads, args),
    saveShiftDescriptionTemplate: (...args) => record(saves, args),
    deleteShiftDescriptionTemplate: (...args) => record(deletes, args),
  };
  const exports = {};
  vm.runInNewContext(source, { exports, require: name => { if (name === 'react') return react; if (name === '@chemisttasker/shared-core') return core; throw Error(name); } });
  const options = { scopeKey: 'account-a:owner', pharmacyId: 4, roleNeeded: 'PHARMACIST', editingShiftId: null, description: '', ...overrides,
    setDescription: update => { options.description = typeof update === 'function' ? update(options.description) : update; },
    showSnackbar: (...args) => notices.push(args), };
  const render = () => { cursor = 0; view = exports.useShiftDescriptionTemplate(options); effects.splice(0).forEach(run => run()); return view; };
  const settle = async () => { for (let i = 0; i < 6; i++) { render(); await Promise.resolve(); } return render(); };
  render();
  return { options, loads, saves, deletes, notices, render, settle, get view() { return view; }, switchSession() { generation++; }, switchServer() { baseURL = 'https://other.invalid'; } };
}

test('fresh empty form auto-applies the exact pharmacy-role template once', async () => {
  const h = fixture(); assert.deepEqual(h.loads[0].args, [4, 'PHARMACIST']);
  h.loads[0].resolve([row(11, 'Saved instructions')]); await h.settle();
  assert.equal(h.options.description, 'Saved instructions');
  assert.equal(h.view.descriptionTemplate.id, 11);
});

test('a late load must not refill a description deliberately typed and cleared', async () => {
  const h = fixture(); h.options.description = 'My manual text'; h.render();
  h.options.description = ''; h.render(); h.loads[0].resolve([row(11, 'Old template')]); await h.settle();
  assert.equal(h.options.description, ''); assert.equal(h.view.descriptionTemplate.id, 11);
  h.view.handleUseDescriptionTemplate(); assert.equal(h.options.description, 'Old template');
});

test('editing, manual description and copy/private-draft suppression retain their contents', async () => {
  for (const options of [{ description: 'Manual' }, { editingShiftId: '17' }, {}]) {
    const h = fixture(options);
    if (!options.description && !options.editingShiftId) h.view.setDescriptionTemplateAutoAppliedKey('4:PHARMACIST');
    h.loads[0].resolve([row(11, 'Old template')]); await h.settle();
    assert.equal(h.options.description, options.description ?? '');
  }
});

test('retry invalidates an earlier load; network, permission and session failures are distinct', async () => {
  const h = fixture({ description: 'Keep this' });
  await h.settle(); h.view.retryDescriptionTemplate(); await h.settle();
  assert.equal(h.loads.length, 2);
  h.loads[0].resolve([row(11, 'Stale')]); h.loads[1].reject({ status: 403 }); await h.settle();
  assert.equal(h.view.descriptionTemplate, null); assert.match(h.view.descriptionTemplateError, /access/);
  h.view.retryDescriptionTemplate(); await h.settle(); h.loads[2].reject({ response: { status: 401 } }); await h.settle();
  assert.match(h.view.descriptionTemplateError, /session has expired/);
  h.view.retryDescriptionTemplate(); await h.settle(); h.loads[3].reject(Error('offline')); await h.settle();
  assert.match(h.view.descriptionTemplateError, /Could not load/);
  h.view.retryDescriptionTemplate(); await h.settle(); h.loads[4].resolve([]); await h.settle();
  assert.equal(h.view.descriptionTemplateError, ''); assert.equal(h.view.descriptionTemplateLoading, false);
  assert.equal(h.options.description, 'Keep this');
});

test('a stale same-scope confirmation or use action cannot act after template replacement', async () => {
  const h = fixture({ description: 'Current draft' }); h.loads[0].resolve([row(11, 'Original')]); await h.settle();
  const old = h.view;
  const save = h.view.handleSaveDescriptionTemplate();
  h.view.handleSaveDescriptionTemplate(); assert.equal(h.saves.length, 1);
  h.saves[0].resolve(row(11, 'Replacement')); await save; await h.settle();
  old.handleUseDescriptionTemplate(); const staleDeletion = old.handleDeleteDescriptionTemplate(11);
  assert.equal(h.options.description, 'Current draft'); assert.equal(h.deletes.length, 0); await staleDeletion;
  h.view.handleUseDescriptionTemplate(); assert.equal(h.options.description, 'Replacement');
  const deletion = h.view.handleDeleteDescriptionTemplate(11);
  h.view.handleDeleteDescriptionTemplate(11); assert.equal(h.deletes.length, 1);
  h.deletes[0].resolve(); await deletion; await h.settle();
  assert.equal(h.view.descriptionTemplate, null); assert.equal(h.options.description, 'Replacement');
});

test('scope and session changes discard late data and callbacks', async () => {
  const h = fixture(); const first = h.view; h.options.pharmacyId = 8; h.options.roleNeeded = 'ASSISTANT'; h.render();
  h.loads[0].resolve([row(11, 'Wrong pharmacy')]); h.loads[1].resolve([row(22, 'Correct pharmacy')]); await h.settle();
  assert.equal(h.options.description, 'Correct pharmacy'); assert.equal(h.view.descriptionTemplate.id, 22);
  first.handleUseDescriptionTemplate(); await first.handleDeleteDescriptionTemplate(11); assert.equal(h.deletes.length, 0);
  const old = h.view; h.switchSession(); old.handleUseDescriptionTemplate(); await old.handleSaveDescriptionTemplate(); assert.equal(h.saves.length, 0);
  h.options.scopeKey = 'account-b:owner'; h.options.description = ''; await h.settle();
  h.loads[2].resolve([row(33, 'New account')]); await h.settle();
  assert.equal(h.options.description, 'New account'); assert.equal(h.view.descriptionTemplate.id, 33);
});

test('a backend-origin change cannot let an old callback act before the next render', async () => {
  const h = fixture({ description: 'Current draft' }); h.loads[0].resolve([row(11, 'Original')]); await h.settle();
  h.switchServer(); h.view.handleUseDescriptionTemplate(); const staleSave = h.view.handleSaveDescriptionTemplate();
  assert.equal(h.options.description, 'Current draft'); assert.equal(h.saves.length, 0); await staleSave;
});

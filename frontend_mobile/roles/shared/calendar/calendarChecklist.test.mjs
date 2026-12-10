import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('./calendarModel.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
const exports = {};
runInNewContext(outputText, {
  exports,
  require: (name) => {
    assert.equal(name, 'date-fns');
    return { isValid: () => true };
  },
});

test('checklist items map from the raw feed shape with per-requester done state', () => {
  const rows = JSON.parse(JSON.stringify(exports.mapNoteChecklistItems({
    checklist_items: [
      { id: 501, label: 'Count safe', ordering: 0, done: true, completed_by: ['Planner Worker'] },
      { id: 502, label: 'Sign register', ordering: 1, done: false, completed_by: [] },
    ],
  })));
  assert.deepEqual(rows, [
    { id: 501, label: 'Count safe', done: true, completedBy: ['Planner Worker'] },
    { id: 502, label: 'Sign register', done: false, completedBy: [] },
  ]);
});

test('checklist mapping tolerates missing and camelCase payload', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(exports.mapNoteChecklistItems({}))), []);
  assert.deepEqual(JSON.parse(JSON.stringify(exports.mapNoteChecklistItems(null))), []);
  assert.deepEqual(
    JSON.parse(JSON.stringify(exports.mapNoteChecklistItems({ checklistItems: [{ id: '7', label: 'Restock', done: 1, completedBy: ['A'] }] }))),
    [{ id: 7, label: 'Restock', done: true, completedBy: ['A'] }],
  );
});

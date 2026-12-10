import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('./adminHomeMetrics.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(compiled, { exports });
const { adminShiftCounts, adminPillBalance } = exports;
const plain = (result) => JSON.parse(JSON.stringify(result));

test('incomplete shift summary does not borrow historical confirmations or invent zero', () => {
  assert.deepEqual(plain(adminShiftCounts({ shift_summary: { confirmed_count: 29 } })), { open: null, upcoming: null });
  assert.deepEqual(plain(adminShiftCounts()), { open: null, upcoming: null });
});

test('real zeros and known partial values stay distinguishable from missing data', () => {
  assert.deepEqual(plain(adminShiftCounts({ shift_summary: { open_count: 0, upcoming_confirmed_count: 0, confirmed_count: 29 } })), { open: 0, upcoming: 0 });
  assert.deepEqual(plain(adminShiftCounts({ shift_summary: { open_count: 7, upcoming_confirmed_count: '0' } })), { open: 7, upcoming: null });
  assert.deepEqual(plain(adminShiftCounts({ shift_summary: { open_count: -1, upcoming_confirmed_count: 1.5 } })), { open: null, upcoming: null });
});

test('personal pill balance and cost are independent, including explicit zero', () => {
  assert.deepEqual(plain(adminPillBalance({})), { balance: null, cost: null });
  assert.deepEqual(plain(adminPillBalance({ balance: 0, shift_post_cost: 0 })), { balance: 0, cost: 0 });
  assert.deepEqual(plain(adminPillBalance({ balance: 4, shift_post_cost: '5' })), { balance: 4, cost: null });
  assert.deepEqual(plain(adminPillBalance({ balance: -2, shift_post_cost: -1 })), { balance: -2, cost: null });
});

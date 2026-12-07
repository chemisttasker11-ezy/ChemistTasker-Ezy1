import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function loadModule(path, modules = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require(packageName) {
      assert.ok(Object.hasOwn(modules, packageName), packageName);
      return modules[packageName];
    },
  });
  return exports;
}
const { ADMIN_LEVEL_LABELS } = loadModule('../../../shared-core/src/constants/roles.ts');
const { adminAssignmentLabel } = loadModule('./roleLabels.ts', {
  '@chemisttasker/shared-core': { ADMIN_LEVEL_LABELS },
});

test('admin labels use the shared canonical names for levels and never rewrite an assignment', () => {
  for (const [key, label] of Object.entries(ADMIN_LEVEL_LABELS)) assert.equal(adminAssignmentLabel(key), label);
  const assignment = Object.freeze({ id: 6, pharmacy_id: 44, admin_level: ' Roster_Manager ' });
  assert.equal(adminAssignmentLabel(assignment.admin_level), 'Roster Manager');
  assert.equal(assignment.admin_level, ' Roster_Manager ');
});

test('unmapped presentation inputs read neutral and never become an invented authority', () => {
  for (const value of [undefined, null, 0, {}, 'FUTURE_ADMIN_LEVEL', '__proto__', 'constructor', '']) {
    assert.equal(adminAssignmentLabel(value), 'Admin');
    assert.equal(adminAssignmentLabel(value, 'Admin assignment'), 'Admin assignment');
  }
});

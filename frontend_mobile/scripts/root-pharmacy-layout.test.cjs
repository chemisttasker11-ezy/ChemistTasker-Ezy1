const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// Root /attendance/reviews and /manager/roster must get the same workspace props as the role's persona layout.
function load() {
  const file = path.join(__dirname, '../components/shell/RootPharmacyLayout.tsx');
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const persona = ts.transpileModule(
    fs.readFileSync(path.join(__dirname, '../utils/mobilePersona.ts'), 'utf8').match(/export function getRoleHome[\s\S]*?\r?\n}\r?\n/)[0],
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText;
  const personaModule = { exports: {} };
  new Function('module', 'exports', persona)(personaModule, personaModule.exports);
  const mod = { exports: {} };
  const stub = id => ({
    react: {}, 'react/jsx-runtime': { jsx: () => null }, 'expo-router': { Stack: 'Stack' },
    '@/context/AuthContext': { useAuth: () => ({}) }, '@/utils/mobilePersona': personaModule.exports,
    './WorkspaceSwitch': { RoleWorkspaceProvider: 'RoleWorkspaceProvider' },
  })[id];
  new Function('module', 'exports', 'require', outputText)(mod, mod.exports, stub);
  return mod.exports;
}

test('root pharmacy layout mirrors each persona layout workspace', () => {
  const { rootWorkspaceFor } = load();
  assert.deepEqual(rootWorkspaceFor('OWNER'), { personaRole: 'OWNER', scopeRole: 'OWNER' });
  assert.deepEqual(rootWorkspaceFor('PHARMACIST'), { personaRole: 'PHARMACIST', scopeRole: 'PHARMACIST' });
  assert.deepEqual(rootWorkspaceFor('OTHER_STAFF'), { personaRole: 'OTHER_STAFF', scopeRole: 'OTHER_STAFF' });
  assert.deepEqual(rootWorkspaceFor('ORG_ADMIN'), { personaRole: 'ORG_ADMIN', scopeRole: 'ORGANIZATION', allOrganizationPharmacies: true });
  assert.deepEqual(rootWorkspaceFor('EXPLORER'), { personaRole: 'EXPLORER' });
  assert.deepEqual(rootWorkspaceFor(''), { personaRole: '' });
});

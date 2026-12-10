// The colour scheme is read once from the secure store when tokens load; anything but a stored 'dark' means light.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const file = path.join(__dirname, '..', 'constants', 'tokens.ts');
const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});

function loadTokens(secureStore) {
  const sandbox = { module: { exports: {} } };
  sandbox.exports = sandbox.module.exports;
  sandbox.require = (name) => {
    if (name === 'react-native') return { Platform: { OS: 'ios' } };
    if (name === 'expo-secure-store') return secureStore();
    throw Error('Unmocked ' + name);
  };
  vm.runInNewContext(outputText, sandbox, { filename: file });
  return sandbox.module.exports;
}

const store = (value) => () => ({ getItem: (key) => (key === 'ct-theme-mode' ? value : null) });

test("a stored 'dark' selects the dark palette", () => {
  const t = loadTokens(store('dark'));
  assert.equal(t.colorScheme, 'dark');
  assert.equal(t.isDark, true);
  assert.equal(t.colors, t.tokens.dark);
  assert.equal(t.status, t.tokens.dark.status);
  assert.equal(t.themed('#111111', '#222222'), '#222222');
});

for (const [name, secureStore] of [
  ['missing', store(null)],
  ['light', store('light')],
  ['garbage', store('DARK ')],
  ['a throwing read', () => ({ getItem: () => { throw Error('keychain locked'); } })],
  ['an unavailable module', () => { throw Error('no native module'); }],
]) {
  test(`${name} => the light palette`, () => {
    const t = loadTokens(secureStore);
    assert.equal(t.colorScheme, 'light');
    assert.equal(t.colors, t.tokens.light);
    assert.equal(t.themed('#111111', '#222222'), '#111111');
  });
}

test('saving writes the scheme under the key that is read', () => {
  const writes = [];
  const t = loadTokens(() => ({ getItem: () => null, setItem: (...args) => writes.push(args), AFTER_FIRST_UNLOCK: 'afu' }));
  t.saveColorScheme('dark');
  assert.deepEqual(JSON.parse(JSON.stringify(writes)), [['ct-theme-mode', 'dark', { keychainAccessible: 'afu' }]]);
});

test('the dark palette has every key the light palette has', () => {
  const { tokens } = loadTokens(store(null));
  const shape = (value) => (value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, shape(value[key])])) : typeof value);
  assert.deepEqual(shape(tokens.dark), shape(tokens.light));
});

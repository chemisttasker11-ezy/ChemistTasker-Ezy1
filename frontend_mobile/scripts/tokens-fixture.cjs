// The real design tokens for test harnesses. Node has no expo-secure-store, so the scheme reads as light.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const file = path.join(__dirname, '..', 'constants', 'tokens.ts');
const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const sandbox = { module: { exports: {} } };
sandbox.exports = sandbox.module.exports;
sandbox.require = (name) => {
  if (name === 'react-native') return { Platform: { OS: 'ios' } };
  throw Error('Unmocked tokens dependency ' + name);
};
vm.runInNewContext(outputText, sandbox, { filename: file });

module.exports = sandbox.module.exports;

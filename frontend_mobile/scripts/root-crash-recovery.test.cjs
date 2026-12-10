const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const appRoot = path.join(__dirname, '..');
const layout = fs.readFileSync(path.join(appRoot, 'app/_layout.tsx'), 'utf8');
const parsed = ts.createSourceFile('_layout.tsx', layout, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const boundary = parsed.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ErrorBoundary');
const styles = parsed.statements.find(node => ts.isVariableStatement(node)
  && node.declarationList.declarations[0]?.name.getText(parsed) === 'crashRecoveryStyles');
assert.ok(boundary && styles, 'Execute the actual top-level crash boundary and its layout');

function mount(openURL = async () => {}) {
  const calls = [];
  const jsx = (type, props) => ({ type, props });
  const Component = class {
    constructor(props) { this.props = props; }
    setState(update) { this.state = { ...this.state, ...update }; }
  };
  const exports = {};
  const tokens = {
    colors: { pageBg: 'page', surfaceBg: 'surface', border: 'border', textPrimary: 'text', textSecondary: 'muted', primary: 'violet' },
    font: { outfit: { medium: 'Outfit' }, inter: { regular: 'Inter', semiBold: 'Inter Bold' } },
    radius: { card: 20, control: 10 }, space: { xl: 24, lg: 16, sm: 8 }, touch: { min: 44 }, isDark: false,
  };
  const supportAddress = parsed.statements.find(node => ts.isVariableStatement(node)
    && node.declarationList.declarations[0]?.name.getText(parsed) === 'crashSupportEmail');
  const code = ts.transpileModule(
    [supportAddress?.getText(parsed) ?? '', boundary.getText(parsed), styles.getText(parsed), 'exports.ErrorBoundary = ErrorBoundary;'].join('\n'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText;
  vm.runInNewContext(code, {
    ...tokens, exports, React: { Component }, require: id => {
      assert.equal(id, 'react/jsx-runtime');
      return { jsx, jsxs: jsx };
    },
    SafeAreaProvider: 'SafeAreaProvider', SafeAreaView: 'SafeAreaView', StatusBar: 'StatusBar',
    View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView',
    StyleSheet: { create: value => value },
    Linking: { openURL: async url => { calls.push(url); return openURL(url); } },
  });
  const children = { type: 'ExistingApp' };
  return { instance: new exports.ErrorBoundary({ children }), Boundary: exports.ErrorBoundary, calls, children };
}

function nodes(tree, result = []) {
  if (Array.isArray(tree)) tree.forEach(child => nodes(child, result));
  else if (tree && typeof tree === 'object') {
    result.push(tree);
    nodes(tree.props?.children, result);
  }
  return result;
}
const actions = instance => nodes(instance.render()).filter(node => node.type === 'Pressable');

test('healthy screen does not render a fallback or hand off to another app', () => {
  const { instance, calls, children } = mount();
  assert.equal(instance.render(), children);
  assert.deepEqual(calls, []);
});

test('a crashed root keeps retry primary and offers intentional support via the public address', async () => {
  const { instance, Boundary, calls, children } = mount();
  instance.setState(Boundary.getDerivedStateFromError(new Error('synthetic private detail')));
  const [retry, support] = actions(instance);
  assert.equal(retry?.props.accessibilityLabel, 'Try opening the app again');
  assert.equal(support?.props.accessibilityLabel, 'Email ChemistTasker support');
  assert.equal(support.props.accessibilityRole, 'button');
  assert.equal(nodes(instance.render()).find(node => node.props?.selectable)?.props.children, 'info@chemisttasker.com');
  assert.equal(JSON.stringify(instance.render()).includes('synthetic private detail'), false);
  assert.deepEqual(calls, [], 'opening the crash screen must not launch email');
  await support.props.onPress();
  const publicContact = fs.readFileSync(path.join(appRoot, '../frontend_web/landing_next/migrated/components/PublicContactFormSection.tsx'), 'utf8');
  assert.ok(publicContact.includes(`href="${calls[0]}"`));
  assert.deepEqual(calls, ['mailto:info@chemisttasker.com'], 'use no query, account details, exception or draft data');
  assert.equal(actions(instance).length, 2, 'email never replaces the crash recovery screen');
  retry.props.onPress();
  assert.equal(instance.render(), children);
  assert.equal(calls.length, 1);
});

test('no mail app leaves a selectable support address and still allows a clean retry', async () => {
  const { instance, Boundary, calls, children } = mount(async () => { throw Error('synthetic no mail handler'); });
  instance.setState(Boundary.getDerivedStateFromError());
  await actions(instance)[1].props.onPress();
  const feedback = nodes(instance.render()).find(node => node.props?.accessibilityRole === 'alert');
  assert.ok(feedback);
  assert.match(feedback.props.children, /couldn’t open an email app/i);
  assert.equal(nodes(instance.render()).find(node => node.props?.selectable)?.props.children, 'info@chemisttasker.com');
  assert.equal(JSON.stringify(instance.render()).includes('synthetic no mail handler'), false);
  assert.equal(calls.length, 1);
  actions(instance)[0].props.onPress();
  assert.equal(instance.render(), children);
  instance.setState(Boundary.getDerivedStateFromError());
  assert.equal(nodes(instance.render()).some(node => node.props?.accessibilityRole === 'alert'), false);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require(fs.existsSync(path.resolve(__dirname, '../node_modules/typescript')) ? path.resolve(__dirname, '../node_modules/typescript') : path.resolve(__dirname, '../node_modules/typescript'));
function render(file, user, isLoading, allowNavigation = true) {
  const exports = {}; const redirects = []; const effects = []; const guardCalls = [];
  const jsx = (type, props) => ({ type, props });
  const mocks = {
    'react/jsx-runtime': { jsx, jsxs: jsx }, react: { useEffect: fn => effects.push(fn) },
    'react-native': { View: 'View', ScrollView: 'ScrollView', StyleSheet: { create: x => x } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/ui/ContentState': { ContentState: 'ContentState' },
    '@/constants/tokens': { colors: { pageBg: 'white' }, space: { xl: 24 } },
    '@/roles/shared/forms/UnsavedChangesRegistryProvider': {
      useGuardedNavigation: () => navigate => { guardCalls.push(true); if (allowNavigation) navigate(); },
    }, '@/components/ui/BrandLoader': { BrandLoader: 'BrandLoader' },
    'expo-router': { Redirect: 'Redirect', useRouter: () => ({ replace: path => redirects.push(path) }) },
    '@chemisttasker/shared-core': { hasOrganizationAccess: user => !!user?.organization },
    '../context/AuthContext': { useAuth: () => ({ user, isLoading }) },
    '../../context/AuthContext': { useAuth: () => ({ user, isLoading }) },
  };
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(code, { exports, require: id => { if (!(id in mocks)) throw Error(id); return mocks[id]; } });
  const tree = exports.default(); effects.forEach(fn => fn());
  return { tree, redirects, guardCalls };
}
test('not-found shows session restoration without a redirect or recovery action', () => {
  const { tree, redirects, guardCalls } = render('app/+not-found.tsx', null, true);
  assert.equal(tree.type, 'SafeAreaView');
  const body = tree.props.children;
  assert.equal(body.type, 'ScrollView');
  assert.equal(body.props.contentContainerStyle.justifyContent, 'center');
  const state = body.props.children;
  assert.equal(state.type, 'ContentState');
  assert.equal(state.props.kind, 'loading');
  assert.equal(state.props.title, 'Restoring session');
  assert.equal(state.props.onAction, undefined);
  assert.deepEqual(redirects, []);
  assert.deepEqual(guardCalls, []);
});
test('pharmacist auth restoration renders an accessible centered loader without redirecting', () => {
  const { tree, redirects } = render('roles/pharmacist/index.tsx', null, true);
  assert.equal(tree.type, 'View');
  assert.equal(tree.props.style.justifyContent, 'center');
  assert.equal(tree.props.style.alignItems, 'center');
  assert.equal(tree.props.children.type, 'BrandLoader');
  assert.equal(tree.props.children.props.accessibilityLabel, 'Loading workspace');
  assert.deepEqual(redirects, []);
});
test('not-found offers guarded return to the canonical home entry instead of silently redirecting', () => {
  for (const [user, label] of [[null, 'Return to home'], [{ role: 'OWNER' }, 'Return to my workspace'], [{ role: 'PHARMACIST', organization: true }, 'Return to my workspace']]) {
    const { tree, redirects, guardCalls } = render('app/+not-found.tsx', user, false);
    const state = tree.props.children.props.children;
    assert.equal(state.type, 'ContentState');
    assert.equal(state.props.kind, 'error');
    assert.equal(state.props.actionLabel, label);
    assert.deepEqual(redirects, []);
    state.props.onAction();
    assert.deepEqual(guardCalls, [true]);
    assert.deepEqual(redirects, ['/']);
  }
  const blocked = render('app/+not-found.tsx', { role: 'OWNER' }, false, false);
  blocked.tree.props.children.props.children.props.onAction();
  assert.deepEqual(blocked.guardCalls, [true]);
  assert.deepEqual(blocked.redirects, []);
});
test('pharmacist index retains rendered redirect and effect guards', () => {
  for (const [user, expected] of [[null, ['/login']], [{role:'OWNER'}, ['/']], [{role:'PHARMACIST'}, []]]) {
    const { tree, redirects } = render('roles/pharmacist/index.tsx', user, false);
    assert.equal(tree.type, 'Redirect'); assert.equal(tree.props.href, '/pharmacist/dashboard');
    assert.deepEqual(redirects, expected);
  }
});

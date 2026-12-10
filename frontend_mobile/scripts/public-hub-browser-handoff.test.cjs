const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const element = (type, props, key) => ({ type, props: { ...props, key } });
function find(node, predicate, rows = []) {
  if (Array.isArray(node)) node.forEach(child => find(child, predicate, rows));
  else if (node && typeof node === 'object') {
    if (predicate(node)) rows.push(node);
    find(node.props?.children, predicate, rows);
  }
  return rows;
}
function load(file, imports = {}, globals = {}) {
  const module = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(js, { module, exports: module.exports, URL, URLSearchParams, console,
    process: { env: { EXPO_PUBLIC_WEB_URL: 'https://qa.example.test/ignored?token=never' } },
    require(name) { assert.ok(name in imports, `Unexpected import ${name} in ${file}`); return imports[name]; }, ...globals });
  return module.exports;
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function environment(overrides = {}) {
  let cursor = 0, generation = 1, user = { id: 9 }, props = {}, tree, stateWrites = 0;
  const hooks = [], effects = [], cleanups = {}, calls = [], navigation = [];
  const react = {
    useState(initial) { const i = cursor++; if (!(i in hooks)) hooks[i] = initial;
      return [hooks[i], value => { stateWrites++; hooks[i] = typeof value === 'function' ? value(hooks[i]) : value; }]; },
    useRef(initial) { const i = cursor++; return hooks[i] || (hooks[i] = { current: initial }); },
    useCallback(fn, deps) { const i = cursor++, old = hooks[i];
      if (!old || deps.some((value, j) => value !== old.deps[j])) hooks[i] = { value: fn, deps };
      return hooks[i].value; },
    useEffect(fn, deps) { const i = cursor++, old = hooks[i];
      if (!old || deps.some((value, j) => value !== old.deps[j])) {
        hooks[i] = { deps }; effects.push(() => { cleanups[i]?.(); cleanups[i] = fn(); });
      } },
  };
  react.useLayoutEffect = react.useEffect;
  react.default = react;
  const native = { StyleSheet: { create: value => value }, View: 'View', ScrollView: 'ScrollView',
    Linking: { openURL: async url => { calls.push(url); await overrides.open?.(url, calls.length); } } };
  const routingFile = 'features/explore/publicHubRoutes.ts';
  const routes = fs.existsSync(path.join(root, routingFile)) ? load(routingFile) : {};
  const links = load('features/explore/webLinks.ts', {
    'react-native': native, 'expo-web-browser': { openBrowserAsync() { throw new Error('Must use the normal phone browser'); } },
    './publicHubRoutes': routes,
  });
  const router = { back: () => navigation.push('back'), canGoBack: () => overrides.canGoBack ?? false,
    replace: value => navigation.push(value), push: value => navigation.push(value) };
  const imports = {
    react, 'react/jsx-runtime': { jsx: element, jsxs: element }, 'react-native': native,
    'expo-router': { useRouter: () => router, useLocalSearchParams: () => overrides.params || {} },
    'react-native-paper': { Button: 'Button', Text: 'Text', Card: Object.assign(function Card() {}, { Content: 'CardContent' }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    './webLinks': links, '@/features/explore/webLinks': links,
    '@/context/AuthContext': { useAuth: () => ({ user }) },
    '@/utils/authSession': { getSessionGeneration: () => generation },
    '@/constants/tokens': { colors: { status: { red: { fg: 'red' }, amber: { fg: 'amber', bg: 'amberbg' } } }, space: {}, radius: {}, touch: {} },
  };
  const component = load('features/explore/PublicHubBrowserHandoff.tsx', imports).default;
  const h = {
    calls, navigation, imports, links, routes,
    render(next = props) { props = next; cursor = 0; tree = component(props);
      for (const effect of effects.splice(0)) effect(); return tree; },
    open() { return find(tree, row => row.type === 'Button' && row.props.icon === 'open-in-new')[0]; },
    texts() { return find(tree, row => row.type === 'Text').map(row => row.props.children).join('\n'); },
    unmount() { Object.values(cleanups).forEach(fn => fn?.()); },
    switchAccount() { generation++; user = { id: user.id + 1 }; },
    writes: () => stateWrites,
  };
  return h;
}

test('real handoff launches the normal browser once and acknowledges success without credentials', async () => {
  const gate = deferred();
  const h = environment({ open: () => gate.promise });
  h.render({ hub: 'pharmacist', postId: '42' }); h.render();
  assert.deepEqual(h.calls, ['https://qa.example.test/hubs/posts/42']);
  assert.equal(h.open().props.disabled, true);
  await h.open().props.onPress();
  assert.equal(h.calls.length, 1, 'rapid repeated tap cannot launch twice');
  gate.resolve(); await flush(); h.render();
  assert.equal(h.open().props.disabled, false);
  assert.match(h.texts(), /opened in your browser/i);
  assert.match(h.texts(), /sign in there/i);
  assert.doesNotMatch(h.calls[0], /token|refresh|access|AUTH|9/);
});

test('rejected browser launch retains its target and offers a working retry', async () => {
  const h = environment({ open: async (_, count) => { if (count === 1) throw new Error('private native details'); } });
  h.render({ hub: 'intern' }); await flush(); h.render();
  assert.match(h.texts(), /could not be opened/i);
  assert.doesNotMatch(h.texts(), /private native details/);
  await h.open().props.onPress(); await flush(); h.render();
  assert.deepEqual(h.calls, ['https://qa.example.test/hubs/intern', 'https://qa.example.test/hubs/intern']);
  assert.doesNotMatch(h.texts(), /could not be opened/i);
  assert.match(h.texts(), /opened in your browser/i);
});

test('invalid route inputs fail closed before native Linking, including invalid hub with valid post', async () => {
  for (const props of [{ hub: ['public'] }, { hub: '../admin' }, { postId: '' }, { postId: '1?token=secret' },
    { postId: '9007199254740992' }, { hub: 'pharmacy', postId: '3' }]) {
    const h = environment(); h.render(props); await flush(); h.render();
    assert.equal(h.calls.length, 0, JSON.stringify(props));
    assert.match(h.texts(), /could not be opened|invalid/i);
  }
});

test('changing the destination launches the new target and fences a delayed previous failure', async () => {
  const gate = deferred();
  const h = environment({ open: (_, count) => count === 1 ? gate.promise : Promise.resolve() });
  h.render({ hub: 'public' });
  h.render({ hub: 'owner' }); await flush(); h.render();
  assert.deepEqual(h.calls, ['https://qa.example.test/hubs/public', 'https://qa.example.test/hubs/owner']);
  gate.reject(new Error('old request')); await flush(); h.render();
  assert.doesNotMatch(h.texts(), /could not be opened/i);
  assert.match(h.texts(), /opened in your browser/i);
});

test('old-account callbacks and delayed results cannot launch or change the new account state', async () => {
  const gate = deferred();
  const h = environment({ open: () => gate.promise });
  h.render({ hub: 'public' }); h.render();
  const staleOpen = h.open().props.onPress;
  h.switchAccount();
  const writes = h.writes();
  gate.reject(new Error('old session')); await flush();
  assert.equal(h.writes(), writes, 'async error and completion are fenced before React cleanup');
  await staleOpen(); await flush();
  assert.equal(h.calls.length, 1, 'old account callback cannot reopen the browser');
});

test('unmounted handoff ignores stale launch controls and pending results', async () => {
  const gate = deferred();
  const h = environment({ open: () => gate.promise });
  h.render(); h.render(); const staleOpen = h.open().props.onPress;
  h.unmount(); const writes = h.writes();
  gate.resolve(); await flush(); await staleOpen(); await flush();
  assert.equal(h.writes(), writes);
  assert.equal(h.calls.length, 1);
});

test('Back to app returns to the prior page or Explore and honors an internal hub return', () => {
  for (const canGoBack of [false, true]) {
    const h = environment({ canGoBack });
    const tree = h.render();
    find(tree, row => row.type === 'Button' && row.props.children === 'Back to app')[0].props.onPress();
    assert.deepEqual(h.navigation, [canGoBack ? 'back' : '/explore']);
  }
  let returns = 0;
  const h = environment(); const tree = h.render({ onBack: () => returns++ });
  find(tree, row => row.type === 'Button' && row.props.children === 'Back to app')[0].props.onPress();
  assert.equal(returns, 1); assert.deepEqual(h.navigation, []);
});

test('index, direct hub and direct post launch routes delegate to the same tested handoff', () => {
  for (const [file, params, expected] of [
    ['app/explore/hubs/index.tsx', {}, {}],
    ['app/explore/hubs/[hub].tsx', { hub: 'owner' }, { hub: 'owner' }],
    ['app/explore/hubs/post/[id].tsx', { id: '42' }, { postId: '42' }],
  ]) {
    const component = load(file, { react: {}, 'react/jsx-runtime': { jsx: element, jsxs: element },
      'expo-router': { useLocalSearchParams: () => params },
      '@/features/explore/PublicHubBrowserHandoff': { __esModule: true, default: 'BrowserHandoff' } }).default;
    const tree = component(); assert.equal(tree.type, 'BrowserHandoff');
    for (const [key, value] of Object.entries(expected)) assert.equal(tree.props[key], value);
  }
});

test('Explore enters the tested recoverable handoff rather than an unscoped browser callback', () => {
  const h = environment();
  const component = load('app/explore/index.tsx', h.imports).default;
  const tree = component();
  find(tree, row => row.props?.accessibilityLabel === 'Community hubs')[0].props.onPress();
  assert.deepEqual(h.navigation, ['/explore/hubs']);
  assert.deepEqual(h.calls, []);
});

test('dashboard routes public hubs to the handoff while preserving pharmacy, organization and team feeds', () => {
  const file = 'roles/shared/hub/HubScreen.tsx';
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let render;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'renderSpaceDetail') render = node.initializer;
    ts.forEachChild(node, visit);
  }
  visit(source); assert.ok(render);
  const js = ts.transpileModule(`const render = ${render.getText(source)}; exports.render = render;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText;
  for (const type of ['platform', 'pharmacy', 'organization', 'group', 'orgGroup']) {
    const scope = { type, id: type === 'platform' ? 'owner' : 4 };
    const context = { exports: {}, selection: scope, selectedPharmacy: null, selectedOrganization: null,
      selectedGroup: null, selectedOrgGroup: null, selectedChemistTaskerHub: null,
      defaultPharmacyCover: '', defaultOrgCover: '', defaultPlatformCover: '', targetPostId: 42,
      PublicHubBrowserHandoff: 'BrowserHandoff', SafeAreaView: 'SafeAreaView', HubFeed: 'HubFeed', styles: {},
      setSelection() {}, clearDeepLinkParams() {}, require: () => ({ jsx: element, jsxs: element }) };
    vm.runInNewContext(js, context); const tree = context.exports.render();
    if (type === 'platform') { assert.equal(tree.type, 'BrowserHandoff'); assert.equal(tree.props.postId, 42); }
    else { const feed = find(tree, node => node.type === 'HubFeed')[0]; assert.ok(feed);
      assert.deepEqual(JSON.parse(JSON.stringify(feed.props.scope)), scope);
      assert.equal(find(tree, node => node.type === 'BrowserHandoff').length, 0); }
  }
});

test('all actual public hub routes fence the previous account after browser launch and retry under the next session', async () => {
  for (const [file, params, destination] of [
    ['app/explore/hubs/index.tsx', {}, '/hubs'],
    ['app/explore/hubs/[hub].tsx', { hub: 'owner' }, '/hubs/owner'],
    ['app/explore/hubs/post/[id].tsx', { id: '42' }, '/hubs/posts/42'],
  ]) {
    const pending = deferred();
    const h = environment({ params, open: (_, count) => count === 1 ? pending.promise : Promise.resolve() });
    const wrapper = load(file, {
      ...h.imports,
      '@/features/explore/PublicHubBrowserHandoff': { __esModule: true, default: 'BrowserHandoff' },
    }).default;
    const route = wrapper();
    assert.equal(route.type, 'BrowserHandoff');
    h.render(route.props); h.render();
    const previousOpen = h.open().props.onPress;
    assert.deepEqual(h.calls, [`https://qa.example.test${destination}`]);
    h.switchAccount();
    const writes = h.writes();
    pending.reject(new Error('previous account'));
    await flush();
    await previousOpen();
    assert.equal(h.writes(), writes, file);
    assert.equal(h.calls.length, 1, file);
    h.render(); await flush(); h.render();
    assert.doesNotMatch(h.texts(), /could not be opened|previous account/i, file);
    const beforeRetry = h.calls.length;
    await h.open().props.onPress(); await flush();
    assert.equal(h.calls.length, beforeRetry + 1, file);
    assert.ok(h.calls.every(url => url === `https://qa.example.test${destination}`), file);
  }
});

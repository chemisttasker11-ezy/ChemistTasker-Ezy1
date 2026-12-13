const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Android system Back in the persona shell (PersonaShell TabsBar / StackBar), driven through a stubbed BackHandler.

function transpile(file) {
  const src = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
  return ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
}

function run(js, require) {
  const exp = {};
  vm.runInNewContext(js, { exports: exp, module: { exports: exp }, require, Date });
  return exp;
}

function harness({ shell = {}, registry = null, router = {}, segments = ['admin'] } = {}) {
  const listeners = [];
  const log = [];
  const React = {
    useMemo: (fn) => fn(),
    useRef: (current) => ({ current }),
    useEffect: (fn) => { fn(); },
    Children: { toArray: (c) => (Array.isArray(c) ? c.flat(Infinity) : c != null ? [c] : []).filter(Boolean) },
    isValidElement: () => false,
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
  };
  const rn = {
    BackHandler: {
      addEventListener: (_event, cb) => {
        listeners.push(cb);
        return { remove: () => listeners.splice(listeners.indexOf(cb), 1) };
      },
      exitApp: () => log.push('exit'),
    },
    ToastAndroid: { SHORT: 0, show: (message) => log.push(`toast:${message}`) },
    StyleSheet: { create: (x) => x },
    View: 'View',
  };
  const shellContext = run(transpile('components/shell/ShellContext.tsx'), (id) => (id === 'react' ? { createContext: () => ({ Provider: 'Provider' }), useContext: () => null } : {}));
  const confirmExit = run(transpile('components/shell/confirmExitApp.ts'), (id) => (id === 'react-native' ? rn : {}));
  const Tabs = Object.assign(function Tabs() {}, { Screen: 'Tabs.Screen' });
  const Stack = Object.assign(function Stack() {}, { Screen: 'Stack.Screen' });
  const mod = run(transpile('components/shell/PersonaShell.tsx'), (id) => {
    if (id === 'react') return React;
    if (id === 'react-native') return rn;
    if (id === 'expo-router') return { Tabs, Stack, useRouter: () => router, useSegments: () => segments };
    if (id === '@/roles/shared/forms/UnsavedChangesRegistryProvider') return { useUnsavedChangesRegistry: () => registry };
    if (id === '@/constants/tokens') return { colors: { pageBg: '#fff' } };
    if (id === './confirmExitApp') return confirmExit;
    if (id === './ShellContext') return { ...shellContext, useShell: () => shell };
    if (id === './useShellChrome') return { useShellChrome: () => ({}) };
    if (id === './WorkspaceSwitch') return { AdminWorkspaceSwitchProvider: 'Admin', RoleWorkspaceProvider: 'Role' };
    return {};
  });
  // Last listener first, as React Native does.
  const press = () => [...listeners].reverse().some((cb) => cb() === true);
  return { PersonaShell: mod.PersonaShell, Tabs, press, log, listeners };
}

function find(el, predicate) {
  if (!el || typeof el !== 'object') return null;
  if (predicate(el)) return el;
  for (const child of [el.props?.children].flat(Infinity)) {
    const hit = find(child, predicate);
    if (hit) return hit;
  }
  return null;
}

const tabs = [{ name: 'dashboard' }, { name: 'shifts/index' }, { name: 'post-shift' }, { name: 'chat' }];
const baseProps = { titles: {}, fallbackTitle: 'Owner', more: [], account: [], profileRoute: '', notificationsRoute: '', workspace: { kind: 'role' } };

function makeRegistry(log, blocking = false) {
  return {
    isBlocking: () => blocking,
    requestNavigation: (action) => { log.push('asked'); action(); return Promise.resolve(true); },
  };
}

/** Render the Tabs shell focused on `focused`, with the focused screen's navigation stub. */
function renderTabs({ focused, nav = {}, blocking = false, shellTabs = tabs }) {
  const log0 = [];
  const shell = { onBack: () => log0.push('onBack'), navigate: (r) => log0.push(`navigate:${r}`) };
  const registryLog = [];
  const h = harness({ shell, registry: makeRegistry(registryLog, blocking) });
  const vnode = h.PersonaShell({ ...baseProps, tabs: shellTabs, navigate: shell.navigate, onBack: shell.onBack });
  const tabsEl = find(vnode, (el) => el.type === h.Tabs);
  const names = [...new Set([...shellTabs.map((t) => t.name), 'more', focused])];
  const routes = names.map((name) => ({ key: `${name}-key`, name }));
  const focusedKey = `${focused}-key`;
  const navigation = {
    canGoBack: () => false,
    goBack: () => log0.push('goBack'),
    getParent: () => undefined,
    ...nav,
  };
  const bar = tabsEl.props.tabBar({
    state: { routes, index: routes.findIndex((r) => r.key === focusedKey) },
    descriptors: { [focusedKey]: { navigation } },
    navigateToTab: (key) => log0.push(`tab:${key}`),
  });
  bar.type(bar.props);
  return { ...h, tabsEl, log: log0, registryLog, rnLog: h.log };
}

test('Tabs shell keeps real tab history so Back can return where the user came from', () => {
  const { tabsEl } = renderTabs({ focused: 'dashboard' });
  assert.equal(tabsEl.props.backBehavior, 'history');
});

test('inner screen with history: system Back goes back one screen (guarded), not to the layout parent', () => {
  const r = renderTabs({ focused: 'shifts/[id]', nav: { canGoBack: () => true } });
  assert.equal(r.press(), true);
  assert.deepEqual(r.log, ['goBack']);
  assert.deepEqual(r.registryLog, ['asked']);
});

test('inner screen opened cold (deep link, notification): system Back uses the layout parent', () => {
  const r = renderTabs({ focused: 'shifts/[id]' });
  assert.equal(r.press(), true);
  assert.deepEqual(r.log, ['onBack']);
});

test('root tab other than Home: system Back switches to Home through the guard', () => {
  const r = renderTabs({ focused: 'chat', nav: { canGoBack: () => true } });
  assert.equal(r.press(), true);
  assert.deepEqual(r.log, ['tab:dashboard-key']);
  assert.deepEqual(r.registryLog, ['asked']);
});

test('Home with a screen under the shell: system Back returns to it', () => {
  const parentLog = [];
  const parent = { canGoBack: () => true, goBack: () => parentLog.push('parentBack') };
  // Tab history alone must not be used on Home (it would bounce between tabs).
  const r = renderTabs({ focused: 'dashboard', nav: { canGoBack: () => true, getParent: () => parent } });
  assert.equal(r.press(), true);
  assert.deepEqual(parentLog, ['parentBack']);
  assert.deepEqual(r.log, []);
});

test('Home with nothing behind: first Back warns, a quick second Back closes the app', () => {
  const r = renderTabs({ focused: 'dashboard' });
  assert.equal(r.press(), true);
  assert.deepEqual(r.rnLog, ['toast:Press back again to exit']);
  assert.equal(r.press(), true);
  assert.deepEqual(r.rnLog, ['toast:Press back again to exit', 'exit']);
});

test('Home with a dirty form: the unsaved-changes guard asks before the app closes', () => {
  const r = renderTabs({ focused: 'dashboard', blocking: true });
  assert.equal(r.press(), true);
  assert.deepEqual(r.registryLog, ['asked']);
  assert.deepEqual(r.rnLog, ['exit']);
});

test('organization index route counts as Home through the Home tab match', () => {
  const orgTabs = [{ name: 'dashboard', match: ['index'] }, { name: 'shifts/index' }];
  const r = renderTabs({ focused: 'index', shellTabs: orgTabs });
  assert.equal(r.press(), true);
  assert.deepEqual(r.rnLog, ['toast:Press back again to exit']);
  assert.deepEqual(r.log, []);
});

test('an overlay or screen handler added after the shell handles Back first', () => {
  const r = renderTabs({ focused: 'shifts/[id]', nav: { canGoBack: () => true } });
  r.listeners.push(() => true); // e.g. a Paper Dialog or Menu opened later
  assert.equal(r.press(), true);
  assert.deepEqual(r.log, []);
});

/** Render the admin Stack shell at `path` (segments after the persona). */
function renderStack({ path: segs = [], canGoBack = false, blocking = false }) {
  const log0 = [];
  const shell = { onBack: () => log0.push('onBack'), navigate: (r) => log0.push(`navigate:${r}`) };
  const registryLog = [];
  const router = { canGoBack: () => canGoBack, back: () => log0.push('back') };
  const adminTabs = [{ name: 'index' }, { name: 'shifts/index' }, { name: 'chat' }];
  const h = harness({ shell, registry: makeRegistry(registryLog, blocking), router, segments: ['admin', ...segs] });
  const vnode = h.PersonaShell({ ...baseProps, tabs: adminTabs, stack: true, navigate: shell.navigate, onBack: shell.onBack });
  const bar = find(vnode, (el) => typeof el.type === 'function' && el.type.name === 'StackBar');
  bar.type(bar.props);
  return { ...h, log: log0, registryLog, rnLog: h.log };
}

test('admin inner screen with history: system Back pops the real stack instead of replacing with the parent', () => {
  const r = renderStack({ path: ['pharmacies', '1', 'edit'], canGoBack: true });
  assert.equal(r.press(), true);
  assert.deepEqual(r.log, ['back']);
  assert.deepEqual(r.registryLog, ['asked']);
});

test('admin inner screen opened cold: system Back uses the layout parent', () => {
  const r = renderStack({ path: ['pharmacies', '1', 'edit'] });
  assert.equal(r.press(), true);
  assert.deepEqual(r.log, ['onBack']);
});

test('admin root with history: Back is left to the stack and its removal guards', () => {
  const r = renderStack({ path: ['shifts'], canGoBack: true });
  assert.equal(r.press(), false);
});

test('admin root tab opened cold: system Back goes Home', () => {
  const r = renderStack({ path: ['shifts'] });
  assert.equal(r.press(), true);
  assert.deepEqual(r.log, ['navigate:/admin']);
});

test('admin Home with nothing behind: first Back warns instead of closing the app', () => {
  const r = renderStack({ path: [] });
  assert.equal(r.press(), true);
  assert.deepEqual(r.rnLog, ['toast:Press back again to exit']);
});

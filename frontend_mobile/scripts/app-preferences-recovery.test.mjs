import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { load, jsx, createHookScheduler, deferred } = require('./m4-notification-harness.cjs');
const words = node => typeof node === 'string' ? node
  : Array.isArray(node) ? node.map(words).join(' ') : words(node?.props?.children ?? '');

function mount() {
  const engine = createHookScheduler();
  const routes = [], reads = [], responses = [], listeners = new Set();
  const device = { opens: 0, openError: null, prompts: 0 };
  const Screen = load('app/app-preferences.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': {
      Linking: { openSettings: async () => {
        device.opens++; if (device.openError) throw device.openError;
      } },
      AppState: { addEventListener: (_name, fn) => {
        listeners.add(fn); return { remove: () => listeners.delete(fn) };
      } },
      ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: value => value },
    },
    'expo-notifications': {
      getPermissionsAsync: async () => {
        reads.push('permission');
        const next = responses.shift();
        if (next instanceof Error) throw next;
        return next?.promise ?? next;
      },
      requestPermissionsAsync: () => { device.prompts++; },
    },
    'expo-router': { useRouter: () => ({ push: url => routes.push(url) }), useFocusEffect: engine.useFocusEffect },
    'react-native-paper': { Card: { Content: 'Content' }, Button: 'Button', Text: 'Text' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    '@/components/RootPageHeader': { RootPageHeader: 'RootHeader' },
    '@/constants/tokens': { colors: { primary: 'blue', status: { red: { fg: 'red' } } }, radius: {}, space: {}, touch: { min: 44 } },
  }).default;
  const settle = () => engine.settle(Screen);
  const focus = async () => { await settle(); engine.focus(); await engine.flush(); return settle(); };
  const output = tree => tree.filter(n => n.type === 'Text').map(words).join(' ');
  const button = (tree, label) => tree.find(n => n.type === 'Button' && words(n) === label);
  return { device, responses, reads, routes, listeners, engine, settle, focus, output, button,
    appState: state => [...listeners].forEach(fn => fn(state)),
  };
}

test('device settings opens only on request, reads permission again on return and keeps in-app alerts separate', async () => {
  const h = mount();
  try {
    h.responses.push({ granted: false, canAskAgain: false });
    let tree = await h.focus();
    assert.match(h.output(tree), /Blocked by device settings/);
    assert.equal(h.device.opens, 0);
    h.button(tree, 'Device settings').props.onPress();
    await h.settle();
    assert.equal(h.device.opens, 1);
    h.responses.push({ granted: true, canAskAgain: false });
    h.appState('background'); h.appState('active');
    tree = await h.settle();
    assert.match(h.output(tree), /Allowed/);
    h.button(tree, 'Open alerts').props.onPress();
    assert.deepEqual(h.routes, ['/notifications']);
    assert.equal(h.reads.length, 2);
    assert.equal(h.device.prompts, 0);
  } finally { h.engine.unmount(); }
});

test('read and settings failures explain what happened without exposing internal errors or discarding a read result', async () => {
  const h = mount();
  try {
    h.responses.push(Error('Internal native read diagnostic'));
    let tree = await h.focus();
    assert.match(h.output(tree), /Couldn’t check your device permission/);
    assert.doesNotMatch(h.output(tree), /Internal native read diagnostic/);
    h.responses.push({ granted: false, canAskAgain: true });
    h.button(tree, 'Refresh status').props.onPress();
    tree = await h.settle();
    assert.match(h.output(tree), /Not enabled/);
    h.device.openError = new Error('Internal settings diagnostic');
    h.button(tree, 'Device settings').props.onPress();
    tree = await h.settle();
    assert.match(h.output(tree), /Open ChemistTasker from your device’s Settings app/);
    assert.match(h.output(tree), /Not enabled/);
    assert.doesNotMatch(h.output(tree), /Internal settings diagnostic/);
  } finally { h.engine.unmount(); }
});

test('an old permission check cannot overwrite a later result after leaving and returning', async () => {
  const h = mount();
  try {
    const old = deferred();
    h.responses.push(old);
    await h.focus();
    h.engine.blur();
    assert.equal(h.listeners.size, 0);
    h.responses.push({ granted: true, canAskAgain: false });
    let tree = await h.focus();
    assert.match(h.output(tree), /Allowed/);
    old.resolve({ granted: false, canAskAgain: false });
    tree = await h.settle();
    assert.match(h.output(tree), /Allowed/);
    assert.doesNotMatch(h.output(tree), /Blocked by device settings/);
  } finally { h.engine.unmount(); }
});

test('foreground refresh supersedes a pending permission read and ignores duplicate active events', async () => {
  const h = mount();
  try {
    const backgroundRead = deferred();
    h.responses.push(backgroundRead);
    await h.focus();
    h.responses.push({ granted: false, canAskAgain: true });
    h.appState('inactive'); h.appState('active'); h.appState('active');
    let tree = await h.settle();
    assert.match(h.output(tree), /Not enabled/);
    assert.equal(h.reads.length, 2);
    backgroundRead.resolve({ granted: true, canAskAgain: false });
    tree = await h.settle();
    assert.match(h.output(tree), /Not enabled/);
    assert.doesNotMatch(h.output(tree), /Allowed/);
  } finally { h.engine.unmount(); }
});

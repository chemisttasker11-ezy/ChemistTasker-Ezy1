import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createRequire } from 'node:module';

const tick = () => new Promise(setImmediate);
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const jsx = (type, props, key) => ({ type, props, key });
const nodes = (tree, type) => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];
const text = tree => tree == null || typeof tree === 'boolean' ? '' : Array.isArray(tree) ? tree.map(text).join(' ')
  : typeof tree === 'object' ? text(tree.props?.children) : String(tree);
function hooks() {
  const values = [], effects = [], cleanup = [];
  let cursor = 0;
  return {
    useState(initial) { const index = cursor++; if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial;
      return [values[index], next => { values[index] = typeof next === 'function' ? next(values[index]) : next; }]; },
    useRef(initial) { return values[cursor++] ??= { current: initial }; },
    useEffect(fn, next) { const index = cursor++, old = values[index];
      if (!old || next.some((value, i) => value !== old[i])) effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); });
      values[index] = next; },
    render(fn) { cursor = 0; const result = fn(); while (effects.length) effects.shift()(); return result; },
    unmount() { cleanup.forEach(fn => fn?.()); },
  };
}
function prompt({ authorizationId } = {}) {
  let user = { id: 1, role: 'OWNER' }, generation = 1;
  let params = { source: 'kiosk', pharmacy_id: '17', authorization_id: authorizationId };
  let h, previousKey, tree;
  const loads = [], notices = [], saves = [];
  const core = { attendance: {
    getKioskPairingOptions() { const pending = deferred(); loads.push(pending); return pending.promise; },
    getNoticeCode(...args) { const pending = deferred(); notices.push({ ...pending, args }); return pending.promise; },
    createKioskPairingCode(...args) { const pending = deferred(); saves.push({ ...pending, args }); return pending.promise; },
  } };
  const mocks = {
    react: { useState: value => h.useState(value), useRef: value => h.useRef(value), useEffect: (fn, deps) => h.useEffect(fn, deps) },
    'react/jsx-runtime': { jsx, jsxs: jsx }, 'expo-router': { useLocalSearchParams: () => params, useRouter: () => ({ replace() {} }) },
    'react-native': { ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: value => value } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'react-native-paper': { Button: 'Button', Text: 'Text', TextInput: 'TextInput',
      Card: Object.assign('Card', { Content: 'CardContent' }), RadioButton: { Group: 'RadioGroup', Item: 'RadioItem' } },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    '@/components/RootPageHeader': { RootPageHeader: 'RootPageHeader' },
    '@/constants/tokens': createRequire(import.meta.url)('../scripts/tokens-fixture.cjs'),
    '@/context/AuthContext': { useAuth: () => ({ user }) },
    '@/utils/authSession': { getSessionGeneration: () => generation },
    '@chemisttasker/shared-core': core,
  };
  const code = ts.transpileModule(fs.readFileSync(new URL('./kiosk-link.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, console, Date, setInterval: () => 1, clearInterval() {}, require(id) {
    if (!(id in mocks)) throw new Error(`Unmocked dependency ${id}`); return mocks[id];
  } });
  function render() {
    const root = exports.default();
    if (typeof root.type !== 'function') { h?.unmount(); h = undefined; previousKey = undefined; tree = root; return tree; }
    if (!h || previousKey !== root.key) { h?.unmount(); h = hooks(); previousKey = root.key; }
    tree = h.render(() => root.type(root.props)); return tree;
  }
  const button = (pattern = /Confirm pharmacy|Create a new pairing/) => {
    const found = nodes(render(), 'Button').find(row => pattern.test(text(row.children)));
    assert.ok(found, `Missing button ${pattern}: ${text(tree)}`); return found;
  };
  async function flush() { await tick(); render(); await tick(); render(); }
  async function ready() {
    render(); loads.at(-1).resolve({ pharmacies: [{ id: 17, name: 'Synthetic Pharmacy', timezone: 'Australia/Brisbane' }] });
    await flush();
  }
  return { loads, notices, saves, render, flush, ready, button,
    get text() { return text(render()); },
    chooseKind(value) { nodes(render(), 'RadioGroup').find(row => ['NATIVE_OFFLINE', 'WEB_ONLINE'].includes(row.value)).onValueChange(value); render(); },
    switchAccount(id = 2) { user = id == null ? null : { id, role: 'OWNER' }; generation += 1; render(); },
    replaceRoute(next) { params = { ...params, ...next }; render(); },
    unmount() { h?.unmount(); },
  };
}

test('Expo pairing screen defaults to native and uses explicit browser target after selection', async () => {
  const p = prompt(); await p.ready();
  const first = p.button().onPress();
  assert.deepEqual(p.saves[0].args, [17, 'Front counter', 'mobile', 'NATIVE_OFFLINE']);
  p.saves[0].resolve({ pairing_code: '123456', expires_in_seconds: 900 }); await first; await p.flush();
  assert.match(p.text, /123456/);
  p.chooseKind('WEB_ONLINE'); assert.doesNotMatch(p.text, /123456/);
  const second = p.button().onPress();
  assert.deepEqual(p.saves[1].args, [17, 'Front counter', 'mobile', 'WEB_ONLINE']);
  p.saves[1].resolve({ pairing_code: '654321', expires_in_seconds: 900 }); await second; p.unmount();
});

test('same-render duplicate presses issue only one code and a failed request can retry', async () => {
  const p = prompt(); await p.ready(); const issue = p.button().onPress;
  const first = issue(), duplicate = issue(); assert.equal(p.saves.length, 1);
  p.saves[0].reject(new Error('Synthetic disconnect')); await Promise.all([first, duplicate]); await p.flush();
  assert.match(p.text, /Synthetic disconnect/);
  const retry = p.button().onPress(); assert.equal(p.saves.length, 2);
  p.saves[1].resolve({ pairing_code: '234567', expires_in_seconds: 900 }); await retry; p.unmount();
});

test('same-role account switch clears displayed secrets synchronously', async () => {
  const p = prompt(); await p.ready(); const issue = p.button().onPress;
  const pending = issue(); p.saves[0].resolve({ pairing_code: '345678', expires_in_seconds: 900 }); await pending; await p.flush();
  assert.match(p.text, /345678/); p.switchAccount(); assert.doesNotMatch(p.text, /345678/);
  await issue(); assert.equal(p.saves.length, 1, 'A stale handler cannot issue under the new account'); p.unmount();
});

test('late code response from a previous session cannot populate the new account', async () => {
  const p = prompt(); await p.ready(); const pending = p.button().onPress(); p.switchAccount();
  await p.ready(); p.saves[0].resolve({ pairing_code: '456789', expires_in_seconds: 900 }); await pending; await p.flush();
  assert.doesNotMatch(p.text, /456789/); assert.equal(p.button().disabled, false); p.unmount();
});

test('late protected notice is quarantined on account or route change', async () => {
  const p = prompt({ authorizationId: 'old-receipt' }); await p.ready();
  p.replaceRoute({ authorization_id: 'new-receipt' }); await p.ready();
  p.notices[0].resolve({ pharmacy_id: 17, code: '567890', expires_at: '2099-01-01T00:00:00Z' }); await p.flush();
  assert.doesNotMatch(p.text, /567890/);
  p.switchAccount(null); p.notices[1].resolve({ pharmacy_id: 17, code: '678901', expires_at: '2099-01-01T00:00:00Z' }); await p.flush();
  assert.match(p.text, /Sign in/); assert.doesNotMatch(p.text, /678901/); p.unmount();
});

test('P4-294 #11 a receipt from the earlier authorization never replaces or relabels the code created now', async () => {
  const receipt = p => nodes(p.render(), 'CardContent').map(row => text(row.children)).join(' ');
  for (const noticeFirst of [false, true]) {
    const p = prompt({ authorizationId: '41' }); p.render();
    p.loads.at(-1).resolve({ pharmacies: [{ id: 17, name: 'Synthetic Pharmacy', timezone: 'Australia/Brisbane' },
      { id: 18, name: 'Second Pharmacy', timezone: 'Australia/Brisbane' }] }); await p.flush();
    nodes(p.render(), 'RadioGroup').find(row => !['NATIVE_OFFLINE', 'WEB_ONLINE'].includes(row.value)).onValueChange('17');
    const pending = p.button().onPress();
    const oldNotice = () => p.notices[0].resolve({ pharmacy_id: 18, code: '111111', device_name: 'Back office', expires_at: '2099-01-01T00:00:00Z' });
    if (noticeFirst) { oldNotice(); await p.flush(); }
    p.saves[0].resolve({ pairing_code: '222222', expires_in_seconds: 900 }); await pending; await p.flush();
    if (!noticeFirst) { oldNotice(); await p.flush(); }
    assert.match(receipt(p), /Synthetic Pharmacy.*Front counter.*222222/, `noticeFirst=${noticeFirst}`);
    assert.doesNotMatch(receipt(p), /111111|Second Pharmacy|Back office/, `noticeFirst=${noticeFirst}`);
    p.unmount();
  }
});

test('invalid or expired protected notice never shows a usable pairing secret', async () => {
  for (const expires_at of ['invalid-date', '2000-01-01T00:00:00Z']) {
    const p = prompt({ authorizationId: 'expired-receipt' }); await p.ready();
    p.notices[0].resolve({ pharmacy_id: 17, code: '789012', client_kind: 'WEB_ONLINE', expires_at }); await p.flush();
    assert.match(p.text, /Expired/); assert.doesNotMatch(p.text, /789012/); assert.equal(p.button().disabled, false); p.unmount();
  }
});

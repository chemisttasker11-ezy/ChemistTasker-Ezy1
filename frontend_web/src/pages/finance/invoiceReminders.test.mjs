import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({ type, props: props || {} });
const nodes = (tree) => !tree ? [] : Array.isArray(tree) ? tree.flatMap(nodes)
  : typeof tree === 'object' ? [tree, ...nodes(tree.props?.children)] : [];
const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function harness(platform, send) {
  const file = platform === 'web' ? './InvoiceReminderDialog.tsx'
    : '../../../../frontend_mobile/roles/shared/invoices/InvoiceReminderDialog.tsx';
  let generation = 1, cursor = 0;
  const state = [], cleanup = [], calls = [], sent = [], listeners = new Set();
  let closed = 0;
  const react = {
    useState(initial) { const id = cursor++; if (!(id in state)) state[id] = initial;
      return [state[id], value => { state[id] = value; }]; },
    useRef(initial) { const id = cursor++; if (!(id in state)) state[id] = { current: initial }; return state[id]; },
    useEffect(effect) { const id = cursor++; if (!(id in state)) { state[id] = true; cleanup.push(effect()); } },
  };
  const widgets = Object.fromEntries('Alert Button CircularProgress Dialog DialogActions DialogContent DialogTitle TextField Typography ScrollView View Text TextInput SafeAreaView GuardedModal'.split(' ').map(name => [name, name]));
  const modules = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': widgets,
    'react-native': widgets, 'react-native-paper': { ...widgets, useTheme: () => ({ colors: { background: '#fff', error: '#c00' } }) },
    'react-native-safe-area-context': widgets, '@/components/security/GuardedModal': widgets,
    '../../../landing_next/shared/browser-session': { getSessionGeneration: () => generation,
      watchSession: listener => { listeners.add(listener); return () => listeners.delete(listener); } },
    '@/utils/authSession': { getSessionGeneration: () => generation },
    '@chemisttasker/shared-core': { finance: { remind: (...args) => { calls.push(args); return send(...args); } } },
  };
  const module = { exports: {} };
  const js = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(js, { module, exports: module.exports, Error, crypto: { randomUUID: () => 'd5a1844a-a6e0-45ce-b663-20b4052d2449' },
    require: name => { assert.ok(name in modules, `unmocked ${name}`); return modules[name]; } });
  const invoice = { id: 24, version: 3, number: 'INV-000024', payload: { customer: { email: 'saved@example.test' } } };
  const render = () => { cursor = 0; return nodes(module.exports.default({ invoice, onClose: () => { closed++; }, onSent: detail => sent.push(detail) })); };
  const button = () => render().find(node => node.type === 'Button' && /Send reminder|Retry or check reminder|Sending/.test(node.props.children));
  const note = () => render().find(node => ['TextField', 'TextInput'].includes(node.type));
  return { calls, sent, render, button, note, get closed() { return closed; },
    enter(value) { const input = note(); if (platform === 'web') input.props.onChange({ target: { value } }); else input.props.onChangeText(value); },
    submit() { const control = button(); (control.props.onClick || control.props.onPress)(); },
    cancel() { const control = render().find(node => node.type === 'Button' && node.props.children === 'Cancel'); (control.props.onClick || control.props.onPress)(); },
    switchAccount() { generation++; listeners.forEach(listener => listener('login', true)); }, unmount() { cleanup.forEach(fn => fn?.()); } };
}

for (const platform of ['web', 'mobile']) {
  test(`${platform}: explicit reminder confirmation preserves optional note and ignores double submit`, async () => {
    let finish;
    const app = harness(platform, () => new Promise(resolve => { finish = resolve; }));
    app.enter('  Please confirm receipt.  ');
    app.submit(); app.submit();
    assert.equal(app.calls.length, 1);
    assert.deepEqual(app.calls[0].slice(0, 2), [24, 3]);
    assert.match(app.calls[0][2], /^[\da-f-]{36}$/);
    assert.equal(app.calls[0][3], 'Please confirm receipt.');
    assert.equal(app.button().props.disabled, true);
    finish({ status: 'sent', detail: 'Accepted by the provider.' }); await tick();
    assert.deepEqual(app.sent, ['Accepted by the provider.']); assert.equal(app.closed, 1);
  });

  test(`${platform}: a failed response preserves one intent and note for a safe retry`, async () => {
    let attempt = 0;
    const app = harness(platform, async () => { if (++attempt === 1) throw Error('Reply unavailable'); return { status: 'sent', detail: 'Accepted' }; });
    app.enter('Original note'); app.submit(); await tick();
    assert.equal(app.closed, 0); assert.equal(app.note().props.disabled, true);
    assert.ok(app.render().some(node => node.props?.children === 'Reply unavailable'));
    app.submit(); await tick();
    assert.deepEqual(app.calls[0], app.calls[1]); assert.equal(app.closed, 1);
  });

  test(`${platform}: pending acceptance is shown without reporting success`, async () => {
    const app = harness(platform, async () => ({ status: 'sending', detail: 'Already being sent. Refresh to check.' }));
    app.submit(); await tick();
    assert.equal(app.closed, 0); assert.equal(app.sent.length, 0);
    assert.ok(app.render().some(node => node.props?.children === 'Already being sent. Refresh to check.'));
    assert.equal(app.calls[0][3], '');
  });

  test(`${platform}: cancel makes no request and a changed session cannot submit`, () => {
    const app = harness(platform, async () => ({ status: 'sent', detail: 'Accepted' }));
    app.cancel(); assert.equal(app.closed, 1); assert.equal(app.calls.length, 0);
    const previousSend = app.button().props.onClick || app.button().props.onPress;
    app.switchAccount(); previousSend();
    assert.equal(app.calls.length, 0);
    if (platform === 'web') assert.equal(app.render().length, 0);
    else assert.equal(app.button().props.disabled, true);
  });

  for (const boundary of ['switchAccount', 'unmount']) {
    test(`${platform}: a late response after ${boundary} cannot close or update the next screen`, async () => {
      let finish;
      const app = harness(platform, () => new Promise(resolve => { finish = resolve; }));
      app.submit(); app[boundary]();
      finish({ status: 'sent', detail: 'Old session accepted' }); await tick();
      assert.equal(app.closed, 0); assert.equal(app.sent.length, 0);
    });
  }
}

test('web: remote account change immediately removes portal invoice, recipient and private note while identity is pending', () => {
  const app = harness('web', async () => ({ status: 'sent', detail: 'Accepted' }));
  app.enter('Private recipient note');
  assert.ok(app.note());
  app.switchAccount();
  assert.deepEqual(app.render(), []);
  assert.equal(app.calls.length, 0);
});

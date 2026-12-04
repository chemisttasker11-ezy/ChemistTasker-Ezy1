import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const jsx = (type, props) => ({ type, props: props || {} });
const nodes = tree => !tree ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : typeof tree === 'object' ? [tree, ...nodes(tree.props?.children)] : [];
const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const preview = () => ({ token: 'a'.repeat(64), components: [
  { component: 'base', subscriptionId: 'sub_base', endsAt: '2026-12-11T03:00:00Z', ended: false, scheduled: false },
  { component: 'extra_seats', subscriptionId: 'sub_seats', endsAt: '2026-12-21T03:00:00Z', ended: false, scheduled: false },
] });
const confirmed = { status: 'confirmed', message: 'Confirmed at the dates shown', components: [] };
function harness(platform, { read = async () => preview(), send = async () => confirmed, scope = 'subscription' } = {}) {
  let cursor = 0, generation = 1, uuid = 0;
  const state = [], cleanups = [], listeners = new Set(), reads = [], calls = [], complete = [];
  let closed = 0;
  const react = {
    useState(initial) { const id = cursor++; if (!(id in state)) state[id] = initial; return [state[id], next => { state[id] = typeof next === 'function' ? next(state[id]) : next; }]; },
    useRef(initial) { const id = cursor++; if (!(id in state)) state[id] = { current: initial }; return state[id]; },
    useEffect(effect) { const id = cursor++; if (!(id in state)) { state[id] = true; cleanups.push(effect()); } },
  };
  const widgets = Object.fromEntries('Alert Button CircularProgress Dialog DialogActions DialogContent DialogTitle Typography ScrollView View Text SafeAreaView GuardedModal'.split(' ').map(name => [name, name]));
  const modules = { react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': widgets, 'react-native': widgets,
    'react-native-paper': { ...widgets, useTheme: () => ({ colors: { background: '#fff', error: '#c00' } }) },
    'react-native-safe-area-context': widgets, '@/components/security/GuardedModal': widgets,
    '../../../../../landing_next/shared/browser-session': { getSessionGeneration: () => generation, watchSession: listener => { listeners.add(listener); return () => listeners.delete(listener); } },
    '@/utils/authSession': { getSessionGeneration: () => generation }, '@/context/AuthContext': { useAuth: () => ({ user: { id: generation } }) },
    '@chemisttasker/shared-core': { previewSubscriptionCancellation: id => { reads.push(id); return read(); }, cancelSubscriptionRenewal: data => { calls.push(data); return send(data); } },
  };
  const file = platform === 'web' ? './SubscriptionCancellationDialog.tsx' : '../../../../../../frontend_mobile/roles/owner/SubscriptionCancellationDialog.tsx';
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, { module, exports: module.exports, Error, Date, crypto: { randomUUID: () => `b04ccf47-5b0c-4a6d-9d03-${String(++uuid).padStart(12, '0')}` },
    require: name => { assert.ok(name in modules, name); return modules[name]; } });
  const render = () => { cursor = 0; return nodes(module.exports.default({ scope, pharmacyId: 13, onClose: () => { closed++; }, onComplete: message => complete.push(message) })); };
  const button = pattern => render().find(node => node.type === 'Button' && pattern.test(String(node.props.children)));
  const click = pattern => { const control = button(pattern); assert.ok(control, String(pattern)); return (control.props.onClick || control.props.onPress)(); };
  render();
  return { render, button, click, reads, calls, complete, get closed() { return closed; },
    switchAccount() { generation++; listeners.forEach(listener => listener('login', true)); }, unmount() { cleanups.forEach(fn => fn?.()); } };
}
for (const platform of ['web', 'mobile']) {
  test(`${platform}: review fetches current scoped dates and makes no cancellation without confirmation`, async () => {
    const app = harness(platform); await tick();
    assert.deepEqual(app.reads, [13]); assert.equal(app.calls.length, 0);
    assert.match(JSON.stringify(app.render()), /Base subscription/);
    assert.match(JSON.stringify(app.render()), /Extra seats/);
    app.click(/Keep subscription/); assert.equal(app.closed, 1); assert.equal(app.calls.length, 0);
  });
  test(`${platform}: explicit confirmation and double tap use one scope, snapshot and UUID`, async () => {
    let finish;
    const app = harness(platform, { scope: 'extra_seats', send: () => new Promise(resolve => { finish = resolve; }) }); await tick();
    app.click(/Confirm cancellation/); app.click(/Checking/);
    assert.equal(app.calls.length, 1); assert.equal(app.calls[0].scope, 'extra_seats');
    assert.equal(app.calls[0].pharmacyId, 13); assert.equal(app.calls[0].previewToken, 'a'.repeat(64));
    assert.match(app.calls[0].requestKey, /^[\da-f-]{36}$/);
    finish(confirmed); await tick(); assert.deepEqual(app.complete, [confirmed.message]); assert.equal(app.closed, 1);
  });
  test(`${platform}: unknown response keeps the same cancellation intent for a retry`, async () => {
    let count = 0;
    const app = harness(platform, { send: async () => { if (++count === 1) throw Error('Response unavailable'); return confirmed; } }); await tick();
    app.click(/Confirm cancellation/); await tick(); assert.equal(app.closed, 0);
    app.click(/Retry or check cancellation/); await tick();
    assert.deepEqual(app.calls[0], app.calls[1]); assert.equal(app.closed, 1);
  });
  test(`${platform}: a pending server request resumes after reopening without inventing a new intent`, async () => {
    const old = { requestKey: 'b04ccf47-5b0c-4a6d-9d03-111111111111', scope: 'subscription', previewToken: 'b'.repeat(64) };
    const app = harness(platform, { scope: 'extra_seats', read: async () => ({ ...preview(), pendingRequest: old }) }); await tick();
    app.click(/Retry or check cancellation/); await tick();
    assert.equal(app.calls[0].requestKey, old.requestKey); assert.equal(app.calls[0].previewToken, old.previewToken);
    assert.equal(app.calls[0].scope, 'subscription');
  });
  test(`${platform}: unconfirmed provider result stays open and never announces completion`, async () => {
    const app = harness(platform, { send: async () => ({ status: 'pending', message: 'Not confirmed; retry this request', components: [] }) }); await tick();
    app.click(/Confirm cancellation/); await tick(); assert.equal(app.closed, 0); assert.equal(app.complete.length, 0);
    assert.match(JSON.stringify(app.render()), /Not confirmed; retry this request/);
  });
  test(`${platform}: unavailable preview can retry without sending a cancellation`, async () => {
    let attempt = 0;
    const app = harness(platform, { read: async () => { if (++attempt === 1) throw Error('Offline'); return preview(); } }); await tick();
    assert.equal(app.button(/Confirm cancellation/).props.disabled, true);
    app.click(/Review current dates/); await tick(); assert.equal(app.reads.length, 2); assert.equal(app.calls.length, 0);
    assert.equal(app.button(/Confirm cancellation/).props.disabled, false);
  });
  for (const boundary of ['switchAccount', 'unmount']) {
    test(`${platform}: late cancellation after ${boundary} cannot update or close another account's screen`, async () => {
      let finish;
      const app = harness(platform, { send: () => new Promise(resolve => { finish = resolve; }) }); await tick();
      app.click(/Confirm cancellation/); app[boundary](); finish(confirmed); await tick();
      assert.equal(app.closed, 0); assert.equal(app.complete.length, 0); assert.deepEqual(app.render(), []);
    });
    test(`${platform}: late renewal preview after ${boundary} cannot expose previous account details`, async () => {
      let finish;
      const app = harness(platform, { read: () => new Promise(resolve => { finish = resolve; }) });
      app[boundary](); finish(preview()); await tick(); assert.deepEqual(app.render(), []); assert.equal(app.calls.length, 0);
    });
  }
}

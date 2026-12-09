import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

class MockApiError extends Error {
  constructor(status) { super('Fixture response'); this.status = status; }
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const row = { assignment_id: 41, version: 'a'.repeat(64), worker_id: 9, worker_name: 'Private worker',
  date: '2026-11-29', ended_at: '2026-11-29T17:00:00+10:00', timezone: 'Australia/Brisbane', expect_invoice: true, review: null };
const page = { account_id: 7, pharmacy_id: 11, pharmacy_name: 'Review pharmacy', count: 1, next: null, previous: null, results: [row] };

function mount(platform, target, api = {}, overrides = {}) {
  const state = [], cleanups = [], effects = [], events = {};
  let index = 0, live = true, session = 1, tree;
  const hooks = {
    useState(value) { const id = index++; if (!(id in state)) state[id] = typeof value === 'function' ? value() : value; return [state[id], next => { state[id] = typeof next === 'function' ? next(state[id]) : next; }]; },
    useRef(value) { return state[index++] ??= { current: value }; },
    useCallback(fn, deps) { const id = index++, before = state[id]; if (!before || deps.some((x, i) => x !== before.deps[i])) state[id] = { fn, deps }; return state[id].fn; },
    useEffect(fn, deps) { const id = index++, before = state[id]; if (!before || deps.some((x, i) => x !== before[i])) effects.push(() => { cleanups[id]?.(); cleanups[id] = fn(); }); state[id] = deps; },
  };
  const ui = new Proxy({ RadioButton: { Group: 'RadioGroup', Item: 'RadioItem' } }, { get: (obj, key) => obj[key] ?? key });
  const saved = [], denied = [], writes = [];
  const imports = {
    react: hooks,
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    '@mui/material': ui, 'react-native': ui, 'react-native-paper': ui,
    'react-router-dom': { Link: 'Link', useSearchParams: () => [new URLSearchParams('pharmacy_id=11')] },
    'expo-router': { useRouter: () => ({ replace() {} }), useLocalSearchParams: () => ({ pharmacy_id: '11' }), useFocusEffect: fn => { events.focus = fn; hooks.useEffect(fn, [fn]); } },
    '@/features/parity/ParityUI': { ParityPage: 'ParityPage' },
    '@chemisttasker/shared-core': {
      ApiError: MockApiError,
      getShiftCompletionReviews: api.get || (async () => page),
      recordShiftCompletionReview: payload => { writes.push(payload); return api.save ? api.save(payload) : Promise.resolve({ ...row, review: { confirmed_worked: payload.confirmed_worked, note: payload.note, recorded_at: '2026-11-30T00:00:00Z' } }); },
    },
  };
  const file = platform === 'web' ? './ShiftCompletionReviewsPage.tsx' : '../../../../frontend_mobile/app/shift-reviews.tsx';
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const exports = {};
  new Function('exports', 'require', 'window', code)(exports, name => {
    if (name.includes('accessDeniedRoute')) return { accessDeniedRoute: () => ({ pathname: '/access-denied' }) };
    if (name.includes('dashboardPath')) return { resolveDashboardPath: () => '/dashboard/owner/overview' };
    if (name.includes('mobilePersona')) return { getRoleHome: () => '/owner' };
    if (name.includes('AuthContext')) return { useAuth: () => ({ user: { id: 7 } }) };
    if (name.includes('browser-session') || name.includes('authSession')) return { getSessionGeneration: () => session };
    if (name.includes('useUnsavedChangesGuard')) return { useUnsavedChangesGuard: () => ({ markClean(value) { assert.ok(value && Object.hasOwn(value, 'confirmed') && Object.hasOwn(value, 'note')); } }) };
    assert.ok(Object.hasOwn(imports, name), `Unmocked import ${name}`); return imports[name];
  }, { addEventListener(name, fn) { events[name] = fn; }, removeEventListener(name) { delete events[name]; } });
  const render = () => {
    index = 0;
    if (target === 'card') tree = exports.CompletionCard({ row: { ...row, ...overrides }, pharmacyId: 11,
      current: () => live && session === 1, onSaved: value => saved.push(value), onDenied: () => denied.push(true), onDirty() {} });
    else { const parent = exports.default(); tree = parent.type(parent.props); }
    while (effects.length) effects.shift()();
    return tree;
  };
  const visit = (node, type) => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(x => visit(x, type))
    : [...(node.type === type ? [node.props] : []), ...visit(node.props?.children, type)];
  const nodes = type => visit(render(), type);
  const button = label => { const value = nodes('Button').find(x => x.children === label); assert.ok(value, label); return value; };
  const press = value => (value.onClick || value.onPress)();
  render();
  return { render, nodes, button, press, writes, saved, denied,
    answer(value) { const group = nodes('RadioGroup')[0]; group.onChange ? group.onChange(null, String(value)) : group.onValueChange(String(value)); },
    note(value) { const input = nodes(platform === 'web' ? 'TextField' : 'TextInput')[0]; input.onChange ? input.onChange({ target: { value } }) : input.onChangeText(value); },
    logout() { session++; },
    focus() { events.focus?.(); },
    dirty() { const find = node => !node || typeof node !== 'object' ? null : Array.isArray(node) ? node.map(find).find(Boolean)
      : typeof node.props?.onDirty === 'function' ? node.props : find(node.props?.children); find(render()).onDirty(41, true); render(); },
    unmount() { live = false; cleanups.forEach(fn => fn?.()); },
  };
}

for (const platform of ['web', 'native']) {
  test(`${platform}: actual review requires an explicit answer and records 'needs review' without claiming attendance`, async () => {
    const ui = mount(platform, 'card');
    const initial = ui.button('Save shift review'); assert.equal(initial.disabled, true); ui.press(initial); assert.equal(ui.writes.length, 0);
    ui.answer(false); ui.note('  Need to ask the worker.  ');
    const save = ui.button('Save shift review'); ui.press(save); ui.press(save); await tick();
    assert.deepEqual(ui.writes, [{ pharmacy_id: 11, assignment_id: 41, version: row.version, confirmed_worked: false, note: 'Need to ask the worker.' }]);
    assert.equal(ui.saved[0].review.confirmed_worked, false);
  });
  test(`${platform}: uncertain saves retry the original payload and stale-session callbacks cannot send`, async () => {
    const ui = mount(platform, 'card', { save: async () => { throw { status: 503 }; } });
    ui.answer(true); ui.note('Private draft'); ui.press(ui.button('Save shift review')); await tick();
    assert.ok(JSON.stringify(ui.render()).includes('Private draft'));
    ui.press(ui.button('Save shift review')); await tick(); assert.deepEqual(ui.writes[0], ui.writes[1]);
    const retained = ui.button('Save shift review'); ui.logout(); ui.press(retained); assert.equal(ui.writes.length, 2);
  });
  test(`${platform}: stale revision keeps the draft but blocks another save; denied access clears the parent`, async () => {
    const stale = mount(platform, 'card', { save: async () => { throw { status: 409 }; } });
    stale.answer(true); stale.note('Kept'); stale.press(stale.button('Save shift review')); await tick();
    assert.equal(stale.button('Save shift review').disabled, true); assert.ok(JSON.stringify(stale.render()).includes('Kept'));
    const denied = mount(platform, 'card', { save: async () => { throw { status: 403 }; } });
    denied.answer(true); denied.press(denied.button('Save shift review')); await tick(); assert.equal(denied.denied.length, 1); assert.deepEqual(denied.saved, []);
  });
  test(`${platform}: a recorded review is read only and employee copy never promises an invoice`, () => {
    const ui = mount(platform, 'card', {}, { expect_invoice: false, review: { confirmed_worked: true, note: 'Saved privately', recorded_at: '2026-11-29T00:00:00Z' } });
    assert.equal(ui.nodes('Button').length, 0); assert.ok(!JSON.stringify(ui.render()).includes('expect the contractor'));
  });
  test(`${platform}: dirty focus rechecks current access and removes private rows on refusal`, async () => {
    let calls = 0;
    const ui = mount(platform, 'list', { get: async () => { calls++; if (calls > 1) throw new MockApiError(403); return page; } });
    await tick(); ui.dirty(); assert.ok(JSON.stringify(ui.render()).includes('Private worker'));
    ui.focus(); await tick(); assert.equal(calls, 2); assert.ok(!JSON.stringify(ui.render()).includes('Private worker'));
  });
}

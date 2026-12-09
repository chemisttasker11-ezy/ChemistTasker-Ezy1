import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(readFileSync(new URL('./WorkerShiftDetailPage.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText;
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const shift = id => ({ id, singleUserOnly: false, slots: [{ id: 11 }, { id: 12 }] });
const plain = value => JSON.parse(JSON.stringify(value));
function fixture() {
  let cells = [], effects = [], cursor = 0, key, tree, generation = 1, baseURL = 'https://synthetic.invalid';
  let id = '4', user = { id: 8, role: 'PHARMACIST' };
  const loads = [], interests = [], rejections = [], applications = [], rejects = [], counters = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const schedule = (fn, deps) => { const i = cursor++; if (!same(cells[i]?.deps, deps)) effects.push(() => { cells[i]?.cleanup?.(); cells[i] = { deps, cleanup: fn() }; }); };
  const react = {
    createElement(type, props, ...children) { return { type, props: props ?? {}, children }; },
    useState(initial) { const i = cursor++; if (!(i in cells)) cells[i] = { value: typeof initial === 'function' ? initial() : initial }; const cell = cells[i]; return [cell.value, next => { cell.value = typeof next === 'function' ? next(cell.value) : next; }]; },
    useRef(initial) { const i = cursor++; if (!(i in cells)) cells[i] = { current: initial }; return cells[i]; },
    useCallback(fn, deps) { const i = cursor++; if (!same(cells[i]?.deps, deps)) cells[i] = { value: fn, deps }; return cells[i].value; },
    useEffect: schedule, useLayoutEffect: schedule,
  };
  const record = (list, args) => { const pending = deferred(); list.push({ args, ...pending }); return pending.promise; };
  class ApiError extends Error {}
  const core = {
    ApiError,
    getApiConfig: () => ({ baseURL, getSessionGeneration: () => generation }),
    fetchWorkerShiftDetailService: (...args) => record(loads, args),
    fetchShiftInterests: (...args) => record(interests, args),
    fetchShiftRejections: (...args) => record(rejections, args),
    expressInterestInShiftService: (...args) => record(applications, args),
    rejectShiftService: (...args) => record(rejects, args),
  };
  const modules = { react, 'react-router-dom': { useParams: () => ({ id }), useNavigate: () => () => {} },
    '@mui/material': { Container: 'Container', Typography: 'Typography', Snackbar: 'Snackbar', Alert: 'Alert' },
    '../../../contexts/AuthContext': { useAuth: () => ({ user, activePersona: 'staff', activeAdminAssignmentId: null }) },
    '@chemisttasker/shared-core': core, './ShiftsBoard': 'ShiftsBoard',
    '../../../components/dashboard/DashboardContentState': 'DashboardContentState',
    './ShiftsBoard/utils/submitCounterOffer': { submitCounterOfferDirect: (...args) => record(counters, args) } };
  const exports = {};
  vm.runInNewContext(source, { exports, require: name => { if (!(name in modules)) throw Error(name); return modules[name]; } });
  const render = () => {
    cursor = 0;
    const outer = exports.default();
    if (typeof outer.type === 'function') {
      if (key !== outer.props.key) { cells.forEach(cell => cell?.cleanup?.()); cells = []; effects = []; key = outer.props.key; }
      cursor = 0; tree = outer.type(outer.props);
    } else tree = outer;
    effects.splice(0).forEach(run => run());
    return tree;
  };
  const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); render(); };
  const finishLoad = (index, detail, applied = [], rejected = []) => { loads[index].resolve(detail); interests[index].resolve(applied); rejections[index].resolve(rejected); };
  render();
  return { loads, interests, applications, rejects, counters, render, settle, finishLoad,
    get board() { return tree.children.find(child => child.type === 'ShiftsBoard')?.props; },
    get notice() { return tree.children.find(child => child.type === 'Snackbar')?.props; },
    switchAccount() { user = { id: 9, role: 'PHARMACIST' }; generation++; },
    switchRoute() { id = '5'; }, switchServer() { baseURL = 'https://other.invalid'; },
  };
}

async function loaded() { const h = fixture(); h.finishLoad(0, shift(4)); await h.settle(); return h; }

test('account and route changes remount the board and discard late details and markers', async () => {
  const h = fixture(); h.switchAccount(); h.render();
  assert.deepEqual(plain(h.interests[1].args), [{ userId: 9 }]);
  h.finishLoad(1, shift(4), [{ slotId: 12 }]); await h.settle();
  h.finishLoad(0, { ...shift(4), privateNote: 'old account' }, [{ slotId: 11 }]); await h.settle();
  assert.deepEqual(plain(h.board.initialAppliedSlotIds), [12]);
  assert.equal(h.board.shifts[0].privateNote, undefined);
  const stale = h.board; h.switchRoute(); h.render();
  assert.deepEqual(plain(h.board.shifts), []);
  await assert.rejects(stale.onApplySlot(shift(4), 12), /no longer available/);
  assert.equal(h.applications.length, 0);
  h.finishLoad(2, shift(5)); await h.settle();
  assert.equal(h.board.shifts[0].id, 5);
  assert.equal(h.board.disableLocalPersistence, true);
});

test('newer refresh wins over an out-of-order old response', async () => {
  const h = await loaded(); const refresh1 = h.board.onRefresh(); const refresh2 = h.board.onRefresh();
  h.finishLoad(2, shift(4), [{ slotId: 12 }]); await refresh2; await h.settle();
  h.finishLoad(1, shift(4), [{ slotId: 11 }]); await refresh1; await h.settle();
  assert.deepEqual(plain(h.board.initialAppliedSlotIds), [12]);
});

test('one selected or multiple dates use one atomic request, block duplicates and retry on failure', async () => {
  const h = await loaded(); const board = h.board;
  const first = board.onApplySlots(shift(4), [11, 12, 11]);
  await assert.rejects(board.onApplySlots(shift(4), [12]), /no longer available/);
  assert.equal(h.applications.length, 1);
  assert.deepEqual(plain(h.applications[0].args), [{ shiftId: 4, slotIds: [11, 12] }]);
  h.render(); assert.equal(h.board.actionDisabledGuard(), true);
  h.applications[0].reject({ response: { data: { detail: 'Dates no longer available' } } });
  await assert.rejects(first); await h.settle();
  assert.deepEqual(plain(h.board.initialAppliedSlotIds), []); assert.equal(h.notice.open, true);
  assert.equal(h.board.actionDisabledGuard(), false);
  const retry = h.board.onApplySlots(shift(4), [11]);
  assert.deepEqual(plain(h.applications[1].args), [{ shiftId: 4, slotIds: [11] }]);
  h.applications[1].resolve(); await retry; await h.settle();
  assert.deepEqual(plain(h.board.initialAppliedSlotIds), [11]);
  await assert.rejects(h.board.onApplySlots(shift(4), [12, NaN]), /valid shift dates/);
  assert.equal(h.applications.length, 2);
});

test('old mutation completion cannot acknowledge success or issue new work after account or origin switch', async () => {
  const h = await loaded(); const old = h.board;
  const pending = old.onApplySlots(shift(4), [11, 12]);
  h.switchAccount(); h.render();
  h.finishLoad(1, shift(4)); await h.settle();
  h.applications[0].resolve(); await assert.rejects(pending, /context changed/); await h.settle();
  assert.deepEqual(plain(h.board.initialAppliedSlotIds), []); assert.equal(h.notice.open, false);
  const current = h.board; h.switchServer();
  await assert.rejects(current.onApplySlot(shift(4), 11), /no longer available/);
  assert.equal(h.applications.length, 1);
});

test('legacy reject fallback cannot send requests through a newly switched session', async () => {
  const h = await loaded(); const pending = h.board.onRejectSlots(shift(4), [11, 12]);
  h.switchAccount(); h.rejects[0].reject({ response: { data: { detail: 'slot_id is required' } } });
  await assert.rejects(pending); assert.equal(h.rejects.length, 1);
});

test('whole-shift and selected-slot applications preserve their existing backend contract', async () => {
  const h = await loaded(); const bundled = { ...shift(4), singleUserOnly: true };
  const all = h.board.onApplyAll(bundled);
  assert.deepEqual(plain(h.applications[0].args), [{ shiftId: 4, slotId: null }]);
  h.applications[0].resolve(); await all; await h.settle();
  assert.deepEqual(plain(h.board.initialAppliedShiftIds), [4]);
  const slot = h.board.onApplySlot(shift(4), 12);
  assert.deepEqual(plain(h.applications[1].args), [{ shiftId: 4, slotId: 12 }]);
  h.applications[1].resolve(); await slot; await h.settle();
  assert.deepEqual(plain(h.board.initialAppliedSlotIds), [12]);
});

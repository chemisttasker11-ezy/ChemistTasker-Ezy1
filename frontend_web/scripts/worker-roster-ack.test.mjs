import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import moment from 'moment';
import ts from 'typescript';
import { load } from '../../frontend_mobile/scripts/m4-notification-harness.cjs';
const { formatSlotLabel } = load('../shared-core/src/utils/slotDisplay.ts', {}, {}, ts);

const source = readFileSync(process.env.WORKER_ROSTER_ACK_SOURCE
  || new URL('../src/components/roster/RosterWorkerAcknowledgements.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  reportDiagnostics: true,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
});
assert.equal(compiled.diagnostics.length, 0);

const week = new Date(2026, 11, 2, 12);
const original = '2026-12-01T09:10:11.123456+00:00';
const revision = '2026-12-02T11:10:11.765432+00:00';
const shift = (published_at = original, options = {}) => ({
  assignment_id: 1, period_id: 9, pharmacy_id: 7, published_at,
  slot_date: '2026-12-02', start_time: '09:00:00', end_time: '17:00:00', role: 'PHARMACIST',
  can_acknowledge: true, is_acknowledged: false, ...options,
});
const roster = (shifts = [shift()], worker_id = 14) => ({ worker_id, shifts });
const settle = () => new Promise(setImmediate);

function deferred() {
  let resolve, reject;
  const promise = new Promise((success, failure) => { resolve = success; reject = failure; });
  return { promise, resolve, reject };
}

function nodes(node, type) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap((child) => nodes(child, type));
  return [...(node.type === type ? [node.props] : []), ...nodes(node.props?.children, type)];
}

function mountedUi(initialAccount = 14) {
  const slots = [], effects = [], reads = [], writes = [];
  const sessionWatchers = new Set();
  let index = 0, live = true, account = initialAccount, persona = 'staff', lateUpdates = 0, session = 0;
  const updated = (before, after) => !before || before.length !== after.length || after.some((value, i) => value !== before[i]);
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], (next) => {
        if (!live) lateUpdates += 1;
        slots[i] = typeof next === 'function' ? next(slots[i]) : next;
      }];
    },
    useRef(initial) { return slots[index++] ??= { current: initial }; },
    useCallback(callback, deps) {
      const i = index++;
      if (updated(slots[i]?.deps, deps)) slots[i] = { callback, deps };
      return slots[i].callback;
    },
    useEffect(effect, deps) {
      const i = index++;
      if (!updated(slots[i]?.deps, deps)) return;
      effects.push(() => {
        slots[i]?.cleanup?.();
        slots[i] = { deps, cleanup: effect() };
      });
    },
    useLayoutEffect(effect, deps) { react.useEffect(effect, deps); },
  };
  const jsx = (type, props, key) => ({ type, props, key });
  const exports = {};
  vm.runInNewContext(compiled.outputText, {
    exports, module: { exports },
    require(name) {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (name === '@mui/material') return new Proxy({}, { get: (_, key) => key });
      if (name.startsWith('@mui/icons-material/')) return name;
      if (name === 'moment') return moment;
      if (name === '../../contexts/AuthContext') return { useAuth: () => ({ activePersona: persona, user: account ? { id: account } : null }) };
      if (name === '../../../landing_next/shared/browser-session') return {
        getSessionGeneration: () => session,
        watchSession(listener) { sessionWatchers.add(listener); return () => sessionWatchers.delete(listener); },
      };
      if (name === '@chemisttasker/shared-core') return { formatSlotLabel, rosterV2: {
        getWorkerRoster(params) { const request = deferred(); reads.push({ params, ...request }); return request.promise; },
        acknowledge(body) { const request = deferred(); writes.push({ body, ...request }); return request.promise; },
      } };
      throw new Error(`Unmocked runtime dependency: ${name}`);
    },
  });
  return {
    reads, writes,
    scope(pharmacyId = 7, calendarDate = week) {
      const props = { pharmacyId, calendarDate };
      return source.includes('function ScopedRosterAcknowledgements')
        ? exports.default(props) : { type: exports.default, props };
    },
    setAccount(value) { account = value; },
    setPersona(value) { persona = value; },
    replaceSession(announce = true) {
      session += 1;
      if (announce) sessionWatchers.forEach((listener) => listener('login', true));
    },
    render(element = this.scope()) {
      index = 0;
      const tree = element.type(element.props);
      while (effects.length) effects.shift()();
      return tree;
    },
    unmount() { live = false; slots.forEach((slot) => slot?.cleanup?.()); },
    lateUpdates: () => lateUpdates,
  };
}

const sign = (tree) => nodes(tree, 'Button').find((element) => ['Acknowledge roster', 'Mark these shifts as seen'].includes(element.children));
const review = (tree) => nodes(tree, 'Button').find((element) => element.children === 'Review published shifts');
const openReview = (ui, tree = ui.render()) => {
  if (!review(tree)) return tree; // The original source offered the action without disclosure.
  review(tree).onClick();
  return ui.render();
};
const visibleShifts = (tree) => nodes(tree, 'Typography').filter((element) => element.component === 'li')
  .map(({ children }) => children.join(''));

test('the optional action binds the displayed publication, fences duplicate clicks, and only confirms a valid receipt', async () => {
  const ui = mountedUi();
  ui.render();
  let tree = ui.render();
  assert.equal(nodes(tree, 'CircularProgress')[0]['aria-label'], 'Checking published rosters');
  assert.deepEqual(JSON.parse(JSON.stringify(ui.reads[0].params)), { start_date: '2026-11-30', end_date: '2026-12-06' });
  ui.reads[0].resolve(roster([shift(), shift(original, { pharmacy_id: 8, period_id: 12 })]));
  await settle();

  tree = ui.render();
  assert.equal(nodes(tree, 'Button').length, 1, 'The other pharmacy is not offered');
  const acknowledge = sign(openReview(ui, tree));
  acknowledge.onClick(); acknowledge.onClick();
  assert.equal(ui.writes.length, 1);
  assert.match(JSON.stringify(tree), /optional.*does not confirm or change/);
  assert.deepEqual(JSON.parse(JSON.stringify(ui.writes[0].body)), { period_id: 9, notes: '', published_at: original });
  ui.writes[0].resolve({ status: 'ACKNOWLEDGED', period_id: 10 });
  await settle();
  tree = ui.render();
  assert.doesNotMatch(JSON.stringify(tree), /Confirmed received/);
  assert.match(JSON.stringify(tree), /Unable to mark this roster as seen/);

  sign(tree).onClick();
  ui.writes[1].resolve({ status: 'ACKNOWLEDGED', period_id: 9 });
  await settle();
  assert.doesNotMatch(JSON.stringify(ui.render()), /Confirmed received/, 'A POST receipt alone is not proof of the current roster');
  ui.reads[1].resolve(roster([shift(original, { is_acknowledged: true })]));
  await settle();
  assert.match(JSON.stringify(ui.render()), /Confirmed received/);
  ui.unmount();
});

test('a stale publication reloads changed shifts without making another write', async () => {
  const ui = mountedUi();
  ui.render();
  ui.reads[0].resolve(roster());
  await settle();
  sign(openReview(ui)).onClick();
  ui.writes[0].reject({ status: 409, payload: { detail: 'Private raw payload' } });
  await settle();
  assert.equal(ui.reads.length, 2);
  let tree = ui.render();
  assert.match(JSON.stringify(tree), /This roster changed/);
  assert.doesNotMatch(JSON.stringify(tree), /Private raw payload|Confirmed received/);
  assert.equal(sign(tree), undefined);
  ui.reads[1].resolve(roster([shift(revision, { assignment_id: 2, slot_date: '2026-12-04',
    start_time: '22:00:00', end_time: '06:00:00' })]));
  await settle();
  tree = ui.render();
  assert.equal(sign(tree), undefined, 'The worker must reopen the newer publication');
  assert.equal(review(tree)['aria-expanded'], false);
  assert.deepEqual(visibleShifts(tree), []);
  assert.equal(ui.writes.length, 1);
  tree = openReview(ui, tree);
  assert.deepEqual(visibleShifts(tree), ['Fri, 4 Dec 2026 · 10:00 PM – 6:00 AM (next day) · pharmacist']);
  assert.doesNotMatch(JSON.stringify(tree), /9:00 AM/);
  sign(tree).onClick();
  assert.equal(ui.writes[1].body.published_at, revision);
  ui.writes[1].resolve({ status: 'ACKNOWLEDGED', period_id: 9 });
  await settle();
  ui.reads[2].resolve(roster([shift(revision, { is_acknowledged: true })]));
  await settle();
  assert.match(JSON.stringify(ui.render()), /Confirmed received/);
  ui.unmount();
});

test('scope denial drops old actions; malformed data is recoverable, and archive has no action', async () => {
  const ui = mountedUi();
  ui.render();
  ui.reads[0].resolve(roster());
  await settle();
  sign(openReview(ui)).onClick();
  ui.writes[0].reject({ status: 403, payload: { detail: 'Private raw payload' } });
  await settle();
  let tree = ui.render();
  assert.equal(sign(tree), undefined);
  assert.match(JSON.stringify(tree), /no longer available to you/);
  assert.doesNotMatch(JSON.stringify(tree), /Private raw payload/);

  nodes(tree, 'Alert')[0].action.props.onClick();
  ui.reads[1].resolve(roster([shift(null)]));
  await settle();
  tree = ui.render();
  assert.equal(sign(tree), undefined);
  assert.match(JSON.stringify(tree), /Unable to check published roster acknowledgements/);
  nodes(tree, 'Alert')[0].action.props.onClick();
  ui.reads[2].resolve(roster([shift(null, { can_acknowledge: false })]));
  await settle();
  tree = ui.render();
  assert.match(JSON.stringify(tree), /Read-only archive/);
  assert.equal(sign(tree), undefined);
  ui.unmount();
});

test('account, site and week have distinct lifecycle keys and unmounted writes cannot update state', async () => {
  const ui = mountedUi();
  const first = ui.scope();
  assert.notEqual(first.key, ui.scope(8).key);
  assert.notEqual(first.key, ui.scope(7, new Date(2026, 11, 9, 12)).key);
  ui.setPersona('admin');
  assert.notEqual(first.key, ui.scope().key);
  ui.setPersona('staff');
  ui.render(first);
  ui.reads[0].resolve(roster());
  await settle();
  sign(openReview(ui, ui.render(first))).onClick();
  ui.setAccount(15);
  assert.notEqual(first.key, ui.scope().key);
  ui.setAccount(null);
  assert.equal(ui.scope(), null);
  ui.unmount();
  ui.writes[0].resolve({ status: 'ACKNOWLEDGED', period_id: 9 });
  await settle();
  assert.equal(ui.lateUpdates(), 0);

  const successor = mountedUi(15);
  successor.render();
  successor.reads[0].resolve(roster([shift()], 14));
  await settle();
  assert.equal(sign(successor.render()), undefined, 'Response of a different account is unusable');
  successor.unmount();

  const oldRead = mountedUi();
  oldRead.render();
  oldRead.unmount();
  oldRead.reads[0].resolve(roster());
  await settle();
  assert.equal(oldRead.lateUpdates(), 0);
});

test('the disclosure shows the exact scoped shifts before acknowledgement is offered', async () => {
  const ui = mountedUi();
  ui.render();
  ui.reads[0].resolve(roster([
    shift(),
    shift(original, { assignment_id: 2, slot_date: '2026-12-03', start_time: '09:30:15', end_time: '18:40' }),
    shift(original, { assignment_id: 3, pharmacy_id: 8, slot_date: '2026-12-05' }),
  ]));
  await settle();
  let tree = ui.render();
  assert.equal(sign(tree), undefined);
  const disclose = review(tree);
  assert.equal(disclose['aria-expanded'], false);
  assert.ok(nodes(tree, 'Box').some(({ id }) => id === disclose['aria-controls']));

  tree = openReview(ui, tree);
  assert.match(JSON.stringify(tree), /Your published shifts in pharmacy local time/);
  assert.deepEqual(visibleShifts(tree), [
    'Wed, 2 Dec 2026 · 9:00 AM – 5:00 PM · pharmacist', 'Thu, 3 Dec 2026 · 9:30 AM – 6:40 PM · pharmacist',
  ]);
  assert.ok(sign(tree));
  ui.unmount();
});

test('a held acknowledgement click from a replaced same-ID browser session cannot write', async () => {
  const ui = mountedUi();
  const before = ui.scope();
  ui.render(before);
  ui.reads[0].resolve(roster());
  await settle();
  const tree = openReview(ui, ui.render(before));
  const oldSessionClick = sign(tree).onClick;
  ui.replaceSession(false); // Cookie/session has changed, but no React remount or callback has run yet.
  oldSessionClick();
  assert.equal(ui.writes.length, 0, 'Even a same-worker/same-period held action cannot adopt a replacement session');
  assert.notEqual(ui.scope().key, before.key);
  assert.match(JSON.stringify(ui.render(before)), /Your session changed/);
  ui.unmount();
  oldSessionClick();
  assert.equal(ui.writes.length, 0);
  assert.equal(ui.lateUpdates(), 0);
});

test('a held click cannot outlive the review disclosure or component', async () => {
  const departed = mountedUi();
  departed.render();
  departed.reads[0].resolve(roster());
  await settle();
  const tree = openReview(departed);
  const closedClick = sign(tree).onClick;
  nodes(tree, 'Button').find(({ children }) => children === 'Hide published shifts').onClick();
  closedClick();
  assert.equal(departed.writes.length, 0, 'A closed disclosure invalidates its held action before rerender');
  const unmountedClick = sign(openReview(departed, departed.render())).onClick;
  departed.unmount();
  unmountedClick();
  assert.equal(departed.writes.length, 0, 'Unmount alone also invalidates a held click');
  assert.equal(departed.lateUpdates(), 0);
});

test('a late same-ID read from a replaced browser session cannot re-open the scoped roster', async () => {
  const ui = mountedUi();
  const before = ui.scope();
  ui.render(before);
  ui.replaceSession();
  ui.reads[0].resolve(roster());
  await settle();
  const tree = ui.render(before);
  assert.match(JSON.stringify(tree), /Your session changed/);
  assert.equal(review(tree), undefined);
  assert.equal(sign(tree), undefined);
  assert.equal(ui.reads.length, 1);
  ui.unmount();
});

test('a valid receipt cannot claim seen if republish wins the readback', async () => {
  const ui = mountedUi();
  ui.render();
  ui.reads[0].resolve(roster());
  await settle();
  sign(openReview(ui)).onClick();
  ui.writes[0].resolve({ status: 'ACKNOWLEDGED', period_id: 9 });
  await settle();
  assert.equal(ui.reads.length, 2);
  assert.doesNotMatch(JSON.stringify(ui.render()), /Confirmed received/);
  ui.reads[1].resolve(roster([shift(revision, { start_time: '11:00:00' })]));
  await settle();
  const tree = ui.render();
  assert.match(JSON.stringify(tree), /This roster changed/);
  assert.doesNotMatch(JSON.stringify(tree), /Confirmed received/);
  assert.equal(sign(tree), undefined);
  assert.deepEqual(visibleShifts(openReview(ui, tree)), ['Wed, 2 Dec 2026 · 11:00 AM – 5:00 PM · pharmacist']);
  ui.unmount();
});

test('a matching publication without a seen readback remains uncertain and never shows success', async () => {
  const ui = mountedUi();
  ui.render();
  ui.reads[0].resolve(roster());
  await settle();
  sign(openReview(ui)).onClick();
  ui.writes[0].resolve({ status: 'ACKNOWLEDGED', period_id: 9 });
  await settle();
  assert.equal(ui.reads.length, 2);
  ui.reads[1].resolve(roster());
  await settle();
  const tree = ui.render();
  assert.match(JSON.stringify(tree), /Could not confirm this roster was marked as seen/);
  assert.doesNotMatch(JSON.stringify(tree), /Confirmed received/);
  assert.equal(sign(tree), undefined);
  ui.unmount();
});

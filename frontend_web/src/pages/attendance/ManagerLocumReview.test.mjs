import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const locum = {
  provisional_id: 71, session_id: 81, worker_id: 17,
  worker_name: 'Verified Locum', worker_email: 'locum@example.test',
  started_at: '2026-10-29T08:00:00+10:00', ended_at: '2026-10-29T16:00:00+10:00',
  cover_type: 'UNBOOKED_LOCUM_COVER', source_membership: null,
  source_pharmacy: null, source_pharmacy_name: null,
  status: 'PENDING', decision_reason: null, created_at: '2026-10-29T08:00:00+10:00',
};

function nodes(node, type) {
  if (node == null || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(child => nodes(child, type));
  if (node.props?.hidden || (node.type === 'Dialog' && !node.props.open)) return [];
  return [...(node.type === type ? [node] : []), ...nodes(node.props?.children, type)];
}
function text(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(text).join(' ');
  if (typeof node !== 'object') return String(node);
  if (node.props?.hidden || (node.type === 'Dialog' && !node.props.open)) return '';
  return [node.props?.label, text(node.props?.children)].filter(value => value != null).join(' ');
}

async function review(rows = [locum], multi = false, actions = {}, resolvedTimezone = undefined) {
  const state = [], deps = [], memo = [], calls = [], fallbacks = [];
  let cursor = 0, dirty = true, effects = [], tree, sessionGeneration = 0, reloads = 0;
  const watchers = new Set();
  const equal = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], value => {
        const next = typeof value === 'function' ? value(state[index]) : value;
        if (!Object.is(next, state[index])) { state[index] = next; dirty = true; }
      }];
    },
    useRef(initial) { const index = cursor++; return state[index] ??= { current: initial }; },
    useMemo(fn, next) {
      const index = cursor++;
      if (!equal(deps[index], next)) { deps[index] = next; memo[index] = fn(); }
      return memo[index];
    },
    useCallback(fn, next) { return hooks.useMemo(() => fn, next); },
    useEffect(fn, next) {
      const index = cursor++;
      if (!equal(deps[index], next)) { deps[index] = next; effects.push(fn); }
    },
  };
  const names = new Proxy({}, { get: (_, name) => String(name) });
  const imports = {
    react: hooks, 'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    'react-router-dom': {
      useLocation: () => ({ pathname: '/dashboard/organization/manage-pharmacies/attendance-reviews', search: '', hash: '', state: null }),
      Link: 'Link', useNavigate: () => (target, options) => {
        assert.equal(target.pathname, '/dashboard/organization/manage-pharmacies/attendance-reviews', 'Unexpected manager navigation');
        assert.equal(target.search, '');
        assert.equal(target.hash, '');
        assert.equal(options.replace, true);
        assert.equal(options.state.attendanceSelection.userId, 41);
      },
      useParams: () => ({}), useSearchParams: () => [new URLSearchParams()],
    },
    '../../contexts/AuthContext': { useAuth: () => ({ user: { id: 41, role: 'PHARMACY_MANAGER' } }) },
    '@mui/material': names, 'lucide-react': names,
    '@chemisttasker/shared-core': {
      attendance: {
        async getManagerPending(id) { calls.push(['load', id]); return typeof rows === 'function' ? rows(id) : structuredClone(rows); },
        ...actions,
      },
      fetchPharmaciesService: async () => [{ id: 9, name: 'Cover Pharmacy', resolvedTimezone }, ...(multi ? [{ id: 10, name: 'Second Pharmacy' }] : [])],
      formatAttendanceMinutes: minutes => `${Math.floor(minutes / 60)}h ${minutes % 60}m`,
    },
    '../../../landing_next/shared/browser-session': {
      getSessionGeneration: () => sessionGeneration,
      watchSession(fn) { watchers.add(fn); return () => watchers.delete(fn); },
    },
    '../../components/ui/PageHeader': 'PageHeader', './KioskEvidenceReview': 'KioskEvidenceReview', './ManagerWorkerPins': 'ManagerWorkerPins',
    '../../components/dashboard/DashboardContentState': 'DashboardContentState',
    '../../components/ui/InitialsAvatar': { InitialsAvatar: 'InitialsAvatar' },
    '../../components/ui/Pill': { Pill: 'Pill' },
  };
  function load(relative) {
    const { outputText } = ts.transpileModule(readFileSync(new URL(relative, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    const exports = {};
    vm.runInNewContext(outputText, { exports, console, window: { location: { reload() { reloads++; } } }, require(name) {
      if (name in imports) return imports[name];
      assert.ok(!name.startsWith('.'), `Unmocked manager dependency: ${name}`);
      return require(name);
    } });
    return exports;
  }
  const { humanizeEnum } = load('../../utils/labels.ts');
  imports['../../utils/labels'] = { humanizeEnum(value) { fallbacks.push(value); return humanizeEnum(value); } };
  imports['@chemisttasker/shared-core'].canManageKioskDevices = () => true;
  imports['@chemisttasker/shared-core'].formatPharmacyShiftInstant =
    load('../../../../shared-core/src/domains/shifts/postingWindow.ts').formatPharmacyShiftInstant;
  imports['./correctionTimestamp'] = load('./correctionTimestamp.ts');
  imports['../../utils/dashboardPath'] = load('../../utils/dashboardPath.ts');
  const { default: Component } = load('./ManagerAttendanceReviewPage.tsx');
  async function flush() {
    for (let i = 0; i < 30; i++) {
      if (dirty) {
        cursor = 0; dirty = false;
        const entry = Component();
        assert.equal(typeof entry.type, 'function', 'Render the real attendance child returned by the manager route');
        assert.equal(entry.props.pinnedPharmacyId, null, 'Exercise workspace selection, not a pinned link');
        tree = entry.type(entry.props);
        const pending = effects; effects = []; pending.forEach(fn => fn());
      }
      await new Promise(setImmediate);
      if (!dirty && !effects.length) return;
    }
    assert.fail('Manager review effects did not settle');
  }
  await flush();
  assert.deepEqual(calls, [['load', 9]], 'Exercise the real pharmacy-scoped pending-list load');
  return {
    fallbacks, calls, flush, replaceSession() { sessionGeneration++; watchers.forEach(fn => fn()); },
    get reloads() { return reloads; }, get tree() { return tree; },
    async open(action) {
      const control = nodes(tree, 'Button').find(node => new RegExp(`^${action}$`, 'i').test(text(node).trim()));
      assert.ok(control, `Missing ${action} action: ${text(tree)}`);
      assert.ok(!control.props.disabled, `${action} must stay available`);
      control.props.onClick(); await flush();
      const dialogs = nodes(tree, 'Dialog');
      assert.equal(dialogs.length, 1); assert.match(text(dialogs[0]), new RegExp(action, 'i'));
    },
  };
}

test('unbooked manager row uses the explicit Unbooked locum cover label rather than the enum fallback', async () => {
  const ui = await review();
  assert.ok(nodes(ui.tree, 'Pill').some(node => /^Unbooked locum cover$/i.test(node.props.label)));
  // The fallback happens to produce the same words; it still lacks the dedicated hint.
  assert.ok(!ui.fallbacks.includes(locum.cover_type), 'UNBOOKED_LOCUM_COVER needs a dedicated COVER_TYPES entry');
});

test('unbooked manager row explains no booking and approval before payable', async () => {
  const ui = await review();
  const copy = [text(ui.tree), ...nodes(ui.tree, 'Pill').map(node => node.props.title || '')].join(' ');
  assert.match(copy, /no booking/i);
  assert.match(copy, /before[\s\S]*payable/i);
});

test('unbooked manager row with null sources renders the worker without null or undefined text', async () => {
  const ui = await review();
  assert.match(text(ui.tree), /Verified Locum/);
  assert.match(text(ui.tree), /locum@example\.test/);
  assert.doesNotMatch(text(ui.tree), /\b(?:undefined|null)\b/i);
  assert.doesNotMatch(text(ui.tree), /usually at/i);
});

for (const action of ['Approve', 'Reject']) {
  test(`unbooked manager row keeps ${action} available and opens its decision dialog`, async () => {
    const ui = await review(); await ui.open(action);
    assert.match(text(nodes(ui.tree, 'Dialog')[0]), /Verified Locum/);
  });
}

test('an open locum session cannot be approved; chronology and rejection remain available', async () => {
  const writes = [];
  const ui = await review([{ ...locum, ended_at: null }], false, { approve: async (...args) => writes.push(args) });
  const approve = nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Approve');
  assert.ok(approve?.props.disabled);
  approve.props.onClick();
  await ui.flush();
  assert.match(text(ui.tree), /worker needs to clock out before you can approve/i);
  assert.ok(nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Clock times'));
  assert.equal(nodes(ui.tree, 'Dialog').length, 0);
  assert.deepEqual(writes, []);
  await ui.open('Reject');
});

test('authoritative pharmacy time retains overnight local dates; invalid history is not an open clock', async () => {
  const overnight = { ...locum, started_at: '2026-12-03T11:00:00Z', ended_at: '2026-12-03T18:00:00Z' };
  const ui = await review([overnight], false, {}, 'Australia/Sydney');
  assert.match(text(ui.tree), /Pharmacy local time/);
  assert.match(text(ui.tree), /3 Dec 2026.*10:00 pm AEDT.*4 Dec 2026.*5:00 am AEDT/i);
  assert.match(text(ui.tree), /Ready to review/);
  assert.doesNotMatch(text(ui.tree), /Australia\/Sydney/);
  const unavailable = await review([{ ...overnight, ended_at: '2026-12-03T10:00:00Z' }], false, {}, null);
  assert.match(text(unavailable.tree), /Pharmacy time zone unavailable.*shown in UTC/);
  assert.match(text(unavailable.tree), /Time unavailable/);
  assert.doesNotMatch(text(unavailable.tree), /In progress|Ready to review/);
  const legacy = await review([{ ...overnight, ended_at: 'invalid' }]);
  assert.match(text(legacy.tree), /Clock-out time unavailable.*Time unavailable/);
  assert.doesNotMatch(text(legacy.tree), /In progress|Needs clock-out/);
});

test('an uncertain write offers only readback and invalidates its held confirmation', async () => {
  const writes = [];
  const ui = await review([locum], false, { approve: async (...args) => {
    writes.push(args); throw new Error('Synthetic internal transport');
  } });
  await ui.open('Approve');
  const submit = nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Approve hours').props.onClick;
  await submit(); await ui.flush();
  assert.match(text(ui.tree), /Refresh this pharmacy.s list/);
  assert.doesNotMatch(text(ui.tree), /Synthetic internal transport|Approve hours/);
  await submit(); await ui.flush();
  assert.equal(writes.length, 1);
  const refresh = nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Refresh review list');
  refresh.props.onClick(); await ui.flush();
  assert.deepEqual(ui.calls, [['load', 9], ['load', 9]]);
  await submit(); await ui.flush();
  assert.equal(writes.length, 1);
});

test('a lost pharmacy grant removes retained worker details and rejects held decisions', async () => {
  let granted = true;
  const writes = [];
  const ui = await review(() => {
    if (!granted) throw { status: 403, message: 'Synthetic internal permission details' };
    return [locum];
  }, false, { reject: async (...args) => writes.push(args) });
  await ui.open('Reject');
  const oldReject = nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Reject hours');
  granted = false;
  nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Refresh').props.onClick();
  await ui.flush();
  await oldReject.props.onClick(); await ui.flush();
  assert.deepEqual(writes, []);
  assert.doesNotMatch(text(ui.tree), /Verified Locum|Synthetic internal permission details|Reject hours/);
  assert.ok(nodes(ui.tree, 'DashboardContentState').some(n => n.props.title === 'Attendance access is unavailable'));
});

test('a held confirmation cannot approve a session refreshed as still open', async () => {
  const writes = [];
  let pending = [locum];
  const ui = await review(() => structuredClone(pending), false, { approve: async (...args) => writes.push(args) });
  await ui.open('Approve');
  const oldSubmit = nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Approve hours');
  const refresh = nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Refresh');
  pending = [{ ...locum, ended_at: null }];
  refresh.props.onClick();
  oldSubmit.props.onClick();
  await ui.flush();
  oldSubmit.props.onClick();
  await ui.flush();
  assert.deepEqual(writes, []);
  assert.match(text(ui.tree), /worker needs to clock out before you can approve/i);
  assert.ok(nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Approve')?.props.disabled);
  pending = [locum];
  nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Refresh').props.onClick();
  await ui.flush();
  await ui.open('Approve');
  oldSubmit.props.onClick();
  assert.deepEqual(writes, [], 'Only a confirmation opened on the current closed read is actionable');
  nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Approve hours').props.onClick();
  await ui.flush();
  assert.equal(writes.length, 1);
});

for (const [coverType, label] of [
  ['UNROSTERED_LOCAL', 'Not on the roster'],
  ['CROSS_SITE_CHAIN', 'Cover from a sister store'],
  ['CROSS_SITE_ORG', 'Cover from your organisation'],
]) {
  test(`existing ${coverType} keeps its manager label and source pharmacy`, async () => {
    const ui = await review([{ ...locum, cover_type: coverType, source_membership: 4, source_pharmacy: 3, source_pharmacy_name: 'Home Pharmacy' }]);
    assert.ok(nodes(ui.tree, 'Pill').some(node => node.props.label === label));
    assert.match(text(ui.tree), /usually at Home Pharmacy/i);
    assert.ok(!ui.fallbacks.includes(coverType));
  });
}


test('unbooked manager row renders approval-before-payable guidance as visible text rather than a tooltip', async () => {
  const ui = await review();
  const row = nodes(ui.tree, 'Paper').find(node => node.props.variant === 'outlined' && text(node).includes(locum.worker_email));
  assert.ok(row, 'Unbooked worker must appear in a pending row');
  const copy = text(row); // Deliberately excludes title/tooltip props.
  assert.match(copy, /no booking/i);
  assert.match(copy, /approv(?:e|al)[\s\S]*before[\s\S]*payable/i);
});


const pharmacyPicker = ui => nodes(nodes(ui.tree, 'PageHeader')[0].props.actions, 'Select')[0];
const choose = (ui, id) => pharmacyPicker(ui).props.onChange({ target: { value: String(id) } });

test('manager review keeps the selected pharmacy when an earlier site response arrives late', async () => {
  let resolveA, resolveB;
  const a = new Promise(resolve => { resolveA = resolve; });
  const b = new Promise(resolve => { resolveB = resolve; });
  const ui = await review(id => id === 9 ? a : b, true);
  choose(ui, 10);
  await ui.flush();
  resolveB([{ ...locum, worker_name: 'Worker at second pharmacy' }]);
  await ui.flush();
  assert.match(text(ui.tree), /Worker at second pharmacy/);
  resolveA([{ ...locum, worker_name: 'Worker at first pharmacy' }]);
  await ui.flush();
  assert.equal(pharmacyPicker(ui).props.value, 10);
  assert.deepEqual(ui.calls, [['load', 9], ['load', 10]]);
  assert.doesNotMatch(text(ui.tree), /Worker at first pharmacy/);
  assert.match(text(ui.tree), /Worker at second pharmacy/);
});

test('switch clears old approval, hides raw errors and retries only the selected site', async () => {
  let rejectB, siteBRequests = 0;
  const b = new Promise((_, reject) => { rejectB = reject; });
  const a = { ...locum, worker_name: 'Worker at first pharmacy' };
  const second = { ...locum, worker_name: 'Worker at second pharmacy' };
  const ui = await review(id => id === 9 ? [a] : (++siteBRequests === 1 ? b : [second]), true);
  const oldApprove = nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Approve');
  assert.ok(oldApprove);
  await ui.open('Approve');
  choose(ui, 10);
  await ui.flush();
  assert.doesNotMatch(text(ui.tree), /Worker at first pharmacy/);
  oldApprove.props.onClick();
  await ui.flush();
  assert.equal(nodes(ui.tree, 'Dialog').some(n => n.props.open), false);
  rejectB(new Error('Internal upstream test detail'));
  await ui.flush();
  const state = nodes(ui.tree, 'DashboardContentState').find(n => n.props.kind === 'error' && n.props.actionLabel === 'Try again');
  assert.ok(state);
  assert.doesNotMatch(text(ui.tree), /Internal upstream test detail|Worker at first pharmacy/);
  state.props.onAction();
  await ui.flush();
  assert.match(text(ui.tree), /Worker at second pharmacy/);
  assert.deepEqual(ui.calls, [['load', 9], ['load', 10], ['load', 10]]);
  choose(ui, 9);
  await ui.flush();
  oldApprove.props.onClick();
  await ui.flush();
  assert.equal(nodes(ui.tree, 'Dialog').some(n => n.props.open), false, 'old A callback may not become valid when A is selected again');
});

test('pending results and row actions from a replaced browser session are ignored', async () => {
  let resolveA;
  const a = new Promise(resolve => { resolveA = resolve; });
  const ui = await review(() => a, true);
  const oldPicker = pharmacyPicker(ui);
  ui.replaceSession();
  resolveA([{ ...locum, worker_name: 'From the prior session' }]);
  await ui.flush();
  assert.doesNotMatch(text(ui.tree), /From the prior session/);
  oldPicker.props.onChange({ target: { value: '10' } });
  await ui.flush();
  assert.deepEqual(ui.calls, [['load', 9]]);
  assert.equal(nodes(ui.tree, 'DashboardContentState')[0].props.actionLabel, 'Reload');
});

test('a same-account session replacement hides previously loaded attendance and offers reload', async () => {
  const writes = [];
  const ui = await review([locum], true, { approve: async (...args) => { writes.push(args); } });
  await ui.open('Approve');
  const submit = nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Approve hours');
  assert.ok(submit);
  ui.replaceSession();
  await ui.flush();
  assert.equal(nodes(ui.tree, 'Dialog').length, 0);
  assert.doesNotMatch(text(ui.tree), /Approve hours/);
  const state = nodes(ui.tree, 'DashboardContentState')[0];
  assert.equal(state.props.title, 'Your session changed');
  await submit.props.onClick();
  assert.deepEqual(writes, []);
  state.props.onAction();
  assert.equal(ui.reloads, 1);
  assert.deepEqual(ui.calls, [['load', 9]]);
});


test('a confirmed attendance write is never redirected to another pharmacy or duplicated', async () => {
  let finish;
  const result = new Promise(resolve => { finish = resolve; });
  const writes = [];
  const ui = await review([locum], true, { approve: async (...args) => { writes.push(args); return result; } });
  await ui.open('Approve');
  const submit = nodes(ui.tree, 'Button').find(n => text(n).trim() === 'Approve hours');
  assert.ok(submit);
  void submit.props.onClick();
  void submit.props.onClick();
  await ui.flush();
  assert.equal(pharmacyPicker(ui).props.disabled, true);
  choose(ui, 10);
  await ui.flush();
  assert.equal(pharmacyPicker(ui).props.value, 9);
  assert.deepEqual(writes.map(([id]) => id), [locum.provisional_id]);
  finish();
  await ui.flush();
  assert.deepEqual(ui.calls, [['load', 9], ['load', 9]]);
  assert.equal(pharmacyPicker(ui).props.disabled, false);
  assert.match(text(ui.tree), /Approved hours for/);
  choose(ui, 10);
  await ui.flush();
  assert.equal(pharmacyPicker(ui).props.value, 10);
});

test('a delayed clock timeline cannot reopen after switching sites', async () => {
  let finish;
  const timeline = new Promise(resolve => { finish = resolve; });
  const ui = await review(id => id === 9 ? [locum] : [], true, { getManagerTimeline: () => timeline });
  await ui.open('Clock times');
  choose(ui, 10);
  await ui.flush();
  finish({ session_id: locum.session_id, pharmacy_id: 9, worker_name: 'Previous pharmacy timeline',
    pharmacy_name: 'Previous pharmacy', pharmacy_timezone: 'Australia/Brisbane', timeline: [] });
  await ui.flush();
  assert.equal(nodes(ui.tree, 'Dialog').some(n => n.props.open), false);
  assert.doesNotMatch(text(ui.tree), /Previous pharmacy timeline/);
});

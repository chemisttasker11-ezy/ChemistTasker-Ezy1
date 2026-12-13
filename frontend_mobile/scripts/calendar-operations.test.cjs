const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createHookScheduler, deferred, load, jsx } = require('./m4-notification-harness.cjs');
const dates = require('../node_modules/date-fns');
const rawText = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(rawText).join(' ') : node && typeof node === 'object' ? rawText(node.props?.children) : '';
const text = node => rawText(node).replace(/\s+/g, ' ').trim();
const { pharmacyCalendarToday } = load('../shared-core/src/domains/calendar/drafts.ts', {
  '../../transport/application': {},
});
const { ApiError } = load('../shared-core/src/transport/errors.ts', { '../domains/onboarding/ahpra': { reportAhpraError() {} } });
// Brisbane is already on 11 December while a UTC runner is still on the 10th.
const now = new Date('2026-12-10T15:15:00Z');
const day = '2026-12-11';
const scope = (id, extra = {}) => ({ id, pharmacy_id: id, name: `Calendar pharmacy ${id}`, timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: false, working_dates: null, ...extra });
const event = (id, title, date = day) => ({ id, title, date, all_day: true, source: 'manual', description: 'Calendar detail' });
const daily = (id, date = day, extra = {}) => ({ pharmacy_id: id, date, timezone: 'Australia/Brisbane', available_worker_count: 0, roster: [], approved_leave: [], cover: [], events: [], work_notes: [], ...extra });
const audit = (id, title) => ({ id, entity_type: 'event', entity_id: id + 10, actor_id: 1, action: 'delete', created_at: '2026-11-30T00:00:00Z', before: { title, description: 'Deleted detail' }, after: {} });

function harness({ operationsOnly = false } = {}) {
  const engine = createHookScheduler();
  const state = { user: { id: 1, role: 'PHARMACIST', memberships: [] }, session: 0, params: { pharmacy_id: '701', date: day },
    scopes: [], feed: [], members: [], readiness: [], daily: [], history: [], writes: [], alerts: [], denied: 0, operationScope: scope(701), date: day };
  const request = list => (...args) => { const pending = deferred(); state[list].push({ args, ...pending }); return pending.promise; };
  const core = {
    ...load('../shared-core/src/domains/calendar/presentation.ts', {}),
    getCalendarScopes: request('scopes'), getCalendarFeed: request('feed'), fetchMembershipsByPharmacy: request('members'),
    pharmacyCalendarToday: timezone => pharmacyCalendarToday(timezone, now),
    getCalendarDraftReadiness: (...args) => { state.readiness.push(args); return Promise.resolve({ days: [] }); },
    getCalendarDailyOverview: request('daily'), getCalendarHistory: request('history'),
    createCalendarEvent: request('writes'), updateCalendarEvent: request('writes'), deleteCalendarEvent: request('writes'),
    createWorkNote: request('writes'), updateWorkNote: request('writes'), deleteWorkNote: request('writes'), actOnWorkNote: request('writes'),
  };
  const native = { Alert: { alert: (...args) => state.alerts.push(args) }, Platform: { OS: 'android' }, ScrollView: 'ScrollView', View: 'View', TouchableOpacity: 'TouchableOpacity', StyleSheet: { create: value => value }, useWindowDimensions: () => ({ width: 390 }) };
  const paper = Object.fromEntries(['Button','Chip','Divider','HelperText','IconButton','Portal','Switch','Text','TextInput'].map(name => [name,name]));
  for (const [name, parts] of [['Card', ['Content']], ['Dialog', ['Title','ScrollArea','Actions']], ['Menu',['Item']]]) paper[name] = Object.assign(new String(name), Object.fromEntries(parts.map(part => [part, `${name}.${part}`])));
  paper.useTheme = () => ({ colors: { primary: 'blue', error: 'red' } });
  const router = { setParams: params => { state.params = { ...state.params, ...params }; }, push() {}, replace() {} };
  const modules = { react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': native, 'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog },
    'expo-router': { useFocusEffect: engine.useFocusEffect, useLocalSearchParams: () => state.params, useRouter: () => router },
    '@chemisttasker/shared-core': core, '@/constants/tokens': require('./tokens-fixture.cjs'), '@/context/AuthContext': { useAuth: () => ({ user: state.user }) },
    '@/utils/authSession': { getSessionGeneration: () => state.session },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Loading' },
  };
  const gate = load('roles/shared/calendar/CalendarScopeGate.tsx', modules).default;
  const operations = load('roles/shared/calendar/CalendarOperationsPanel.tsx', modules).default;
  const model = load('roles/shared/calendar/calendarModel.ts', { 'date-fns': dates }, { AbortController, AbortSignal });
  const screen = load('roles/shared/calendar/index.tsx', { ...modules, './CalendarScopeGate': { default: gate, __esModule: true }, './CalendarOperationsPanel': { default: operations, __esModule: true },
    // This harness covers Calendar scope and operations, not Planner child internals.
    './CalendarTargets': { default: 'CalendarTargets', __esModule: true },
    './CalendarWeekDrafts': { default: 'PlannerWeekDrafts', __esModule: true },
    './CalendarOccurrenceReassignment': { default: 'PlannerOccurrenceReassignment', __esModule: true },
    './calendarModel': model, 'date-fns': dates, 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/security/GuardedModal': { GuardedDatePickerModal: 'DatePicker', GuardedTimePickerModal: 'TimePicker' },
  }, { AbortController, AbortSignal }).default;
  const onDenied = async () => { state.denied++; };
  const component = operationsOnly ? () => jsx(operations, { scope: state.operationScope, date: state.date, onDenied }, `${state.session}:${JSON.stringify(state.operationScope)}`) : screen;
  const settle = () => engine.settle(component);
  const button = async label => { const result = (await settle()).find(node => node.type === 'Button' && text(node) === label); assert.ok(result, `button ${label}`); return result; };
  const press = async label => { const found = await button(label); assert.notEqual(found.props.disabled, true); found.props.onPress(); return settle(); };
  const finishPending = () => {
    state.feed.forEach(row => row.resolve({ events: [], work_notes: [] }));
    state.members.forEach(row => row.resolve([])); state.writes.forEach(row => row.resolve({}));
  };
  return { state, settle, button, press, unmount: () => { engine.unmount(); finishPending(); }, async focus() { await settle(); engine.focus(); return settle(); }, blur: engine.blur };
}

test('actual native booked calendar uses server scope, filters working days and offers no writes or directory/history access', async () => {
  const h = harness(); await h.focus();
  h.state.scopes[0].resolve([scope(701, { can_manage: false, can_write_notes: false, working_dates: [day] })]); await h.settle();
  assert.equal(h.state.feed.length, 1); assert.equal(h.state.feed[0].args[0].pharmacy_id, 701);
  h.state.feed[0].resolve({ events: [event(1, 'Booked working-day handover'), event(2, 'Another private day', '2000-01-01'), { ...event(3, 'Private birthday'), source: 'birthday' }], work_notes: [] });
  const tree = await h.settle();
  assert.match(text(tree), /Booked working-day handover/); assert.match(text(tree), /Read-only calendar/);
  assert.doesNotMatch(text(tree), /Another private day|Private birthday/);
  assert.equal((await h.button('Add Event')).props.disabled, true);
  assert.equal((await h.button('Add Work Note')).props.disabled, true);
  // A captured/disabled control still has a handler; invoking it cannot open an editor.
  (await h.button('Add Event')).props.onPress();
  assert.equal((await h.settle()).filter(node => String(node.type) === 'Dialog' && node.props.visible).length, 0);
  assert.equal(h.state.readiness.length, 0, 'read-only bookings must not request manager draft readiness');
  assert.equal(tree.some(node => node.type === 'PlannerWeekDrafts'), false);
  assert.doesNotMatch(text(tree), /KPIs/);
  assert.equal(h.state.members.length, 0); assert.equal(h.state.daily.length, 0); assert.equal(h.state.history.length, 0); assert.equal(h.state.writes.length, 0);
  h.unmount();
});

test('native account change discards old calendar authority before late responses and retry uses the new account', async () => {
  const h = harness(); await h.focus();
  h.state.user = { id: 2, role: 'OTHER_STAFF', memberships: [] }; await h.settle();
  assert.equal(h.state.scopes.length, 2);
  h.state.scopes[0].resolve([scope(701, { name: 'Former account pharmacy' })]);
  assert.doesNotMatch(text(await h.settle()), /Former account pharmacy/);
  assert.equal(h.state.feed.length, 0);
  h.state.scopes[1].reject(new Error('Unavailable')); assert.match(text(await h.settle()), /could not be checked/);
  await h.press('Retry'); h.state.scopes[2].resolve([]);
  assert.match(text(await h.settle()), /No pharmacy calendar is available/); assert.equal(h.state.writes.length, 0);
  h.unmount();
});

test('native delayed delete confirmation cannot write after the selected pharmacy changes', async () => {
  const h = harness(); await h.focus();
  h.state.scopes[0].resolve([scope(701), scope(702, { can_manage: false, can_write_notes: false, working_dates: [day] })]); await h.settle();
  h.state.members[0].resolve([]); h.state.feed[0].resolve({ events: [event(1, 'Original event')], work_notes: [] });
  let tree = await h.settle(); const card = tree.find(node => node.type === 'TouchableOpacity' && text(node).includes('Original event')); assert.ok(card); card.props.onPress();
  await h.press('Delete'); const callback = h.state.alerts[0][2].find(row => row.text === 'Delete').onPress;
  h.state.params = { ...h.state.params, pharmacy_id: '702' }; await h.settle();
  await callback(); assert.equal(h.state.writes.length, 0);
  assert.equal(h.state.members.length, 1, 'read-only outside pharmacy never requests its staff directory');
  h.state.feed.at(-1).resolve({ events: [event(2, 'Current booked event')], work_notes: [] });
  tree = await h.settle(); assert.doesNotMatch(text(tree), /Original event/); assert.match(text(tree), /Current booked event/);
  h.unmount();
});

test('native daily and audit panels show deletion details, retry older pages and clear revoked scope', async () => {
  const h = harness({ operationsOnly: true }); h.state.operationScope = scope(701, { can_daily_overview: true }); await h.settle();
  h.state.daily[0].resolve(daily(701, day, { available_worker_count: 1 }));
  assert.match(text(await h.settle()), /1 available worker/);
  await h.press('Show calendar history'); h.state.history[0].resolve({ results: [audit(100, 'Deleted native event')], next_before: 90 });
  assert.match(text(await h.settle()), /Deleted: Deleted native event/);
  await h.press('Recorded values before and after'); assert.match(text(await h.settle()), /Before: Deleted detail/);
  await h.press('Load older changes'); h.state.history[1].reject(new Error('Unavailable'));
  assert.match(text(await h.settle()), /could not be loaded/); assert.match(text(await h.settle()), /Deleted: Deleted native event/);
  await h.press('Retry history'); assert.equal(h.state.history[2].args[1], 90);
  h.state.history[2].resolve({ results: [audit(89, 'Earlier native deletion')], next_before: 80 });
  assert.match(text(await h.settle()), /Earlier native deletion/);
  await h.press('Load older changes'); h.state.history[3].reject(Object.assign(new Error('Denied'), { status: 403 }));
  assert.doesNotMatch(text(await h.settle()), /Deleted native event|Earlier native deletion/); assert.equal(h.state.denied, 1);
  h.state.operationScope = scope(702, { can_manage: false, can_write_notes: false, can_daily_overview: false, working_dates: [day] });
  assert.doesNotMatch(text(await h.settle()), /1 available worker|Calendar history/);
  h.unmount();
});

test('native daily data rechecks exact target/date and ignores the previous day after query change', async () => {
  const h = harness({ operationsOnly: true }); h.state.operationScope = scope(701, { can_daily_overview: true }); await h.settle();
  // Change the query relative to the fixture’s pharmacy day.
  h.state.date = dates.format(dates.addDays(dates.parseISO(day), 1), 'yyyy-MM-dd');
  assert.notEqual(h.state.date, day); await h.settle();
  assert.equal(h.state.daily.length, 2, 'the changed civil day issues a separate request');
  h.state.daily[0].resolve(daily(701, day, { available_worker_count: 99 }));
  assert.doesNotMatch(text(await h.settle()), /99 available workers/);
  h.state.daily[1].resolve(daily(999, h.state.date));
  assert.match(text(await h.settle()), /could not be loaded/);
  await h.press('Retry daily overview'); h.state.daily[2].resolve(daily(701, h.state.date, { available_worker_count: 2 }));
  assert.match(text(await h.settle()), /2 available workers/); h.unmount();
});

test('native KPI entry shares the selected pharmacy but remains separate from the weekly planner', async () => {
  const h = harness(); await h.focus();
  h.state.scopes[0].resolve([scope(701)]); await h.settle();
  h.state.members[0].resolve([]); h.state.feed[0].resolve({ events: [], work_notes: [] });
  const kpis = await h.press('KPIs');
  assert.equal(kpis.find(node => node.type === 'CalendarTargets')?.props.pharmacy, 701);
  assert.equal(kpis.some(node => node.type === 'PlannerWeekDrafts'), false);
  const planner = await h.press('Planner');
  assert.equal(planner.some(node => node.type === 'CalendarTargets'), false);
  assert.equal(planner.some(node => node.type === 'PlannerWeekDrafts'), true);
  assert.equal((await h.press('Calendar')).some(node => node.type === 'PlannerWeekDrafts'), false);
  h.unmount();
});

function kpiHarness({ manager = false, crossBorder = false } = {}) {
  const engine = createHookScheduler();
  const core = load('../shared-core/src/domains/calendar/targets.ts', { '../../transport/application': {} });
  const state = {
    target: { id: 12, title: 'App sign-ups', unit: 'count', period: 'monthly',
      period_start: '2026-12-01', period_end: '2026-12-31', goal: '20', total: '14', mine: '2',
      can_record: true, can_manage: manager, can_adjust_next: true, status: 'active' },
    recordError: null, recording: [], managed: [], bulk: [], single: [], history: [], portfolio: [], announcements: [],
  };
  const stores = [{ id: 4, name: 'North Pharmacy', today: day }, { id: 6, name: 'Tweed Pharmacy', today: crossBorder ? '2026-12-12' : day }];
  const authority = () => {
    const row = state.target;
    const scoped = (id, name, values = {}) => ({ ...row, comparison_key: 'app-sign-ups', pharmacy_id: id, pharmacy_name: name, ...values });
    return [
      scoped(4, 'North Pharmacy'),
      scoped(6, 'Tweed Pharmacy', { id: 14, total: '16' }),
      scoped(7, 'Different period', { id: 18, period_start: '2026-11-01', period_end: '2026-11-30' }),
      scoped(8, 'Different unit', { id: 20, unit: 'aud' }),
    ];
  };
  const api = {
    ...core,
    ApiError,
    listTargets: async (_pharmacy, date) => ({ today: day, can_manage: manager,
      presets: [{ id: 'app', title: 'App sign-ups', unit: 'count', roles: ['ASSISTANT'] }],
      items: date === '2026-11-01' ? [{ ...state.target, period_start: '2026-11-01', period_end: '2026-11-30',
        status: 'completed', goal: '10', total: '7', can_record: false, can_manage: false }] : [state.target] }),
    listTargetPortfolio: async (date) => {
      state.portfolio.push(date);
      assert.equal(manager, true, 'staff should never fetch management portfolio');
      return { pharmacies: stores, items: authority() };
    },
    createTargetsForStores: async (...args) => { state.bulk.push(args); return { items: [{ id: 12, pharmacy_id: 4 }, { id: 14, pharmacy_id: 6 }] }; },
    createTarget: async (...args) => { state.single.push(args); return { id: 12 }; },
    manageTarget: async (pharmacy, target, input) => {
      state.managed.push([pharmacy, target, input]);
      if (input.action === 'adjust') state.target = { ...state.target, next_goal: { goal: input.goal, effective_on: '2027-01-01' } };
      if (input.action === 'pause') state.target = { ...state.target, status: 'paused', can_record: false };
      if (input.action === 'resume') state.target = { ...state.target, status: 'active', can_record: true };
      if (input.action === 'end') state.target = { ...state.target, status: 'ended', can_record: false, can_manage: false };
      return { id: target };
    },
    recordTargetContribution: async (...args) => {
      state.recording.push(args);
      if (state.recordError) {
        const error = state.recordError;
        state.recordError = null;
        throw error;
      }
      const amount = Number(args[2]);
      state.target = { ...state.target, total: String(Number(state.target.total) + amount), mine: String(Number(state.target.mine) + amount) };
      return { id: 1 };
    },
    listTargetContributions: async (...args) => {
      state.history.push(args);
      return { items: [{ id: 70, value: '7', actor: 'Test member', voided_at: null }] };
    },
  };
  const paper = Object.fromEntries(['Button','HelperText','ProgressBar','Text','TextInput'].map(name => [name, name]));
  paper.Card = Object.assign(new String('Card'), { Content: 'Card.Content' });
  paper.Checkbox = { Item: 'Checkbox.Item' };
  paper.Menu = Object.assign(({ anchor, visible, children }) => [anchor, ...(visible ? [children] : [])], { Item: 'Menu.Item' });
  paper.useTheme = () => ({ colors: { primary: 'blue' } });
  const screen = load('roles/shared/calendar/CalendarTargets.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { View: 'View', Platform: { OS: 'ios' },
      AccessibilityInfo: { announceForAccessibility: value => state.announcements.push(value) } },
    'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog }, 'expo-crypto': { randomUUID },
    '@chemisttasker/shared-core': api,
  }, { AbortController }).default;
  const settle = () => engine.settle(() => jsx(screen, { pharmacy: 4, name: 'North Pharmacy' }));
  const find = async (type, label) => (await settle()).find(node => node.type === type &&
    (node.props.label === label || node.props.title === label || node.props.accessibilityLabel === label || text(node) === label));
  const press = async (label, type = 'Button') => {
    const control = await find(type, label);
    assert.ok(control, label); assert.notEqual(control.props.disabled, true);
    control.props.onPress();
    return settle();
  };
  const enter = async (label, value) => {
    const input = await find('TextInput', label);
    assert.ok(input, label); assert.notEqual(input.props.disabled, true);
    input.props.onChangeText(value);
    return settle();
  };
  return { state, settle, find, press, enter, unmount: engine.unmount };
}

test('Expo KPI staff contribution keeps the two-tap default and announces the confirmed amount', async () => {
  const h = kpiHarness();
  assert.equal(await h.find('Button', 'Across stores'), undefined);
  assert.equal(await h.find('Button', 'Adjust goal'), undefined);
  assert.equal(await h.find('Button', 'Set target'), undefined);
  assert.deepEqual(h.state.portfolio, []);
  await h.press('Record contribution');
  assert.equal((await h.find('TextInput', 'Quantity')).props.value, '1');
  await h.press('Record');
  assert.equal(h.state.recording.length, 1);
  assert.ok(await h.find('Text', '15 / 20'));
  assert.equal((await h.find('Text', 'Recorded +1')).props.accessibilityLiveRegion, 'polite');
  assert.deepEqual(h.state.announcements, ['Recorded +1']);
  h.unmount();
});

test('Expo KPI restores an uncertain contribution after remount with the same store, amount, key and period', async () => {
  const h = kpiHarness();
  h.state.recordError = new ApiError('Unavailable', 503, null);
  await h.press('Record contribution');
  await h.enter('Quantity', '2');
  await h.press('Record');
  assert.equal(await h.find('Text', 'Recorded +2'), undefined);
  assert.equal((await h.find('TextInput', 'Quantity')).props.disabled, true);
  h.unmount();
  await h.press('Resume pending contribution');
  assert.equal((await h.find('TextInput', 'Quantity')).props.value, '2');
  assert.ok(await h.find('HelperText', 'Couldn’t confirm the contribution. Retrying won’t count it twice.'));
  await h.press('Retry contribution');
  assert.deepEqual(h.state.recording[0], h.state.recording[1]);
  assert.equal(h.state.recording[0][0], 4);
  assert.equal(h.state.recording[0][4], '2026-12-01');
  assert.ok(await h.find('Text', '16 / 20'));
  assert.ok(await h.find('Text', 'Recorded +2'));
  h.unmount();
});

test('Expo KPI shows a rejected contribution and sends a corrected amount with a new key', async () => {
  const h = kpiHarness();
  h.state.recordError = new ApiError('Choose a smaller quantity.', 400, null);
  await h.press('Record contribution');
  await h.enter('Quantity', '3');
  await h.press('Record');
  assert.ok(await h.find('HelperText', 'Choose a smaller quantity.'));
  await h.enter('Quantity', '2');
  await h.press('Record');
  assert.deepEqual(h.state.recording.map(args => args[2]), ['3', '2']);
  assert.notEqual(h.state.recording[0][3], h.state.recording[1][3]);
  assert.ok(await h.find('Text', 'Recorded +2'));
  h.unmount();
});

test('Expo KPI manager bulk creation defaults to this store and compares only equivalent periods', async () => {
  const h = kpiHarness({ manager: true });
  await h.press('Set target');
  await h.press('Stores: North Pharmacy');
  assert.equal((await h.find('Checkbox.Item', 'North Pharmacy')).props.status, 'checked');
  assert.equal((await h.find('Checkbox.Item', 'Tweed Pharmacy')).props.status, 'unchecked');
  await h.press('Tweed Pharmacy', 'Checkbox.Item');
  await h.press('Choose preset or custom KPI');
  await h.press('App sign-ups', 'Menu.Item');
  await h.enter('Target quantity', '20');
  await h.press('Save target');
  assert.equal(h.state.single.length, 0);
  assert.equal(h.state.bulk.length, 1);
  assert.deepEqual(Array.from(h.state.bulk[0][0]), [4, 6]);
  assert.equal(h.state.bulk[0][1].goal, '20');
  assert.ok(await h.find('Text', 'Target set for 2 stores.'));
  assert.ok(await h.find('Text', 'North Pharmacy'));
  assert.ok(await h.find('Text', 'Tweed Pharmacy'));
  assert.ok(await h.find('Text', '14 / 20 · 70%'));
  assert.ok(await h.find('Text', '16 / 20 · 80%'));
  assert.equal(await h.find('Text', 'Different period'), undefined);
  assert.equal(await h.find('Text', 'Different unit'), undefined);
  assert.equal(await h.find('Button', 'Record contribution'), undefined);
  h.unmount();
});

test('Expo KPI manager lifecycle defaults to next period, confirms end, and keeps history visible', async () => {
  const h = kpiHarness({ manager: true });
  await h.press('Adjust goal');
  assert.equal((await h.find('Button', 'Next period')).props.accessibilityState.selected, true);
  await h.enter('New goal', '24');
  await h.press('Save goal');
  await h.press('Pause target');
  assert.equal(await h.find('Button', 'Record contribution'), undefined);
  await h.press('Resume target');
  assert.ok(await h.find('Button', 'Record contribution'));
  await h.press('End target');
  assert.equal(h.state.managed.length, 3);
  await h.press('Confirm end target');
  assert.deepEqual(h.state.managed.map(([, , input]) => input.action), ['adjust', 'pause', 'resume', 'end']);
  assert.equal(h.state.managed[0][2].effective, 'next');
  assert.equal(h.state.managed[0][2].goal, '24');
  assert.equal(await h.find('Button', 'Record contribution'), undefined);
  assert.ok(await h.find('Text', 'Target ended. History is still available.'));
  await h.enter('View targets on (YYYY-MM-DD)', '2026-11-01');
  await h.press('View date');
  assert.ok(await h.find('Text', '7 / 10'));
  assert.equal(await h.find('Button', 'Adjust goal'), undefined);
  await h.press('History');
  assert.deepEqual(h.state.history, [[4, 12, '2026-11-01']]);
  assert.ok(await h.find('Text', '7 · Test member'));
  h.unmount();
});

test('Expo multi-store setup explains the later pharmacy-local start date before submitting', async () => {
  const h = kpiHarness({ manager: true, crossBorder: true });
  await h.press('Set target');
  await h.press('Stores: North Pharmacy');
  await h.press('Tweed Pharmacy', 'Checkbox.Item');
  await h.press('Choose preset or custom KPI');
  await h.press('App sign-ups', 'Menu.Item');
  await h.enter('Target quantity', '20');
  assert.equal((await h.find('Button', 'Save target')).props.disabled, true);
  assert.match(text(await h.settle()), /Choose 12 Dec 2026 or later for these stores/);
  await h.enter('Start date (YYYY-MM-DD)', '2026-12-12');
  await h.press('Save target');
  assert.deepEqual(Array.from(h.state.bulk[0][0]), [4, 6]);
  assert.equal(h.state.bulk[0][1].starts_on, '2026-12-12');
  h.unmount();
});

function plannerHarness() {
  const engine = createHookScheduler();
  let draft = { id: 13, revision: 1, date: day, title: 'Count stock', body: '', assignee_ids: [41],
    recurrence: { freq: 'WEEKLY', interval: 2, byweekday: [4], until_date: '2026-12-31' } };
  const writes = [];
  const paper = Object.fromEntries(['Button', 'Chip', 'HelperText', 'Portal', 'Text', 'TextInput'].map(name => [name, name]));
  paper.Card = { Content: 'Card.Content' };
  paper.Checkbox = { Item: 'Checkbox.Item' };
  paper.Dialog = { Title: 'Dialog.Title', Actions: 'Dialog.Actions', ScrollArea: 'Dialog.ScrollArea' };
  paper.useTheme = () => ({ colors: {} });
  const screen = load('roles/shared/calendar/CalendarWeekDrafts.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': { ScrollView: 'ScrollView', View: 'View' },
    'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog }, 'date-fns': dates,
    '@chemisttasker/shared-core': {
      ApiError, getCalendarDrafts: async () => ({ items: [draft] }), getCalendarTaskStarters: async () => ({ items: [] }),
      getCalendarWeekSummary: async () => null,
      updateCalendarDraft: async (_pharmacy, _id, fields) => {
        writes.push(fields);
        draft = { ...draft, ...fields };
        return draft;
      },
    },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Loading' },
    './calendarModel': { withCalendarRequestBudget: work => work() },
  }, { AbortController }).default;
  const props = { pharmacy: 4, pharmacyName: 'North Pharmacy', week: '2026-12-07', date: day,
    members: [{ id: 41, label: 'Alex Smith' }, { id: 42, label: 'Sam Lee' }], directoryReady: true, isCurrent: () => true };
  const find = async (type, label) => {
    const nodes = await engine.settle(() => jsx(screen, props));
    const control = nodes.find(node => node.type === type &&
      (node.props.label === label || node.props.accessibilityLabel === label || text(node) === label));
    assert.ok(control, label);
    return control.props;
  };
  const press = async (label, type = 'Button') => {
    const control = await find(type, label);
    assert.notEqual(control.disabled, true);
    control.onPress();
  };
  return { find, press, writes, unmount: engine.unmount };
}

test('Expo draft repeat end date is preserved when switching frequency, validated, and removable', async () => {
  const h = plannerHarness();
  const end = () => h.find('TextInput', 'Repeat until (optional) YYYY-MM-DD');
  await h.press('Edit draft Count stock');
  assert.equal((await end()).value, '2026-12-31');
  await h.press('Daily', 'Chip');
  assert.equal((await end()).value, '2026-12-31');
  (await end()).onChangeText('2026-12-10');
  assert.equal((await h.find('Button', 'Save draft')).disabled, true);
  (await end()).onChangeText('2026-12-20');
  await h.press('Save draft');
  await h.press('Edit draft Count stock');
  assert.equal((await end()).value, '2026-12-20');
  (await end()).onChangeText('');
  await h.press('Save draft');
  await h.find('Button', 'Edit draft Count stock');
  assert.deepEqual(h.writes.map(({ recurrence }) => JSON.parse(JSON.stringify(recurrence))), [
    { freq: 'DAILY', interval: 2, byweekday: [4], until_date: '2026-12-20' },
    { freq: 'DAILY', interval: 2, byweekday: [4] },
  ]);
  h.unmount();
});

test('Expo draft assignee rows expose labelled checkboxes and toggle their assignment', async () => {
  const h = plannerHarness();
  await h.press('Edit draft Count stock');
  assert.equal((await h.find('Checkbox.Item', 'Alex Smith')).status, 'checked');
  assert.equal((await h.find('Checkbox.Item', 'Sam Lee')).status, 'unchecked');
  await h.press('Sam Lee', 'Checkbox.Item');
  assert.equal((await h.find('Checkbox.Item', 'Sam Lee')).status, 'checked');
  await h.press('Save draft');
  assert.deepEqual(Array.from(h.writes[0].assignee_ids), [41, 42]);
  h.unmount();
});

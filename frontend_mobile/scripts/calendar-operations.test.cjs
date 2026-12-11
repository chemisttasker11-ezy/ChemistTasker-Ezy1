const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, deferred, load, jsx } = require('./m4-notification-harness.cjs');
const dates = require('../node_modules/date-fns');
const rawText = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(rawText).join(' ') : node && typeof node === 'object' ? rawText(node.props?.children) : '';
const text = node => rawText(node).replace(/\s+/g, ' ').trim();
const { pharmacyCalendarToday } = load('../shared-core/src/domains/calendar/drafts.ts', {
  '../../transport/application': {},
});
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
  const modules = { react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': native, 'react-native-paper': paper,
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

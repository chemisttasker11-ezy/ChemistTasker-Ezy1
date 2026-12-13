// M4-08: execute the real calendar hook and Vite/admin wrappers, not source-text checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import moment from 'moment';
import { Calendar, momentLocalizer } from 'react-big-calendar';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
// Set the test zone before importing dayjs or any production date modules.
process.env.TZ ||= 'Australia/Brisbane';
const { default: dayjs } = await import('dayjs');
const { default: utc } = await import('dayjs/plugin/utc.js');
dayjs.extend(utc);

function execute(file, imports, globals = {}) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const transpiled = ts.transpileModule(source, { fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(transpiled, {
    module, exports: module.exports, console, URLSearchParams, Date, Map, Set, Error,
    setTimeout, clearTimeout, ...globals,
    require(name) {
      if (!Object.prototype.hasOwnProperty.call(imports, name)) throw new Error('Unmocked import: ' + name + ' in ' + file);
      const value = imports[name];
      return value && typeof value === 'object' && 'default' in value && !value.__esModule
        ? { __esModule: true, ...value } : value;
    },
  }, { filename: file });
  return module.exports;
}
const slotDomain = execute('../../../shared-core/src/domains/shifts/draftSlots.ts', {});
const publicationPolicy = execute('../../../shared-core/src/domains/organizations/regionalEscalation.ts', {
  '../../transport/application': {},
});
const postingWindow = execute('../../../shared-core/src/domains/shifts/postingWindow.ts', {});
const remainingWork = execute('../../../shared-core/src/domains/shifts/remainingWork.ts', {});
const privateDrafts = execute('../../../shared-core/src/domains/shifts/privateDrafts.ts', { '../../transport/operational': {} });
const commercialRates = execute('../../../shared-core/src/domains/shifts/commercialRates.ts', {});
const namedPostHelpers = execute('../../../shared-core/src/domains/shifts/namedPatterns.ts', {});
const shiftContext = execute('../../../shared-core/src/domains/shifts/context.ts', { '../../skills': {} });
const visibilityDomain = execute('../../../shared-core/src/domains/shifts/visibility.ts', { './context': shiftContext });
const posting = execute('../../../shared-core/src/domains/shifts/postingDraft.ts', {
  './draftSlots': slotDomain, './visibility': { isPrivateShiftBooking: () => false },
  './mappers': { mapShift: value => value },
  './commercialRates': execute('../../../shared-core/src/domains/shifts/commercialRates.ts', {}),
});
const core = { ...postingWindow, ...remainingWork, expandShiftDraftSlots: slotDomain.expandShiftDraftSlots,
  isValidShiftPostingTimeRange: posting.isValidShiftPostingTimeRange,
  ORG_ROLES: [], getPharmacyHoursForDate: (_pharmacy, _date, fallback) =>
    ({ ...fallback, closed: false, label: '', isPublicHoliday: false, holidayNeedsReview: false,
      holidayStatus: '', partDayWindows: [] }) };
const helpers = execute('./helpers.ts', {
  dayjs, moment,
  'react-big-calendar': { momentLocalizer },
  '@chemisttasker/shared-core': core,
});
const visibilityStep = execute('./PostShiftVisibilityStep.tsx', {
  'react/jsx-runtime': { jsx: (type, props, key) => ({ type, props, key }),
    jsxs: (type, props, key) => ({ type, props, key }), Fragment: 'Fragment' },
  '@mui/material': Object.fromEntries('Alert Box ButtonBase Chip MenuItem Stack Switch TextField ToggleButton ToggleButtonGroup Typography'
    .split(' ').map(name => [name, name])),
  '@chemisttasker/shared-core': core,
  'lucide-react': { Check: 'Check' },
  './PostShiftDetailsStep': { StepSection: 'StepSection' },
  dayjs,
});
function harness() {
  const values = [];
  let index = 0;
  const react = {
    useState(initial) {
      const slot = index++;
      if (!(slot in values)) values[slot] = typeof initial === 'function' ? initial() : initial;
      return [values[slot], next => {
        values[slot] = typeof next === 'function' ? next(values[slot]) : next;
      }];
    },
    useMemo(fn) { index++; return fn(); },
    useCallback(fn) { index++; return fn; },
    useEffect() { index++; },
  };
  const hooks = execute('./useShiftTimetable.ts', {
    react: { __esModule: true, default: react, ...react }, dayjs, 'dayjs/plugin/utc': utc,
    '@chemisttasker/shared-core': core, './helpers': helpers,
  });
  return {
    render(options = {}) {
      index = 0;
      return hooks.useShiftTimetable({ selectedPharmacy: undefined, editingShiftId: null,
        showSnackbar: () => {}, ...options });
    },
  };
}
function slot(date, startTime = '22:00', endTime = '06:00', extra = {}) {
  return { date, startTime, endTime, isRecurring: false, recurringDays: [],
    recurringEndDate: '', ...extra };
}
function local(event) {
  const date = value => [
    value.getUTCFullYear(), String(value.getUTCMonth()+1).padStart(2,'0'),
    String(value.getUTCDate()).padStart(2,'0')].join('-');
  const clock = value => [String(value.getUTCHours()).padStart(2,'0'),
    String(value.getUTCMinutes()).padStart(2,'0')].join(':');
  return { start: date(event.start) + 'T' + clock(event.start),
    end: date(event.end) + 'T' + clock(event.end) };
}
function inTimezone(zone, action) {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  try { action(); } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}
test('R: real hook projects overnight 22:00–06:00 into next calendar day, keeps 09:00–17:00', () =>
  inTimezone('Australia/Brisbane', () => {
    const host = harness();
    host.render().setSlots([slot('2026-07-10'), slot('2026-07-10', '09:00', '17:00')]);
    const state = host.render();
    assert.equal(state.calendarEvents.length, 2);
    assert.deepEqual(local(state.calendarEvents[0]), { start:'2026-07-10T09:00', end:'2026-07-10T17:00' });
    assert.deepEqual(local(state.calendarEvents[1]), { start:'2026-07-10T22:00', end:'2026-07-11T06:00' });
    for (const event of state.calendarEvents) assert.ok(event.end.getTime() > event.start.getTime());
    assert.deepEqual([...state.slots.map(s=>[s.date,s.startTime,s.endTime])],
      [['2026-07-10','22:00','06:00'],['2026-07-10','09:00','17:00']]);
    assert.deepEqual(Array.from(slotDomain.buildShiftDraftSlotPayload(state.slots, state.expandedSlots,
      state.expandedSlots.map(() => ({ rate: 67 }))), x=>[x.date,x.start_time,x.end_time]),
      [['2026-07-10','22:00','06:00'],['2026-07-10','09:00','17:00']]);
  }));
// Mount the production timetable step, including the real Calendar.onSelectEvent
// and rendered edit/add controls. The hook and domain expansion are never mocked.
const calendarStep = (() => {
  const mui = Object.fromEntries(
    'Alert Box Button Checkbox Chip FormControlLabel Grid IconButton Paper Stack Switch TextField Tooltip Typography'
      .split(' ').map(name => [name, name]));
  const icon = name => ({ __esModule: true, default: name });
  return execute('./PostShiftTimetableStep.tsx', {
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props: props || {} }),
      jsxs: (type, props) => ({ type, props: props || {} }), Fragment: 'Fragment' },
    '@mui/material': mui,
    '@mui/icons-material/Add': icon('AddIcon'),
    '@mui/icons-material/Edit': icon('EditIcon'),
    '@mui/icons-material/Delete': icon('DeleteIcon'),
    '@mui/icons-material/Block': icon('BlockIcon'),
    'react-big-calendar': { Calendar: 'Calendar' },
    'react-big-calendar/lib/css/react-big-calendar.css': {},
    '@mui/x-date-pickers/LocalizationProvider': { LocalizationProvider: 'LocalizationProvider' },
    '@mui/x-date-pickers/AdapterDayjs': { AdapterDayjs: 'AdapterDayjs' },
    '@mui/x-date-pickers/DatePicker': { DatePicker: 'DatePicker' },
    dayjs, './helpers': helpers,
  }).default;
})();
function uiTreeNodes(node, predicate, out = []) {
  if (Array.isArray(node)) { node.forEach(x => uiTreeNodes(x, predicate, out)); return out; }
  if (!node || typeof node !== 'object') return out;
  if (predicate(node)) out.push(node);
  uiTreeNodes(node.props?.children, predicate, out);
  return out;
}
function drawCalendar(host) {
  return calendarStep({
    ...host.render(), isDarkMode: false, isEmbedded: false,
    flexibleTiming: false, setFlexibleTiming() {},
    singleUserOnly: false, setSingleUserOnly() {},
    error: '', showError() {},
  });
}
function clickCalendarEdit(host, index) {
  const controls = uiTreeNodes(drawCalendar(host),
    node => node.type === 'IconButton' && node.props['aria-label'] === 'Edit date');
  assert.ok(controls[index], 'real Edit date control for source slot ' + index);
  controls[index].props.onClick();
}
function clickCalendarSave(host) {
  const save = uiTreeNodes(drawCalendar(host), node =>
    node.type === 'Button' && node.props.children === 'Add date')[0];
  assert.ok(save, 'real Add date control must save the selected source');
  assert.equal(save.props.onClick(), true, 'future selected date must be accepted for saving');
}

test('R: recurrence projects each overnight occurrence; calendar selection edits and saves its source without losing daytime', () =>
  inTimezone('Australia/Brisbane', () => {
    const first = dayjs().startOf('day').add(1, 'day');
    const dates = [0, 1, 2].map(n => first.add(n, 'day').format('YYYY-MM-DD'));
    const days = [first.day(), first.add(1, 'day').day()];
    const host = harness();
    host.render().setSlots([
      slot(dates[0], '22:00', '06:00', { isRecurring:true, recurringDays:days,
        recurringEndDate:dates[1] }),
      slot(dates[2], '09:00', '17:00'),
    ]);
    const state = host.render();
    assert.equal(state.calendarEvents.length, 3);
    assert.deepEqual(Array.from(state.calendarEvents, event => local(event).end),
      [dates[1]+'T06:00', dates[2]+'T06:00', dates[2]+'T17:00']);
    assert.deepEqual(Array.from(state.calendarEvents, event => ({...event.resource})),
      [{slotIndex:0,occurrenceIndex:0},{slotIndex:0,occurrenceIndex:1},
       {slotIndex:1,occurrenceIndex:0}]);
    assert.equal(new Set(state.calendarEvents.map(event => event.id)).size, 3);
    const tree = drawCalendar(host);
    const calendar = uiTreeNodes(tree, node => node.type === 'Calendar')[0];
    assert.ok(calendar, 'the actual calendar must render its public selection callback');
    const chosen = calendar.props.events[1];
    assert.deepEqual({...chosen.resource}, {slotIndex:0,occurrenceIndex:1});
    calendar.props.onSelectEvent(chosen);
    const selected = host.render();
    assert.equal(selected.slotDate, dates[0]);
    assert.equal(selected.slotStartTime, '22:00');
    assert.equal(selected.slotEndTime, '06:00');
    assert.equal(selected.isRecurring, true);
    assert.deepEqual(Array.from(selected.recurringDays), days);
    assert.equal(selected.recurringEndDate, dates[1]);
    assert.equal(selected.slots.length, 2, 'selection must not discard the recurring source');

    clickCalendarEdit(host, chosen.resource.slotIndex);
    const edited = host.render();
    assert.equal(edited.slots.length, 1);
    assert.equal(edited.slotDate, dates[0]);
    assert.equal(edited.slotStartTime, '22:00');
    assert.equal(edited.slotEndTime, '06:00');
    assert.deepEqual(Array.from(edited.slots, x=>[x.date,x.startTime,x.endTime]),
      [[dates[2],'09:00','17:00']], 'other source slot is untouched');
    assert.equal(edited.isRecurring, true);
    assert.deepEqual(Array.from(edited.recurringDays), days);
    assert.equal(edited.recurringEndDate, dates[1]);
    clickCalendarSave(host);
    let saved = host.render();
    assert.equal(saved.slots.length, 2);
    assert.deepEqual(Array.from(saved.expandedSlots, x=>[x.date,x.startTime,x.endTime]),
      [[dates[0],'22:00','06:00'],[dates[1],'22:00','06:00'],
       [dates[2],'09:00','17:00']], 'sorted calendar dates include both recurring dates and untouched daytime entry');
    const payload = slotDomain.buildShiftDraftSlotPayload(saved.slots, saved.expandedSlots,
      saved.expandedSlots.map(() => ({rate:67})));
    assert.deepEqual(Array.from(payload, x=>[x.date,x.start_time,x.end_time,x.is_recurring,x.recurring_end_date]),
      [[dates[2],'09:00','17:00',false,null],
       [dates[0],'22:00','06:00',true,dates[1]]],
      'posting payload stores original wall clocks and recurrence, not shifted preview end dates');

    // Restore the earlier explicit daytime-slot Edit date coverage, but
    // exercise the production control rather than calling handleEditSlot directly.
    const secondCalendar = uiTreeNodes(drawCalendar(host), node => node.type === 'Calendar')[0];
    const daytimeEvent = secondCalendar.props.events.find(e=>e.resource.slotIndex === 0);
    assert.ok(daytimeEvent);
    secondCalendar.props.onSelectEvent(daytimeEvent);
    const daytimeSelected = host.render();
    assert.equal(daytimeSelected.slotDate, dates[2]);
    assert.equal(daytimeSelected.slotStartTime, '09:00');
    assert.equal(daytimeSelected.slotEndTime, '17:00');
    clickCalendarEdit(host, daytimeEvent.resource.slotIndex);
    const daytimeEdited = host.render();
    assert.equal(daytimeEdited.slots.length, 1);
    assert.equal(daytimeEdited.slotDate, dates[2]);
    assert.equal(daytimeEdited.slotStartTime, '09:00');
    assert.equal(daytimeEdited.slotEndTime, '17:00');
    assert.deepEqual(Array.from(daytimeEdited.slots, x=>[x.date,x.startTime,x.endTime]),
      [[dates[0],'22:00','06:00']], 'editing daytime does not remove the recurring source');
    clickCalendarSave(host);
    saved = host.render();
    assert.deepEqual(Array.from(saved.expandedSlots, x=>[x.date,x.startTime,x.endTime]),
      [[dates[0],'22:00','06:00'],[dates[1],'22:00','06:00'],
       [dates[2],'09:00','17:00']], 'both saved sources remain in the final calendar');
  }));
test('C: posting validator rejects equal times and accepts overnight times', () => {
  assert.equal(posting.isValidShiftPostingTimeRange('22:00','22:00'), false);
  assert.equal(posting.isValidShiftPostingTimeRange('22:00','06:00'), true);
});

test('R: invalid clock/date entries do not crash the calendar', () => {
  const host = harness();
  host.render().setSlots([slot('not-a-date'), slot('2026-07-10','bogus','06:00'),
    slot('2026-07-10','09:00','09:00')]);
  assert.equal(host.render().calendarEvents.length, 0);
});

test('R: calendar day rollover across December and leap dates', () => {
    assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, process.env.TZ);
    for (const [date, expected] of [
      ['2026-12-31','2027-01-01T06:00'],
      ['2028-02-29','2028-03-01T06:00'],
    ]) {
      const host = harness(); host.render().setSlots([slot(date)]);
      assert.equal(local(host.render().calendarEvents[0]).end, expected);
    }
  });

test('R: DST spring-forward and fall-back preserve next calendar day 06:00, not a fixed duration', () => {
    assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, process.env.TZ);
    if (process.env.TZ === 'Australia/Sydney') {
      assert.equal(new Date(2026, 9, 4, 6).getTimezoneOffset(), -660);
      assert.equal(new Date(2026, 3, 5, 6).getTimezoneOffset(), -600);
    } else if (process.env.TZ === 'Australia/Brisbane') {
      assert.equal(new Date(2026, 9, 4, 6).getTimezoneOffset(), -600);
      assert.equal(new Date(2026, 3, 5, 6).getTimezoneOffset(), -600);
    }
    for (const [date, expected] of [
      ['2026-10-03','2026-10-04T06:00'],
      ['2026-04-04','2026-04-05T06:00'],
    ]) {
      const host = harness(); host.render().setSlots([slot(date)]);
      assert.equal(local(host.render().calendarEvents[0]).end, expected);
    }
  });
test('C: actual Vite owner/admin entry wrappers preserve the same shared PostShiftForm contract', () => {
  const jsx = (type, props) => ({ type, props });
  const hostImports = {
    react: { useCallback: fn => fn, useRef: value => ({ current: value }), useState: value => [value, () => {}] },
    '@chemisttasker/shared-core': { getApiConfig: () => ({ getSessionGeneration: () => 1 }) },
    '@mui/material': { Alert: 'Alert', Button: 'Button' },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-router-dom': { useNavigate:()=>() => {}, useLocation:()=>({search:'?date=2026-07-10',pathname:'/dashboard/owner/post-shift'}) },
    '../../../contexts/AuthContext': { useAuth:()=>({user:{id:22,role:'OWNER'},activePersona:'owner'}) },
    '../../../theme/sleekTheme': { useColorMode:()=>({mode:'light'}) },
    '../../../utils/apiClient': { default: {} },
    '../../../components/ui/PageHeader': { default:'PageHeader' },
    '../../../../shared/postShift/PostShiftForm': { default:'RealSharedPostShiftForm' },
    './ShiftsBoard/components/ShiftBoardPreview': { default:'ShiftBoardPreview' },
  };
  const owner=execute('../../src/pages/dashboard/sidebar/PostShiftPage.tsx',hostImports);
  const admin=execute('../../src/pages/dashboard/admin/AdminPostShiftPage.tsx',{
    'react/jsx-runtime':{jsx,jsxs:jsx},
    '@mui/material': { Alert: 'Alert', Button: 'Button', Stack: 'Stack', Typography: 'Typography' },
    'react-router-dom': { Link: 'Link' },
    '../../../constants/adminCapabilities': { ADMIN_CAPABILITY_MANAGE_ROSTER: 'MANAGE_ROSTER' },
    '../../../contexts/AdminScopeContext':{useAdminScope:()=>({ pharmacyId: 4 })},
    '../../../contexts/AuthContext': { useAuth: () => ({ hasCapability: (cap, site) => cap === 'MANAGE_ROSTER' && site === 4 }) },
    '../sidebar/PostShiftPage':owner,
  });
  const ownerElement=owner.default({});
  assert.equal(ownerElement.type,'RealSharedPostShiftForm');
  assert.equal(ownerElement.props.search,'?date=2026-07-10');
  const adminElement=admin.default();
  assert.equal(adminElement.type,owner.default);
  assert.equal(adminElement.type(adminElement.props).type,'RealSharedPostShiftForm');
});


function realPostShiftHost(persona, options = {}) {
  const fibers = new Map(), effects = [], submitted = [], completed = [], scrolled = [], templateKeys = [], navigation = [];
  let active = null, cursor = 0, search = '?context=initial', generation = 1;
  const pathname = persona === 'admin' ? '/dashboard/admin/4/post-shift' : `/dashboard/${persona}/post-shift`;
  let callback = options.ownerExpiry ? undefined : () => completed.push('original');
  const same = (a,b) => a && b && a.length === b.length && a.every((x,i) => x === b[i]);
  const react = {
    useState(initial) {
      const id = cursor++, fields = active.fields;
      if (!(id in fields)) fields[id] = { value: typeof initial === 'function' ? initial() : initial };
      return [fields[id].value, update => {
        fields[id].value = typeof update === 'function' ? update(fields[id].value) : update;
      }];
    },
    useRef(initial) {
      const id = cursor++, fields = active.fields;
      if (!(id in fields)) fields[id] = { current: initial };
      return fields[id];
    },
    useMemo(fn, deps) {
      const id = cursor++, fields = active.fields;
      if (!(id in fields) || !same(fields[id].deps, deps)) fields[id] = { value: fn(), deps };
      return fields[id].value;
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(effect, deps) {
      const id = cursor++, fiber = active, prev = fiber.effects.get(id);
      if (!prev || !same(prev.deps, deps)) effects.push(() => {
        prev?.cleanup?.();
        fiber.effects.set(id, { deps, cleanup: effect() });
      });
    },
  };
  react.default = react;
  const jsx = (type, props, key) => ({ type, props: props || {}, key });
  const fullReact = { __esModule: true, default: react, ...react };
  const timetable = execute('./useShiftTimetable.ts', {
    react: fullReact, dayjs, 'dayjs/plugin/utc': utc, './helpers': helpers,
    '@chemisttasker/shared-core': core,
  }, options.calendarClock ? { Date: options.calendarClock } : {});
  const pricing = ({ expandedSlots }) => {
    const defaults = {
      rateType: 'FLEXIBLE', paymentPreference: 'ABN', rateWeekday: '',
      rateSaturday: '', rateSunday: '', ratePublicHoliday: '',
      rateEarlyMorning: '', rateLateNight: '', ownerBonus: '',
      ftptPayMode: 'HOURLY', minHourly: '', maxHourly: '',
      minAnnual: '', maxAnnual: '', superPercent: '',
      locumSuperIncluded: true, savingPharmacyRates: false,
      slotRateRows: expandedSlots.map(() => ({ rate: '67.00', status: 'idle' })),
      ...options.pricing,
    };
    for (const key of Object.keys(defaults)) if (!key.startsWith('set')) {
      defaults['set' + key[0].toUpperCase() + key.slice(1)] = () => {};
    }
    return { ...defaults, pricingDefaultsReady: true, handleSlotRateChange() {}, handleSavePharmacyRateDefaults() {}, restoreSavedPricing() {} };
  };
  const display = name => ({ __esModule: true, default: name });
  const uiComponents = Object.fromEntries('Container Alert Box Button Checkbox FormControlLabel Paper Snackbar Stack TextField Typography'.split(' ').map(n => [n,n]));
  const shared = {
    ...core, ...posting, ...publicationPolicy, ...commercialRates, ...namedPostHelpers, ...privateDrafts,
    getApiConfig: () => ({ baseURL: 'https://example.test/api/v1', getSessionGeneration: () => generation }),
    createBrowserPostingPurchaseRecoveryStore: scope => ({ load: () => options.copyRecovery(scope) }),
    fetchPostingCopySeed: (source, site) => options.copySeed(source, site),
    shiftPostingPatterns: { get: (site, id) => options.pattern?.(site, id) },
    postingPurchaseDraftSignature: value => JSON.stringify(value),
    isPostingPurchaseId: value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value),
    privatePostingDrafts: { get: id => options.savedDraft?.(id) },
    buildShiftPostingPayload: posting.buildShiftPostingPayload,
    buildShiftPostingPreview: posting.buildShiftPostingPreview,
    haveShiftPostingSlotRatesChanged: posting.haveShiftPostingSlotRatesChanged,
    getShiftPostingOwnerAdjustedRate: posting.getShiftPostingOwnerAdjustedRate,
    normalizeWorkloadTags: (_registry, items) => items,
    normalizeShiftRequirements: (_registry, items) => items,
    pharmacySoftwareDefaults: () => [], mergeSoftwareDefaults: current => current,
    canNotifyShiftChainMembers: visibilityDomain.canNotifyShiftChainMembers, isPrivateShiftBooking: () => false,
    automaticShiftEscalationDates: (options.pattern || options.ordinaryAuto) ? visibilityDomain.automaticShiftEscalationDates : () => ({}),
    fetchPharmaciesService: async () => options.pharmacies ?? [{ id: 4, name: 'Site A', software: [], hasChain: false, claimed: false }],
    fetchWorkerShiftDetailService: async id => options.shiftDetail?.(id),
    createOwnerShiftService: async payload => { submitted.push(payload); return { id: 900 }; },
    updateOwnerShiftService: async (_id, payload) => { submitted.push(payload); return { id: 900 }; },
  };
  const form = execute('./PostShiftForm.tsx', {
    './useShiftDescriptionTemplate': { useShiftDescriptionTemplate: () => ({
      descriptionTemplate: null, descriptionTemplateLoading: false,
      descriptionTemplateSaving: false, handleUseDescriptionTemplate() {},
      handleSaveDescriptionTemplate() {}, setDescriptionTemplateAutoAppliedKey(key) { templateKeys.push(key); },
    }) },
    './useShiftPricing': options.realPricing ? execute('./useShiftPricing.ts', {
      react: fullReact, '@chemisttasker/shared-core': {
        ...shared, reconcileShiftDraftRateRows: slotDomain.reconcileShiftDraftRateRows, calculateShiftRates: async () => [],
      }, './helpers': helpers,
    }) : { useShiftPricing: pricing },
    './useShiftTimetable': timetable,
    '@chemisttasker/shared-core': shared,
    '@chemisttasker/shared-core/skills_registry.json': { __esModule:true, default: {} },
    react: fullReact, 'react/jsx-runtime': { jsx, jsxs:jsx, Fragment:'Fragment' },
    '@mui/material': { ...uiComponents, useTheme: () => ({ breakpoints: { down: () => 'sm' } }),
      useMediaQuery: () => false },
    'lucide-react': new Proxy({}, { get: (_o,n) => String(n) }),
    dayjs,
    './PostShiftWizardShell': display('PostShiftWizardShell'),
    './PostShiftDetailsStep': display('PostShiftDetailsStep'),
    './PostShiftSkillsStep': display('PostShiftSkillsStep'),
    './PostShiftVisibilityStep': { ...visibilityStep, ...display('PostShiftVisibilityStep'), postingAudienceLabel: code => code },
    './PostShiftPayStep': display('PostShiftPayStep'),
    './PostShiftTimetableStep': display('PostShiftTimetableStep'),
    './PostShiftFeePreview': display('PostShiftFeePreview'),
    './PostingPurchasePanel': options.mountPurchasePanel ? execute('./PostingPurchasePanel.tsx', {
      react: fullReact, 'react/jsx-runtime': { jsx, jsxs:jsx, Fragment:'Fragment' },
      '@mui/material': uiComponents,
      '@chemisttasker/shared-core': { postingPurchaseTerms: () => [], postingPurchaseSnapshot: () => [] },
    }) : display('PostingPurchasePanel'),
    // Existing calendar/submission contracts explicitly keep purchase capability off.
    './usePostingPurchase': { usePostingPurchase: options.purchaseBoundary ?? (() => ({controller:{allowLegacy:async()=>true,canAct:()=>true,getState:()=>({hasRecovery:false,hasPendingRequest:false})},
      view:{capability:'disabled',busy:false,hasRecovery:false},locator:{kind:'none'},visible:false})) },
    './PrivatePostingDrafts': display('PrivatePostingDrafts'),
    '../../landing_next/shared/browser-session': {
      saveFormOnSessionExpiry: options.ownerExpiry?.capture ?? (() => () => {}),
      sessionExpiryFormIdentity(owner) {
        return JSON.stringify(options.ownerExpiry?.read(owner, false));
      },
      takeSessionExpiryForm(owner, consume = true, expectedIdentity) {
        if (expectedIdentity !== undefined && JSON.stringify(options.ownerExpiry?.read(owner, false)) !== expectedIdentity) return;
        return options.ownerExpiry?.read(owner, consume);
      },
    },
    './PostingPatterns': display('PostingPatterns'),
    './helpers': helpers,
  }, { TextEncoder, crypto: {
    randomUUID: () => '20000000-0000-4000-8000-000000000003',
    subtle: { digest: async (_algorithm, bytes) => createHash('sha256').update(bytes).digest() },
  }, window: { addEventListener() {}, removeEventListener() {},
    ...(options.ownerExpiry ? { location: { pathname, get search() { return search; }, hash: '' } } : {}) },
    document: { querySelector: selector => ({ scrollIntoView: options => scrolled.push({ selector, options }) }) } });
  const auth = { user: { id: 22, role: persona === 'admin' ? 'ADMIN' : 'OWNER' },
    activePersona: options.ownerExpiry && persona === 'owner' ? 'staff' : persona, activeAdminPharmacyId: persona === 'admin' ? 4 : null, hasCapability: (cap, site) => cap === 'MANAGE_ROSTER' && site === 4 && options.manages !== false };
  const go = (...args) => navigation.push(args);
  const owner = execute('../../src/pages/dashboard/sidebar/PostShiftPage.tsx', {
    react: fullReact,
    '@chemisttasker/shared-core': shared,
    '@mui/material': uiComponents,
    'react/jsx-runtime': { jsx, jsxs:jsx },
    'react-router-dom': { useNavigate: () => go, useLocation: () => ({ search, pathname }) },
    '../../../contexts/AuthContext': { useAuth: () => auth },
    '../../../theme/sleekTheme': { useColorMode: () => ({ mode:'light' }) },
    '../../../utils/apiClient': { __esModule:true, default:{} },
    '../../../components/ui/PageHeader': display('PageHeader'),
    '../../../../shared/postShift/PostShiftForm': { __esModule:true, default:form.default },
    './ShiftsBoard/components/ShiftBoardPreview': display('ShiftBoardPreview'),
  });
  const admin = execute('../../src/pages/dashboard/admin/AdminPostShiftPage.tsx', {
    'react/jsx-runtime': { jsx, jsxs:jsx },
    '@mui/material': uiComponents,
    'react-router-dom': { Link: 'Link' },
    '../../../constants/adminCapabilities': { ADMIN_CAPABILITY_MANAGE_ROSTER: 'MANAGE_ROSTER' },
    '../../../contexts/AdminScopeContext': { useAdminScope: () => ({ pharmacyId:4 }) },
    '../../../contexts/AuthContext': { useAuth: () => auth },
    '../sidebar/PostShiftPage': { __esModule:true, default:owner.default },
  });
  function flatten(element, key = 'root', output = []) {
    if (Array.isArray(element)) element.forEach((child,i) => flatten(child, key+'.'+i, output));
    else if (element && typeof element === 'object') {
      if (typeof element.type === 'function') {
        const fiberKey = key + ':' + element.type.name + ':' + (element.key ?? '');
        if (!fibers.has(fiberKey)) fibers.set(fiberKey, { fields:[], effects:new Map() });
        const previous = active, previousCursor = cursor;
        active = fibers.get(fiberKey); cursor=0;
        const rendered = element.type(element.props);
        active = previous; cursor = previousCursor;
        flatten(rendered, fiberKey, output);
      } else {
        output.push(element);
        flatten(element.props?.children, key+'.children', output);
      }
    }
    return output;
  }
  const entry = persona === 'admin' ? admin.default : owner.default;
  const render = () => flatten(jsx(entry, persona === 'admin' ? {} : { onCompleted:callback }));
  async function settle() {
    for(let i=0;i<6;i++) {
      render();
      while(effects.length) effects.shift()();
      for(let j=0;j<8;j++) await Promise.resolve();
    }
    return render();
  }
  return { render, settle, submitted, completed, scrolled, templateKeys, navigation,
    changeCallback(fn) { callback=fn; },
    changeContext(value) { search=value; },
    changeSession() { generation++; },
    changeUser(id) { auth.user = { ...auth.user, id }; } };
}

test('the owner form keeps its expiry snapshot after an unreadable purchase and recovers after reopening', async () => {
  let snapshot = {
    version: 1, apiOrigin: 'https://example.test/api/v1', pharmacyId: 4, step: 1,
    payload: { roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', description: 'Unsaved edits' },
    escalationPlan: { mode: 'off', everyHours: 24 },
    timetable: { slotDate: '', slotStartTime: '', slotEndTime: '', isRecurring: false, recurringDays: [],
      recurringEndDate: '', selectedDates: [], selectedDateTimes: {}, calendarView: 'month' },
  };
  let capture;
  let consumeCount = 0;
  const ownerExpiry = {
    capture(owner, listener) { assert.equal(owner, '22'); capture = listener; return () => {}; },
    read(owner, consume = true) {
      assert.equal(owner, '22');
      const result = snapshot;
      if (consume) { snapshot = undefined; consumeCount++; }
      return result;
    },
  };
  const host = realPostShiftHost('owner', {
    ownerExpiry, copyRecovery: async () => { throw Error('Storage temporarily unavailable'); },
  });
  const blocked = await host.settle();
  assert.ok(snapshot);
  assert.equal(consumeCount, 0);
  assert.equal(capture(), undefined);
  assert.ok(blocked.some(row => row.type === 'Alert' && String(row.props.children).includes('Reload this page')));
  assert.equal(host.submitted.length, 0);

  const reopened = realPostShiftHost('owner', {
    ownerExpiry, copyRecovery: async () => ({ pending: null, purchaseId: null, draftWrite: null }),
  });
  const recovered = await reopened.settle();
  assert.equal(consumeCount, 1);
  assert.equal(snapshot, undefined);
  assert.equal(recovered.find(row => row.type === 'PrivatePostingDrafts').props.draft().description, 'Unsaved edits');
  assert.equal(recovered.find(row => row.type === 'PostShiftWizardShell').props.activeStep, 1);
  assert.equal(reopened.submitted.length, 0);
});

test('real web PostShiftForm preserves an explicitly selected current region in its publication payload', async () => {
  const host = realPostShiftHost('owner', { pharmacies: [{ id: 4, name: 'Regional pharmacy', software: [], claimed: true,
    regionalEscalation: { enabled: true, revision: 1, regions: ['north', 'south'] } }] });
  let elements = await host.settle();
  const details = elements.find(node => node.type === 'PostShiftDetailsStep').props;
  details.setRoleNeeded('PHARMACIST'); details.setPharmacyId(4);
  elements = await host.settle();
  let shell = elements.find(node => node.type === 'PostShiftWizardShell').props;
  shell.setActiveStep(shell.steps.findIndex(step => step.key === 'visibility'));
  elements = await host.settle();
  const visibility = elements.find(node => node.type === 'PostShiftVisibilityStep').props;
  assert.deepEqual(Array.from(visibility.regionalChoices), ['north', 'south']);
  assert.equal(visibility.escalationRegion, '');
  assert.ok(visibility.allowedVis.indexOf('REGION') < visibility.allowedVis.indexOf('ORG_CHAIN'));
  visibility.setVisibility('REGION'); visibility.setEscalationRegion('south');
  elements = await host.settle();
  shell = elements.find(node => node.type === 'PostShiftWizardShell').props;
  shell.setActiveStep(shell.steps.findIndex(step => step.key === 'timetable'));
  elements = await host.settle();
  elements.find(node => node.type === 'PostShiftTimetableStep').props.setSlots([slot(dayjs().add(2, 'day').format('YYYY-MM-DD'))]);
  elements = await host.settle();
  await elements.find(node => node.type === 'PostShiftWizardShell').props.onSubmit();
  assert.equal(host.submitted.length, 1);
  assert.equal(host.submitted[0].visibility, 'REGION');
  assert.equal(host.submitted[0].escalation_region, 'south');
});

test('web role lock follows only the authoritative detail in the current edit route', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const shift = (id, locked) => ({ id, pharmacy: 4, roleNeeded: 'ASSISTANT', employmentType: 'CASUAL',
    visibility: 'LOCUM_CASUAL', slots: [], roleChangeRequiresNewPost: locked });
  const host = realPostShiftHost('owner', { shiftDetail: id => id === 72 ? pending : shift(id, id === 71 ? true : undefined) });
  const details = tree => tree.find(node => node.type === 'PostShiftDetailsStep').props;
  host.changeContext('?edit=71');
  assert.equal(details(await host.settle()).roleLocked, true);
  host.changeContext('?edit=72');
  assert.equal(details(await host.settle()).roleLocked, false);
  host.changeContext('?edit=73');
  assert.equal(details(await host.settle()).roleLocked, false);
  release(shift(72, true));
  assert.equal(details(await host.settle()).roleLocked, false);
  host.changeContext('?context=new');
  assert.equal(details(await host.settle()).roleLocked, false);
});

test('web role lock does not cross a signed-in user change on the same edit route', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const shift = { id: 75, pharmacy: 4, roleNeeded: 'ASSISTANT', employmentType: 'CASUAL',
    visibility: 'LOCUM_CASUAL', slots: [] };
  let firstUser = true;
  const host = realPostShiftHost('owner', { shiftDetail: () => firstUser ? pending : shift });
  host.changeContext('?edit=75');
  const details = tree => tree.find(node => node.type === 'PostShiftDetailsStep').props;
  assert.equal(details(await host.settle()).roleLocked, false);
  firstUser = false;
  host.changeUser(80);
  assert.equal(details(await host.settle()).roleLocked, false);
  release({ ...shift, roleChangeRequiresNewPost: true });
  assert.equal(details(await host.settle()).roleLocked, false);
});

// Use the production step, with the same VM renderer as the calendar/role
// tests. Only React's local dialog state and presentation primitives are mocked.
function detailsStepHarness(overrides = {}) {
  const jsx = (type, props) => ({ type, props: props || {} });
  const fields = 'Alert Box Button ButtonBase Dialog DialogActions DialogContent DialogContentText DialogTitle MenuItem Stack Switch TextField ToggleButton ToggleButtonGroup Typography'.split(' ');
  let dialogState = null;
  const Details = execute('./PostShiftDetailsStep.tsx', {
    react: { useId: () => 'fixture-pharmacy-select', useState: () => [dialogState, next => { dialogState = typeof next === 'function' ? next(dialogState) : next; }] },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@mui/material': Object.fromEntries(fields.map(name => [name, name])),
    'lucide-react': { BedDouble: 'BedDouble', Car: 'Car', Siren: 'Siren' },
    '../RoleTile': { RoleTile: 'RoleTile' },
    '../PharmacyProfileFields': { ShiftContextFields: 'ShiftContextFields' },
  }).default;
  const props = { pharmacies: [{ id: 4, name: 'Site A' }], pharmacyId: 4, roleNeeded: 'ASSISTANT',
    employmentType: 'CASUAL', description: '', workloadTags: [], supportOnShift: [],
    descriptionTemplate: null, descriptionTemplateLoading: false, descriptionTemplateSaving: false,
    descriptionTemplateError: '', descriptionTemplateDeleting: false, ...overrides };
  const collect = (node, out = []) => {
    if (Array.isArray(node)) node.forEach(child => collect(child, out));
    else if (node && typeof node === 'object') {
      if (typeof node.type === 'function') collect(node.type(node.props), out);
      else { out.push(node); collect(node.props?.children, out); }
    } else if (typeof node === 'string') out.push(node);
    return out;
  };
  const render = () => collect(Details(props));
  const button = (nodes, label) => nodes.find(node => node?.type === 'Button' && node.props?.children === label);
  const dialog = nodes => nodes.find(node => node?.type === 'Dialog');
  return { props, render, button, dialog };
}

test('web role selection waits for the authorized pharmacy layout to settle', () => {
  const selected = [];
  const h = detailsStepHarness({
    pharmacies: [], pharmaciesLoading: true, pharmacyId: '', roleNeeded: '', setRoleNeeded: role => selected.push(role),
  });
  const roleControl = () => h.render().find(node => node?.props?.role === 'radio');
  assert.equal(roleControl().props.disabled, true);
  assert.ok(h.render().includes('Loading pharmacies…'));
  roleControl().props.onClick();
  assert.deepEqual(selected, []);

  h.props.pharmaciesLoading = false;
  assert.equal(roleControl().props.disabled, true);
  assert.ok(h.render().includes('No pharmacy is available for this shift.'));
  h.props.pharmacies = [{ id: 4, name: 'Synthetic pharmacy' }];
  h.props.pharmacyId = 4;
  assert.equal(roleControl().props.disabled, false);
  roleControl().props.onClick();
  assert.deepEqual(selected, ['PHARMACIST']);
  h.props.pharmacies.push({ id: 5, name: 'Another pharmacy' });
  const selector = h.render().find(node => node?.props?.label === 'Pharmacy');
  assert.equal(selector.props.value, 4, 'the selected value stays visible');
  const select = selector.props.slotProps.select;
  assert.equal(select.SelectDisplayProps['aria-labelledby'], `${selector.props.id}-label`,
    'the control has a stable accessible name separate from the selected value');
  assert.equal(select.SelectDisplayProps['aria-describedby'], select.renderValue().props.id);
  assert.equal(select.renderValue().props.children, 'Synthetic pharmacy', 'the visible selected value is also announced');
});

test('web details render the locked role and guidance without an edit radio group', () => {
  const h = detailsStepHarness({ roleLocked: true });
  const locked = h.render();
  assert.ok(locked.includes('To advertise a different role, create a new post.'));
  assert.ok(locked.includes('Assistant'));
  assert.ok(!locked.some(node => node?.props?.['aria-label'] === 'Role needed'));
  h.props.roleLocked = false;
  assert.ok(h.render().some(node => node?.props?.['aria-label'] === 'Role needed'));
});

test('web saved-description deletion requires explicit confirmation and keeps the current description', () => {
  const deleted = [], edited = [];
  const h = detailsStepHarness({
    description: 'Manually entered shift description',
    descriptionTemplate: { id: 17, description: 'Reusable description' },
    setDescription: text => edited.push(text),
    handleDeleteDescriptionTemplate: async id => { deleted.push(id); },
  });
  assert.equal(h.dialog(h.render()).props.open, false);
  h.button(h.render(), 'Delete saved description').props.onClick();
  assert.equal(h.dialog(h.render()).props.open, true);
  assert.deepEqual(deleted, []);
  h.button(h.render(), 'Cancel').props.onClick();
  assert.equal(h.dialog(h.render()).props.open, false);
  assert.deepEqual(deleted, []);
  h.button(h.render(), 'Delete saved description').props.onClick();
  h.button(h.render(), 'Delete template').props.onClick();
  assert.deepEqual(deleted, [17]);
  assert.deepEqual(edited, []);
  assert.equal(h.props.description, 'Manually entered shift description');
  assert.equal(h.dialog(h.render()).props.open, false);
});

test('web saved-description confirmation closes after pharmacy or role template changes', () => {
  const deleted = [];
  const h = detailsStepHarness({
    descriptionTemplate: { id: 17, description: 'Site A' },
    handleDeleteDescriptionTemplate: async id => { deleted.push(id); },
  });
  h.button(h.render(), 'Delete saved description').props.onClick();
  assert.equal(h.dialog(h.render()).props.open, true);
  h.props.pharmacyId = 9;
  h.props.roleNeeded = 'PHARMACIST';
  h.props.descriptionTemplate = { id: 34, description: 'Site B' };
  const updated = h.render();
  assert.equal(h.dialog(updated).props.open, false);
  h.button(updated, 'Delete template').props.onClick();
  assert.deepEqual(deleted, []);
});

test('web saved-description loading and error are distinct; retry preserves manually entered text', () => {
  let retries = 0;
  const h = detailsStepHarness({
    description: 'Keep this text',
    descriptionTemplateLoading: true,
    retryDescriptionTemplate: () => { retries++; },
  });
  let nodes = h.render();
  assert.ok(nodes.includes('Loading saved description…'));
  assert.equal(h.button(nodes, 'Save for future shifts').props.disabled, true);
  h.props.descriptionTemplateLoading = false;
  h.props.descriptionTemplateError = 'Could not load the saved description.';
  nodes = h.render();
  assert.ok(!nodes.includes('Loading saved description…'));
  const alert = nodes.find(node => node?.type === 'Alert');
  assert.ok(alert);
  assert.equal(h.button(nodes, 'Save for future shifts').props.disabled, true);
  alert.props.action.props.onClick();
  assert.equal(retries, 1);
  assert.equal(h.props.description, 'Keep this text');
  h.props.descriptionTemplateError = '';
  assert.equal(h.button(h.render(), 'Save for future shifts').props.disabled, false);
});

for (const persona of ['owner', 'admin']) for (const action of ['explicit review', 'enabled submit fallback']) {
  test(`real ${persona} PostShiftForm ${action} sends the purchase projection and its matching signature`, async () => {
    const reviewed = [];
    let currentSignature;
    const controller = { canAct: () => true, allowLegacy: async () => false,
      getState: () => ({ capability: 'enabled', error: null }), review: async (...args) => reviewed.push(args) };
    const host = realPostShiftHost(persona, {
      pricing: { minHourly: '50', maxHourly: '60', rateWeekday: '65', rateSunday: '80' },
      purchaseBoundary: options => {
        currentSignature = options.formSignature;
        return { controller, view: { capability: 'enabled', busy: false, hasRecovery: false }, locator: { kind: 'none' }, visible: true };
      },
    });
    let elements = await host.settle();
    const details = elements.find(node => node.type === 'PostShiftDetailsStep').props;
    details.setRoleNeeded('PHARMACIST'); details.setPharmacyId(4); details.setEmploymentType('FULL_TIME');
    details.setDescription('Retained purchase terms');
    elements = await host.settle();
    if (action === 'explicit review') await elements.find(node => node.type === 'PostingPurchasePanel').props.onReview();
    else await elements.find(node => node.type === 'PostShiftWizardShell').props.onSubmit();
    assert.equal(reviewed.length, 1);
    const [draft, payload, signature] = reviewed[0];
    assert.deepEqual(JSON.parse(JSON.stringify(payload)), JSON.parse(JSON.stringify(posting.buildPostingPurchasePayload(draft))));
    assert.equal(signature, JSON.stringify(payload));
    assert.equal(signature, currentSignature);
    assert.equal(payload.employment_type, 'FULL_TIME');
    assert.equal(payload.min_hourly_rate, '50');
    for (const period of ['weekday', 'saturday', 'sunday', 'public_holiday', 'early_morning', 'late_night']) {
      assert.ok(!Object.prototype.hasOwnProperty.call(payload, `rate_${period}`));
      assert.ok(Object.prototype.hasOwnProperty.call(posting.buildShiftPostingPayload(draft), `rate_${period}`));
    }
    assert.equal(host.submitted.length, 0);
    assert.equal(host.scrolled.length, action === 'enabled submit fallback' ? 1 : 0);
    if (host.scrolled.length) assert.equal(host.scrolled[0].selector, '[data-testid="posting-purchase-panel"]');
  });
}

for (const persona of ['owner','admin']) {
  test('R: real '+persona+' PostShiftForm displays overnight events and submits unchanged draft clocks', async () => {
    const date = dayjs().startOf('day').add(2, 'day').format('YYYY-MM-DD');
    const nextDate = dayjs(date).add(1, 'day').format('YYYY-MM-DD');
    const host = realPostShiftHost(persona);
    let nodes = await host.settle();
    const details = nodes.find(n => n.type === 'PostShiftDetailsStep');
    assert.ok(details, persona+' must mount the real details step');
    details.props.setRoleNeeded('PHARMACIST');
    details.props.setPharmacyId(4);
    nodes = await host.settle();
    let shell = nodes.find(n => n.type === 'PostShiftWizardShell');
    assert.ok(shell, 'real PostShiftForm must expose wizard actions');
    const step = shell.props.steps.findIndex(s => s.key === 'timetable');
    assert.ok(step >= 0);
    shell.props.setActiveStep(step);
    nodes = await host.settle();
    let dateStep = nodes.find(n => n.type === 'PostShiftTimetableStep');
    assert.ok(dateStep, 'actual timetable props must be rendered');
    dateStep.props.setSlots([slot(date)]);
    nodes = await host.settle();
    dateStep = nodes.find(n => n.type === 'PostShiftTimetableStep');
    assert.equal(dateStep.props.calendarEvents.length, 1);
    assert.deepEqual(local(dateStep.props.calendarEvents[0]), {
      start:date+'T22:00', end:nextDate+'T06:00',
    });
    // Change callbacks and time-context search without replacing the mounted form.
    host.changeCallback(() => host.completed.push('new callback'));
    host.changeContext('?context=rerender');
    nodes = await host.settle();
    dateStep = nodes.find(n => n.type === 'PostShiftTimetableStep');
    assert.equal(dateStep.props.slots[0].startTime, '22:00');
    assert.equal(dateStep.props.slots[0].endTime, '06:00');
    shell = nodes.find(n => n.type === 'PostShiftWizardShell');
    await shell.props.onSubmit();
    assert.equal(host.submitted.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(host.submitted[0].slots.map(s =>
      [s.date,s.start_time,s.end_time]))),
      [[date,'22:00','06:00']]);
    assert.equal(host.submitted[0].pharmacy, 4);
    if(persona === 'owner') assert.deepEqual(host.completed, ['new callback']);
  });
}

for (const persona of ['owner', 'admin']) {
  test('C: real '+persona+' PostShiftForm preserves daytime clocks and callback/state across host rerenders', async () => {
    const date = dayjs().startOf('day').add(2, 'day').format('YYYY-MM-DD');
    const host = realPostShiftHost(persona);
    let elements = await host.settle();
    const details = elements.find(node => node.type === 'PostShiftDetailsStep');
    assert.ok(details, persona+' must mount the actual shared form');
    details.props.setRoleNeeded('PHARMACIST');
    details.props.setPharmacyId(4);
    elements = await host.settle();
    let shell = elements.find(node => node.type === 'PostShiftWizardShell');
    assert.ok(shell);
    const timetableStep = shell.props.steps.findIndex(step => step.key === 'timetable');
    assert.ok(timetableStep >= 0);
    shell.props.setActiveStep(timetableStep);
    elements = await host.settle();
    let timetable = elements.find(node => node.type === 'PostShiftTimetableStep');
    assert.ok(timetable);
    timetable.props.setSlots([slot(date, '09:00', '17:00')]);
    elements = await host.settle();
    timetable = elements.find(node => node.type === 'PostShiftTimetableStep');
    assert.equal(timetable.props.calendarEvents.length, 1);
    assert.deepEqual(local(timetable.props.calendarEvents[0]), {
      start:date+'T09:00', end:date+'T17:00',
    }, 'base-passing ordinary same-day times display without midnight rollover');
    assert.deepEqual(Array.from(timetable.props.slots, value =>
      [value.date, value.startTime, value.endTime]),
      [[date,'09:00','17:00']]);
    host.changeCallback(() => host.completed.push('new daytime callback'));
    host.changeContext('?context=daytime-rerender');
    elements = await host.settle();
    timetable = elements.find(node => node.type === 'PostShiftTimetableStep');
    assert.deepEqual(Array.from(timetable.props.slots, value =>
      [value.date, value.startTime, value.endTime]),
      [[date,'09:00','17:00']], 'host callback/context changes preserve the accepted daytime draft');
    shell = elements.find(node => node.type === 'PostShiftWizardShell');
    await shell.props.onSubmit();
    assert.equal(host.submitted.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(host.submitted[0].slots.map(value =>
      [value.date,value.start_time,value.end_time]))),
      [[date,'09:00','17:00']], 'same-day posting clocks remain unchanged');
    assert.equal(host.submitted[0].pharmacy, 4);
    if (persona === 'owner') assert.deepEqual(host.completed, ['new daytime callback']);
  });
}

test('web posting keeps a favourite and chain notice choice while starting with pharmacy staff', async () => {
  const host = realPostShiftHost('owner', { pharmacies: [{ id: 4, name: 'Chain pharmacy', software: [], hasChain: true }] });
  let tree = await host.settle();
  const details = nodeType(tree, 'PostShiftDetailsStep').props;
  details.setRoleNeeded('PHARMACIST');
  details.setPharmacyId(4);
  tree = await host.settle();
  let shell = nodeType(tree, 'PostShiftWizardShell').props;
  shell.setActiveStep(shell.steps.findIndex(step => step.key === 'visibility'));
  tree = await host.settle();
  nodeType(tree, 'PostShiftVisibilityStep').props.setVisibility('FULL_PART_TIME');
  tree = await host.settle();
  const controls = nodeType(tree, 'PostShiftVisibilityStep').props;
  assert.equal(controls.showNotifyFavoriteStaff, true);
  assert.equal(controls.showNotifyChainMembers, true);
  controls.setNotifyFavoriteStaff(true);
  controls.setNotifyChainMembers(true);
  shell = nodeType(tree, 'PostShiftWizardShell').props;
  shell.setActiveStep(shell.steps.findIndex(step => step.key === 'timetable'));
  tree = await host.settle();
  nodeType(tree, 'PostShiftTimetableStep').props.setSlots([slot(dayjs().add(2, 'day').format('YYYY-MM-DD'))]);
  tree = await host.settle();
  await nodeType(tree, 'PostShiftWizardShell').props.onSubmit();
  assert.equal(host.submitted.length, 1);
  assert.equal(host.submitted[0].visibility, 'FULL_PART_TIME');
  assert.equal(host.submitted[0].notify_pharmacy_staff, false);
  assert.equal(host.submitted[0].notify_favorite_staff, true);
  assert.equal(host.submitted[0].notify_chain_members, true);
});

const cleanCopyRecord = () => ({ pending: null, purchaseId: null, draftWrite: null, savedDraft: null });
const cleanCopyView = () => ({ capability: 'not_needed', busy: false, hasRecovery: false, hasPendingRequest: false, purchase: null, error: null });
const safeCopySeed = { pharmacyId: 4, job: {
  roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', description: '', workloadTags: ['FIXTURE_TAG'],
  supportOnShift: [{ role: 'TECHNICIAN', count: 1 }], mustHave: ['FIXTURE_REQUIREMENT'], niceToHave: [],
  singleUserOnly: true, flexibleTiming: false,
}, clockWindows: [{ startTime: '22:00', endTime: '06:00' }] };
const copyUrl = '?copy_from=882&copy_pharmacy_id=4&date=2020-01-01&visibility=PLATFORM&dedicated_user=777';
const nodeType = (tree, type) => tree.find(node => node.type === type);
const wizardDraft = tree => nodeType(tree, 'PrivatePostingDrafts').props.draft();

test('copying from history produces a fresh same-site form with clock hints and no old dates, pay, audience, or recipient', async () => {
  const reads = [];
  const recovery = { getState: cleanCopyView, canAct: () => true, refresh: async () => { reads.push('recovery'); } };
  const host = realPostShiftHost('owner', {
    copyRecovery: async scope => { reads.push(['recovery', scope.pharmacyId]); return { ...cleanCopyRecord(), savedDraft: { id: 'older-verified-row' } }; },
    copySeed: async (source, site) => { reads.push([source, site]); return safeCopySeed; },
    purchaseBoundary: () => ({ controller: recovery, view: cleanCopyView(), locator: { kind: 'none' }, visible: false }),
  });
  host.changeContext(copyUrl);
  let tree = await host.settle();
  assert.deepEqual(reads, [['recovery', 4], [882, 4], ['recovery', 4]]);
  const normal = realPostShiftHost('owner');
  normal.changeContext('?pharmacy_id=4');
  const actual = wizardDraft(tree), blank = wizardDraft(await normal.settle());
  const freshKeys = ['editingShiftId', 'dedicatedUserId', 'vacancyCount', 'slots', 'expandedSlots', 'slotRateRows', 'rateType',
    'ownerBonus', 'paymentPreference', 'rateWeekday', 'rateSaturday', 'rateSunday', 'ratePublicHoliday', 'rateEarlyMorning',
    'rateLateNight', 'ftptPayMode', 'minHourly', 'maxHourly', 'minAnnual', 'maxAnnual', 'superPercent', 'hasTravel',
    'hasAccommodation', 'isUrgent', 'postAnonymously', 'notifyPharmacyStaff', 'notifyFavoriteStaff',
    'notifyChainMembers', 'visibility', 'escalationRegion', 'escalationDates'];
  const pick = draft => JSON.parse(JSON.stringify(Object.fromEntries(freshKeys.map(key => [key, draft[key]]))));
  assert.deepEqual(pick(actual), pick(blank));
  assert.equal(actual.roleNeeded, 'PHARMACIST');
  assert.equal(actual.employmentType, 'LOCUM');
  assert.equal(actual.description, '');
  assert.equal(actual.workloadTags[0], 'FIXTURE_TAG');
  assert.ok(host.templateKeys.includes('4:PHARMACIST'));
  assert.equal(nodeType(tree, 'PostShiftDetailsStep').props.scopedPharmacyId, 4);
  const shell = nodeType(tree, 'PostShiftWizardShell').props;
  shell.setActiveStep(shell.steps.findIndex(step => step.key === 'timetable'));
  tree = await host.settle();
  const dateStep = nodeType(tree, 'PostShiftTimetableStep').props;
  assert.equal(Array.from(dateStep.selectedDates).length, 0);
  assert.equal(Array.from(dateStep.slots).length, 0);
  assert.equal(dateStep.slotDate, '');
  assert.equal(dateStep.isRecurring, false);
  assert.ok(tree.some(node => node.type === 'Alert' && JSON.stringify(node.props.children)?.includes('22:00–06:00')));
  await nodeType(tree, 'PostShiftWizardShell').props.onSubmit();
  tree = await host.settle();
  assert.ok(tree.some(node => node.type === 'Alert' && JSON.stringify(node.props.children)?.toLowerCase().match(/date|slot/)));
  assert.equal(host.submitted.length, 0);
  const reviewedDate = dayjs().add(3, 'day').format('YYYY-MM-DD');
  nodeType(tree, 'PostShiftTimetableStep').props.setSlots([{...slot(reviewedDate), startTime: '09:00', endTime: '16:00'}]);
  tree = await host.settle();
  await nodeType(tree, 'PostShiftWizardShell').props.onSubmit();
  assert.equal(host.submitted.length, 1);
  assert.equal(host.submitted[0].pharmacy, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(host.submitted[0].slots.map(slot => slot.date))), [reviewedDate]);
  assert.equal(host.submitted[0].slots[0].start_time, '09:00');
});

test('copy does not apply when a foreign unresolved draft appears during the read and recovery is not activated automatically', async () => {
  let release, fetches = 0;
  const pending = new Promise(resolve => { release = resolve; });
  let record = cleanCopyRecord();
  const activation = [];
  const host = realPostShiftHost('owner', {
    copyRecovery: async () => record,
    copySeed: () => { fetches++; return pending; },
    purchaseBoundary: options => {
      activation.push(options.enabled);
      return { controller: null, view: cleanCopyView(), locator: { kind: 'none' }, visible: false };
    },
  });
  host.changeContext(copyUrl);
  let tree = await host.settle();
  assert.equal(fetches, 1);
  assert.equal(nodeType(tree, 'PrivatePostingDrafts'), undefined);
  record = { ...cleanCopyRecord(), draftWrite: { id: 'earlier-unresolved-draft' } };
  release(safeCopySeed);
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftWizardShell'), undefined);
  assert.equal(nodeType(tree, 'PrivatePostingDrafts'), undefined);
  assert.equal(nodeType(tree, 'PostingPurchasePanel'), undefined);
  assert.ok(tree.some(node => node.type === 'Button' && node.props.children === 'Review earlier posting'));
  assert.deepEqual(Array.from(new Set(activation)), [false]);
  assert.deepEqual(host.navigation, []);
  assert.equal(tree.some(node => node.type === 'Button' && node.props.children === 'Start a blank shift'), false);
  assert.equal(host.submitted.length, 0);
});

test('existing payment return takes precedence and a stale account copy cannot apply on a later route', async () => {
  let release, fetches = 0;
  const pending = new Promise(resolve => { release = resolve; });
  const scopes = [];
  const recovery = { getState: cleanCopyView, canAct: () => true, refresh: async () => {} };
  const host = realPostShiftHost('owner', {
    copyRecovery: async () => cleanCopyRecord(),
    copySeed: () => { fetches++; return pending; },
    purchaseBoundary: options => {
      scopes.push(options.search);
      return { controller: recovery, view: cleanCopyView(), locator: { kind: 'none' }, visible: false };
    },
  });
  const withCheckout = copyUrl + '&posting_purchase_id=previous&posting_checkout=success';
  host.changeContext(withCheckout);
  await host.settle();
  assert.equal(fetches, 0);
  assert.ok(scopes.includes(withCheckout));
  host.changeContext(copyUrl);
  await host.settle();
  assert.equal(fetches, 1);
  host.changeSession(); host.changeUser(30); host.changeContext('?pharmacy_id=4');
  await host.settle();
  release(safeCopySeed);
  const tree = await host.settle();
  assert.notEqual(wizardDraft(tree).roleNeeded, 'PHARMACIST');
  assert.equal(host.submitted.length, 0);
});

function namedPatternHost(actions = {}) {
  let index = 0, mounted = false, current = true, blocked = false;
  const state = [], calls = [];
  const react = {
    useId: () => `test-${index++}`,
    useState(initial) {
      const id = index++;
      if (!(id in state)) state[id] = typeof initial === 'function' ? initial() : initial;
      return [state[id], next => { state[id] = typeof next === 'function' ? next(state[id]) : next; }];
    },
    useRef(initial) { const id = index++; return state[id] ??= { current: initial }; },
    useEffect(fn) { index++; if (!mounted) { mounted = true; fn(); } },
  };
  const mui = Object.fromEntries('Alert Button Dialog DialogActions DialogContent DialogTitle Stack TextField Typography'.split(' ').map(key => [key, key]));
  const jsx = (type, props) => ({ type, props: props || {} });
  const id = '3e00a4cf-254a-4207-b39c-9d35d2b6dc09';
  let row = { id, pharmacyId: 4, name: 'Evening shift', revision: 3 };
  const service = {
    list: actions.list ?? (async () => { calls.push(['list', 4]); return row ? [row] : []; }),
    create: actions.create ?? (async (site, input) => { calls.push(['create', site, input]); return row; }),
    rename: actions.rename ?? (async (site, pattern, name, revision) => {
      calls.push(['rename', site, pattern, name, revision]); return row = { ...row, name, revision: revision + 1 };
    }),
    remove: actions.remove ?? (async (site, pattern, revision) => { calls.push(['remove', site, pattern, revision]); row = null; }),
  };
  const Component = execute('./PostingPatterns.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, '@mui/material': mui,
    '@chemisttasker/shared-core': { shiftPostingPatterns: service, ...namedPostHelpers },
  }).default;
  const flatten = x => Array.isArray(x) ? x.flatMap(flatten) : x?.props ? [x, ...flatten(x.props.children)] : [];
  const render = () => {
    index = 0;
    return flatten(Component({
      pharmacyId: 4, pharmacyName: 'Test pharmacy', canSave: true, blocked, isCurrent: () => current,
      automaticEscalation: { everyHours: 24 },
      hrefFor: pattern => `/dashboard/owner/post-shift?pattern=${pattern}&pattern_pharmacy_id=4`,
      getDraft: () => ({
        pharmacyId: 4, editingShiftId: null, roleNeeded: 'PHARMACIST', employmentType: 'PART_TIME', description: 'Dispensary',
        workloadTags: [], supportOnShift: [], mustHave: [], niceToHave: [], singleUserOnly: false, flexibleTiming: true,
        visibility: 'LOCUM_CASUAL', canPostAnonymously: false, postAnonymously: false, escalationRegion: '',
        showNotifyPharmacyStaff: true, notifyPharmacyStaff: false, showNotifyFavoriteStaff: true, notifyFavoriteStaff: true,
        showNotifyChainMembers: false, notifyChainMembers: false, ftptPayMode: 'HOURLY', minHourly: '65.25', maxHourly: '82',
        paidId: 101, slots: [{ date: '2029-01-31', startTime: '22:00:00', endTime: '06:00:00', rate: '350' }],
      }),
    }));
  };
  const button = label => render().find(x => x.type === 'Button' && x.props.children === label);
  const labelled = label => render().find(x => x.type === 'Button' && x.props['aria-label'] === label);
  const setName = value => render().find(x => x.type === 'TextField').props.onChange({ target: { value } });
  const flush = async () => { for (let n = 0; n < 8; n++) await Promise.resolve(); };
  const submit = async () => {
    render().find(x => x.type === 'Stack' && x.props.component === 'form').props.onSubmit({ preventDefault() {} });
    await flush();
  };
  return { calls, id, render, button, labelled, setName, submit, flush,
    scope: value => { current = value; }, busy: value => { blocked = value; } };
}

test('named pattern panel preserves the planned work, confirms management and links to a new draft', async () => {
  const app = namedPatternHost();
  app.button('Save as a shift pattern').props.onClick();
  app.setName('  '); await app.submit();
  assert.equal(app.calls.length, 0);
  assert.match(app.render().find(x => x.type === 'TextField').props.helperText, /1 to 80/);
  app.setName(' Evening shift '); await app.submit();
  const [op, site, input] = app.calls[0];
  assert.equal(op, 'create'); assert.equal(site, 4); assert.equal(input.name, 'Evening shift'); assert.equal(input.job.employmentType, 'PART_TIME');
  assert.deepEqual(JSON.parse(JSON.stringify(input.clockWindows)), [{ startTime: '22:00', endTime: '06:00' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(input.settings)), {
    pay: { ftptPayMode: 'HOURLY', minHourly: '65.25', maxHourly: '82' },
    audience: { visibility: 'LOCUM_CASUAL', escalationRegion: '', postAnonymously: false, notifyPharmacyStaff: false,
      notifyFavoriteStaff: true, notifyChainMembers: false },
    automaticEscalation: { everyHours: 24 },
  });
  assert.doesNotMatch(JSON.stringify(input), /2029-01-31|350|paidId|checkout|paymentId/);
  assert.equal(app.render().find(x => x.type === 'Dialog').props.open, false);
  app.button('My shift patterns').props.onClick(); await app.flush();
  const use = app.labelled('Use Evening shift in a new draft (opens in a new tab)').props;
  assert.equal(use.target, '_blank'); assert.equal(use.rel, 'noopener noreferrer');
  assert.equal(use.href, `/dashboard/owner/post-shift?pattern=${app.id}&pattern_pharmacy_id=4`);
  app.labelled('Rename Evening shift').props.onClick(); app.setName('Night shift'); await app.submit();
  assert.deepEqual(app.calls.at(-1), ['rename', 4, app.id, 'Night shift', 3]);
  app.labelled('Delete Night shift').props.onClick(); assert.equal(app.calls.at(-1)[0], 'rename');
  assert.equal(app.button('Cancel').props.autoFocus, true);
  await app.submit(); assert.deepEqual(app.calls.at(-1), ['remove', 4, app.id, 4]);
  assert.ok(app.render().some(x => String(x.props.children).startsWith('No shift patterns yet.')));
});

test('pattern panel fences another account and reloads before repeating an unconfirmed write', async () => {
  let release, fetches = 0;
  const held = new Promise(resolve => { release = resolve; });
  const app = namedPatternHost({ list: () => ++fetches === 1 ? held : Promise.resolve([]),
    create: async () => { throw new Error('response lost'); } });
  app.button('My shift patterns').props.onClick();
  app.scope(false); release([{ id: app.id, pharmacyId: 4, name: 'Old account pattern', revision: 1 }]); await app.flush();
  assert.equal(app.render().length, 0);
  app.scope(true);
  assert.equal(app.labelled('Use Old account pattern in a new draft (opens in a new tab)'), undefined);
  app.button('Save as a shift pattern').props.onClick(); app.setName('Unknown result'); await app.submit();
  assert.match(app.render().find(x => x.type === 'Alert' && x.props.severity === 'error').props.children, /Reload the list/);
  app.button('Close').props.onClick(); assert.equal(app.button('Save as a shift pattern').props.disabled, true);
  app.button('My shift patterns').props.onClick(); await app.flush();
  assert.equal(app.button('Save as a shift pattern').props.disabled, false);
});

test('named FT/PT pattern opens a fresh same-pharmacy review with optional clocks empty', async () => {
  const id = '3e00a4cf-254a-4207-b39c-9d35d2b6dc09', calls = [], purchase = [];
  const host = realPostShiftHost('owner', {
    pattern: async (site, key) => {
      calls.push(['pattern', site, key]);
      return { ...safeCopySeed, job: { ...safeCopySeed.job, employmentType: 'PART_TIME' }, clockWindows: [] };
    },
    copyRecovery: async scope => { calls.push(['recovery', scope.pharmacyId]); return cleanCopyRecord(); },
    purchaseBoundary: options => {
      purchase.push(options); return { controller: null, view: cleanCopyView(), locator: { kind: 'none' }, visible: false };
    },
  });
  host.changeContext(`?pattern=${id}&pattern_pharmacy_id=4&date=2020-01-01&visibility=PUBLIC&dedicated_user=777`);
  let tree = await host.settle();
  assert.deepEqual(calls, [['recovery', 4], ['pattern', 4, id], ['recovery', 4]]);
  const draft = wizardDraft(tree);
  assert.equal(draft.employmentType, 'PART_TIME'); assert.equal(draft.pharmacyId, 4); assert.equal(draft.editingShiftId, null);
  assert.equal(draft.dedicatedUserId, null); assert.equal(draft.vacancyCount, '1'); assert.equal(draft.slots.length, 0);
  assert.equal(draft.slotRateRows.length, 0); assert.equal(draft.rateWeekday, ''); assert.notEqual(draft.visibility, 'PUBLIC');
  assert.ok(tree.some(n => n.type === 'Alert' && JSON.stringify(n.props.children).includes('Shift pattern opened in an unsaved private draft.')));
  assert.equal(nodeType(tree, 'PostingPatterns').props.canSave, false);
  const shell = nodeType(tree, 'PostShiftWizardShell').props;
  shell.setActiveStep(shell.steps.findIndex(s => s.key === 'review'));
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostingPatterns').props.canSave, true);
  assert.ok(purchase.some(state => state.search === '' && state.freshCopyDraftId && state.applicable));
  assert.equal(host.submitted.length, 0);
});

test('named pattern reads are rejected for mismatched scope, conflicting sources, or a prior recovery', async () => {
  const id = '3e00a4cf-254a-4207-b39c-9d35d2b6dc09', reads = [];
  const host = realPostShiftHost('owner', {
    pattern: async (...args) => { reads.push(args); return safeCopySeed; },
    copyRecovery: async () => ({ ...cleanCopyRecord(), draftWrite: { id: 'prior' } }),
  });
  for (const target of [
    `?pattern=${id}&pattern_pharmacy_id=9`, `?pattern=${id}&pattern_pharmacy_id=4&copy_from=882&copy_pharmacy_id=4`,
    `?pattern=${id}&pattern_pharmacy_id=4`,
  ]) {
    host.changeContext(target);
    const tree = await host.settle();
    assert.equal(nodeType(tree, 'PostShiftWizardShell'), undefined);
    assert.equal(nodeType(tree, 'PrivatePostingDrafts'), undefined);
    assert.equal(nodeType(tree, 'PostingPatterns'), undefined);
    assert.equal(host.submitted.length, 0);
  }
  assert.deepEqual(reads, []);
});

const namedPresetId = '3e00a4cf-254a-4207-b39c-9d35d2b6dc09';
const namedPresetUrl = `?pattern=${namedPresetId}&pattern_pharmacy_id=4`;
const openWizardStep = async (host, tree, key) => {
  const shell = nodeType(tree, 'PostShiftWizardShell').props;
  shell.setActiveStep(shell.steps.findIndex(step => step.key === key));
  return host.settle();
};

test('named pattern restores current pay and audience, then calculates automatic widening in Review only', async () => {
  const site = { id: 4, name: 'Soapstone', software: [], hasChain: true, claimed: false,
    resolvedTimezone: 'Australia/Perth', timezone: 'Australia/Brisbane',
    publicPharmacistAdvertising: { ready: true }, rate_weekday: '60.00' };
  let currentPurchaseSignature;
  const host = realPostShiftHost('owner', {
    purchaseBoundary: options => {
      currentPurchaseSignature = options.formSignature;
      return { controller: { allowLegacy: async () => true, canAct: () => true },
        view: { capability: 'disabled', busy: false, hasRecovery: false }, locator: { kind: 'none' }, visible: false };
    },
    realPricing: true,
    pharmacies: [site],
    copyRecovery: async () => cleanCopyRecord(),
    pattern: async () => ({ ...safeCopySeed,
      eligibleAudience: ['FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN', 'PLATFORM'], settings: {
      pay: { rateType: 'FIXED', rateWeekday: '71.25', paymentPreference: 'TFN', locumSuperIncluded: false },
      audience: { visibility: 'LOCUM_CASUAL', notifyFavoriteStaff: true, postAnonymously: false },
      automaticEscalation: { everyHours: 12 },
    } }),
  });
  host.changeContext(namedPresetUrl);
  let tree = await host.settle(), plan = wizardDraft(tree);
  assert.equal(nodeType(tree, 'PrivatePostingDrafts').props.automaticWideningHours, 12);
  assert.equal(plan.rateWeekday, '71.25'); assert.equal(plan.rateType, 'FIXED'); assert.equal(plan.paymentPreference, 'TFN');
  assert.equal(plan.locumSuperIncluded, false);
  assert.equal(plan.visibility, 'LOCUM_CASUAL'); assert.equal(plan.notifyFavoriteStaff, true); assert.equal(plan.dedicatedUserId, null);
  assert.equal(plan.slots.length, 0); assert.equal(Object.keys(plan.escalationDates).length, 0); assert.equal(host.submitted.length, 0);
  tree = await openWizardStep(host, tree, 'visibility');
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationPlan.mode, 'auto');
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationPlan.everyHours, 12);
  tree = await openWizardStep(host, tree, 'timetable');
  const selected = dayjs().add(3, 'day').format('YYYY-MM-DD');
  nodeType(tree, 'PostShiftTimetableStep').props.setSlots([slot(selected)]);
  tree = await host.settle(); assert.equal(Object.keys(wizardDraft(tree).escalationDates).length, 0);
  const reviewAt = Date.now(); tree = await openWizardStep(host, tree, 'review'); plan = wizardDraft(tree);
  assert.equal(nodeType(tree, 'PrivatePostingDrafts').props.automaticWideningHours, 12);
  assert.equal(plan.slots[0].date, selected);
  assert.deepEqual(Object.keys(plan.escalationDates), ['OWNER_CHAIN', 'PLATFORM']);
  assert.match(plan.escalationDates.OWNER_CHAIN, /Z$/);
  assert.match(plan.escalationDates.PLATFORM, /Z$/);
  const first = dayjs(plan.escalationDates.OWNER_CHAIN).valueOf(), second = dayjs(plan.escalationDates.PLATFORM).valueOf();
  assert.ok(Math.abs(first - reviewAt - 12 * 3600000) < 61000); assert.equal(second - first, 12 * 3600000);
  const retained = JSON.stringify(plan.escalationDates);
  tree = await host.settle(); assert.equal(JSON.stringify(wizardDraft(tree).escalationDates), retained);
  const wideningCopy = tree.find(node => node.type === 'Typography'
    && JSON.stringify(node.props.children).includes('interval calculated'));
  assert.match(JSON.stringify(wideningCopy.props.children), /pharmacy.s local time/i);
  for (const [tier, stamp] of Object.entries(plan.escalationDates)) {
    const line = tree.find(node => node.type === 'li' && node.key === tier);
    const expected = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Perth', hour: 'numeric', minute: '2-digit', hour12: true,
    }).format(new Date(stamp)).replace(/\s/g, '').toLowerCase();
    assert.ok(JSON.stringify(line.props.children).replace(/\s/g, '').toLowerCase().includes(expected));
  }
  assert.equal(host.submitted.length, 0);
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  const review = nodeType(tree, 'FormControlLabel');
  assert.match(review.props.label, /reviewed.*audiences and times/);
  review.props.control.props.onChange(null, true);
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);
  const reviewedQuoteSignature = currentPurchaseSignature;
  assert.notEqual(reviewedQuoteSignature, 'widening-times-need-review');
  const previouslyApprovedSubmit = nodeType(tree, 'PostShiftWizardShell').props.onSubmit;
  site.resolvedTimezone = 'Australia/Adelaide';
  tree = await host.settle();
  assert.equal(currentPurchaseSignature, 'widening-times-need-review');
  assert.notEqual(currentPurchaseSignature, reviewedQuoteSignature);
  assert.equal(JSON.stringify(wizardDraft(tree).escalationDates), retained);
  assert.equal(nodeType(tree, 'FormControlLabel').props.control.props.checked, false);
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  await previouslyApprovedSubmit();
  assert.equal(host.submitted.length, 0);
  nodeType(tree, 'FormControlLabel').props.control.props.onChange(null, true);
  tree = await host.settle();
  assert.notEqual(currentPurchaseSignature, 'widening-times-need-review');
  assert.notEqual(currentPurchaseSignature, reviewedQuoteSignature);
  assert.equal(JSON.stringify(wizardDraft(tree).escalationDates), retained);
  tree = await openWizardStep(host, tree, 'timetable');
  nodeType(tree, 'PostShiftTimetableStep').props.setSlots([slot(dayjs().add(4, 'day').format('YYYY-MM-DD'))]);
  tree = await openWizardStep(host, await host.settle(), 'review');
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  tree = await openWizardStep(host, tree, 'visibility');
  nodeType(tree, 'PostShiftVisibilityStep').props.setEscalationPlan({ mode: 'off', everyHours: 12 });
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PrivatePostingDrafts').props.automaticWideningHours, undefined);
});

test('named widening Review never asks for approval when the pharmacy local times cannot be shown', async () => {
  for (const siteZone of [{}, { resolvedTimezone: 'Invalid/Zone', timezone: 'Australia/Sydney' }]) {
    const host = realPostShiftHost('owner', {
      pharmacies: [{ id: 4, name: 'Current site', software: [], hasChain: true, claimed: false,
        publicPharmacistAdvertising: { ready: true }, ...siteZone }],
      copyRecovery: async () => cleanCopyRecord(),
      pattern: async () => ({ ...safeCopySeed,
        eligibleAudience: ['FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN', 'PLATFORM'], settings: {
          pay: {}, audience: { visibility: 'LOCUM_CASUAL' }, automaticEscalation: { everyHours: 12 },
        } }),
    });
    host.changeContext(namedPresetUrl);
    let tree = await host.settle();
    tree = await openWizardStep(host, tree, 'timetable');
    nodeType(tree, 'PostShiftTimetableStep').props.setSlots([slot(dayjs().add(3, 'day').format('YYYY-MM-DD'))]);
    tree = await openWizardStep(host, await host.settle(), 'review');
    const schedule = Object.values(wizardDraft(tree).escalationDates);
    assert.ok(schedule.length > 0 && schedule.every(stamp => stamp.endsWith('Z')));
    assert.ok(tree.some(node => node.type === 'Alert' && JSON.stringify(node.props.children).includes('pharmacy’s local widening times')));
    assert.equal(nodeType(tree, 'FormControlLabel'), undefined);
    const shell = nodeType(tree, 'PostShiftWizardShell').props;
    assert.equal(shell.submitDisabled, true);
    await shell.onSubmit();
    assert.equal(host.submitted.length, 0);
  }
});

test('a removed named audience and stale region stay unselected, automatic widening is not enabled', async () => {
  const host = realPostShiftHost('owner', {
    pharmacies: [{ id: 4, name: 'Current site', software: [], hasChain: false, claimed: false, publicPharmacistAdvertising: { ready: true },
      regionalEscalation: { enabled: true, regions: ['new-region'] } }],
    copyRecovery: async () => cleanCopyRecord(),
    pattern: async () => ({ ...safeCopySeed, settings: {
      pay: {}, audience: { visibility: 'REGION', escalationRegion: 'removed-region', notifyChainMembers: true },
      automaticEscalation: { everyHours: 24 },
    } }),
  });
  host.changeContext(namedPresetUrl); let tree = await host.settle();
  assert.equal(wizardDraft(tree).visibility, ''); assert.equal(wizardDraft(tree).escalationRegion, '');
  assert.equal(wizardDraft(tree).notifyChainMembers, false); assert.equal(Object.keys(wizardDraft(tree).escalationDates).length, 0);
  assert.ok(tree.some(node => node.type === 'Alert' && JSON.stringify(node.props.children).includes('starting audience is not currently available')));
  tree = await openWizardStep(host, tree, 'visibility');
  const controls = nodeType(tree, 'PostShiftVisibilityStep').props;
  assert.equal(controls.escalationPlan.mode, 'off'); assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  controls.setVisibility('FULL_PART_TIME'); tree = await host.settle(); assert.equal(wizardDraft(tree).visibility, 'FULL_PART_TIME');
  assert.equal(Object.keys(wizardDraft(tree).escalationDates).length, 0); assert.equal(host.submitted.length, 0);
});

test('a named public audience is never restored when authoritative posting tiers exclude it', async () => {
  const host = realPostShiftHost('owner', {
    pharmacies: [{ id: 4, name: 'Current site', software: [], hasChain: false, claimed: false,
      publicPharmacistAdvertising: { ready: true } }],
    copyRecovery: async () => cleanCopyRecord(),
    pattern: async () => ({ ...safeCopySeed, eligibleAudience: ['FULL_PART_TIME', 'LOCUM_CASUAL'], settings: {
      pay: {}, audience: { visibility: 'PLATFORM', postAnonymously: true }, automaticEscalation: { everyHours: 12 },
    } }),
  });
  host.changeContext(namedPresetUrl); let tree = await host.settle();
  assert.equal(wizardDraft(tree).visibility, '');
  assert.equal(wizardDraft(tree).postAnonymously, false);
  tree = await openWizardStep(host, tree, 'visibility');
  assert.deepEqual(Array.from(nodeType(tree, 'PostShiftVisibilityStep').props.allowedVis), ['FULL_PART_TIME', 'LOCUM_CASUAL']);
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationPlan.mode, 'off');
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  assert.equal(host.submitted.length, 0);
});
test('Brisbane calendar keeps a valid 02:30 even when the device jumps from 02:00 to 03:00', () => {
  for (const [deviceZone, date] of [['Australia/Sydney', '2027-10-03'], ['America/Los_Angeles', '2027-03-14']]) {
    inTimezone(deviceZone, () => {
      const host = harness();
      host.render().setSlots([slot(date, '02:30', '03:00')]);
      const state = host.render();
      assert.equal(state.slots[0].startTime, '02:30');
      assert.equal(state.calendarEvents.length, 1, deviceZone + ' hid the valid Brisbane slot');
      const event = state.calendarEvents[0];
      assert.equal(local(event).start, date + 'T02:30');
      assert.equal(helpers.localizer.format(event.start, 'HH:mm'), '02:30');
      assert.equal(helpers.localizer.getMinutesFromMidnight(event.start), 150);
      assert.equal(helpers.localizer.getDstOffset(event.start, event.end), 0);
      assert.equal(helpers.localizer.getSlotDate(event.start, 0, 150).toISOString(), event.start.toISOString());
      const markup = renderToStaticMarkup(createElement(Calendar, {
        localizer: helpers.localizer, events: [event], date: event.start, getNow: () => event.start,
        view: 'day', toolbar: false, step: 15, timeslots: 4,
        onNavigate() {}, onView() {},
      }));
      assert.match(markup, /rbc-event-content[^>]*>2:30 AM — 3:00 AM<\/div>/i);
    });
  }
});

const anchorPharmacies = [
  { id: 4, name: 'Perth pharmacy', resolvedTimezone: 'Australia/Perth', software: [] },
  { id: 5, name: 'Sydney pharmacy', resolvedTimezone: 'Australia/Sydney', software: [] },
];
class PharmacyMonthBoundaryClock extends Date {
  constructor(...args) { super(...(args.length ? args : ['2027-01-31T13:30:00.000Z'])); }
}
function calendarFromWizard(tree) {
  return uiTreeNodes(calendarStep(nodeType(tree, 'PostShiftTimetableStep').props), node => node.type === 'Calendar')[0];
}
function calendarMonthLabel(tree) {
  const { localizer, date, getNow, view, events } = calendarFromWizard(tree).props;
  const markup = renderToStaticMarkup(createElement(Calendar, { localizer, date, getNow, view, events, onNavigate() {}, onView() {} }));
  return markup.match(/rbc-toolbar-label">([^<]+)</)?.[1];
}

test('an untouched calendar follows the pharmacy across midnight without losing a manually navigated date', async () => {
  const host = realPostShiftHost('owner', { pharmacies: anchorPharmacies, calendarClock: PharmacyMonthBoundaryClock });
  let tree = await openWizardStep(host, await host.settle(), 'timetable');
  assert.equal(calendarMonthLabel(tree), 'January 2027');
  assert.equal(calendarFromWizard(tree).props.date.toISOString(), '2027-01-31T00:00:00.000Z');

  tree = await openWizardStep(host, tree, 'details');
  nodeType(tree, 'PostShiftDetailsStep').props.setPharmacyId(5);
  tree = await openWizardStep(host, await host.settle(), 'timetable');
  assert.equal(calendarMonthLabel(tree), 'February 2027');
  assert.equal(calendarFromWizard(tree).props.date.toISOString(), '2027-02-01T00:00:00.000Z');

  calendarFromWizard(tree).props.onNavigate(new Date('2027-04-07T00:00:00.000Z'));
  tree = await openWizardStep(host, await host.settle(), 'details');
  nodeType(tree, 'PostShiftDetailsStep').props.setPharmacyId(4);
  tree = await openWizardStep(host, await host.settle(), 'timetable');
  assert.equal(calendarMonthLabel(tree), 'April 2027');
  assert.equal(calendarFromWizard(tree).props.date.toISOString(), '2027-04-07T00:00:00.000Z');
  assert.equal(host.submitted.length, 0);
});

for (const entry of ['prefilled', 'existing']) {
  test(`the calendar preserves the ${entry} overnight slot and anchor rather than going to pharmacy today`, async () => {
    const host = realPostShiftHost('owner', { pharmacies: anchorPharmacies, calendarClock: PharmacyMonthBoundaryClock,
      shiftDetail: async () => ({ id: 73, pharmacy: 4, roleNeeded: 'PHARMACIST', employmentType: 'LOCUM',
        slots: [slot('2027-03-10', '22:00', '06:00')] }) });
    host.changeContext(entry === 'existing' ? '?edit=73'
      : '?pharmacy=4&date=2027-03-10&start=22:00&end=06:00');
    const tree = await openWizardStep(host, await host.settle(), 'timetable');
    assert.equal(calendarMonthLabel(tree), 'March 2027');
    const [event] = calendarFromWizard(tree).props.events;
    assert.deepEqual(local(event), { start: '2027-03-10T22:00', end: '2027-03-11T06:00' });
    assert.equal(host.submitted.length, 0);
  });
}


function renderedWidening(tree, overrides = {}) {
  const nodes = [];
  function visit(node) {
    if (Array.isArray(node)) node.forEach(visit);
    else if (node && typeof node === 'object') {
      if (typeof node.type === 'function') visit(node.type(node.props));
      else { nodes.push(node); visit(node.props?.children); }
    }
  }
  visit(visibilityStep.default({ ...nodeType(tree, 'PostShiftVisibilityStep').props, ...overrides }));
  return nodes;
}
const wideningInputs = tree => renderedWidening(tree).filter(node => node.type === 'TextField' && node.props.type === 'datetime-local');
const manualSite = { id: 4, name: 'Sydney pharmacy', software: [], hasChain: true, claimed: false,
  resolvedTimezone: 'Australia/Sydney', timezone: 'Australia/Brisbane' };
const firstWidening = '2027-01-15T23:10:17+11:00';
const secondWidening = '2027-01-15T13:30:00+00:00';
function manualWideningHost(pharmacy, fields = {}) {
  let hydrated = false;
  const host = realPostShiftHost('owner', {
    pharmacies: [pharmacy],
    shiftDetail: async () => {
      // The harness rebuilds router wrapper props even when only the child edited.
      if (hydrated) return new Promise(() => {});
      hydrated = true;
      return { id: 81, pharmacy: 4, roleNeeded: 'ASSISTANT', employmentType: 'CASUAL',
        visibility: 'FULL_PART_TIME', slots: [slot(dayjs().add(3, 'day').format('YYYY-MM-DD'), '09:00', '17:00')],
        escalateToLocumCasual: firstWidening, escalateToOwnerChain: secondWidening, ...fields };
    },
  });
  host.changeContext('?edit=81');
  return host;
}

test('authorized editing displays saved group choices and only sends explicitly changed choices', async () => {
  for (const touched of [false, true]) {
    const host = manualWideningHost(manualSite, {
      wideningNoticeChoices: { notifyPharmacyStaff: true, notifyFavoriteStaff: false, notifyChainMembers: true },
    });
    let tree = await openWizardStep(host, await host.settle(), 'visibility');
    const visibility = nodeType(tree, 'PostShiftVisibilityStep').props;
    assert.equal(visibility.editingWideningNotices, true);
    assert.deepEqual([visibility.notifyPharmacyStaff, visibility.notifyFavoriteStaff, visibility.notifyChainMembers], [true, false, true]);
    assert.deepEqual([visibility.showNotifyPharmacyStaff, visibility.showNotifyFavoriteStaff, visibility.showNotifyChainMembers], [true, true, true]);
    const staffSwitch = renderedWidening(tree).find(node => node.type === 'Switch' && node.props.checked === true);
    assert.ok(staffSwitch);
    if (touched) staffSwitch.props.onChange({}, false);
    tree = await host.settle();
    await nodeType(await openWizardStep(host, tree, 'review'), 'PostShiftWizardShell').props.onSubmit();
    assert.equal(host.submitted.length, 1);
    const body = host.submitted[0];
    assert.equal(Object.hasOwn(body, 'notify_pharmacy_staff'), touched);
    if (touched) assert.equal(body.notify_pharmacy_staff, false);
    assert.equal(Object.hasOwn(body, 'notify_favorite_staff'), false);
    assert.equal(Object.hasOwn(body, 'notify_chain_members'), false);
    assert.equal(body.escalate_to_owner_chain, secondWidening);
  }
});

test('edit without the scoped notice projection does not render the choice', async () => {
  const host = manualWideningHost(manualSite);
  const tree = await openWizardStep(host, await host.settle(), 'visibility');
  const visibility = nodeType(tree, 'PostShiftVisibilityStep').props;
  assert.equal(visibility.editingWideningNotices, false);
  assert.deepEqual([visibility.showNotifyPharmacyStaff, visibility.showNotifyFavoriteStaff, visibility.showNotifyChainMembers], [false, false, false]);
});

test('manual widening keeps exact stored offsets and compares instants, while picker and auto rows show pharmacy time', async () => {
  const host = manualWideningHost(manualSite);
  let tree = await openWizardStep(host, await host.settle(), 'visibility');
  assert.equal(wideningInputs(tree)[0].props.value, '2027-01-15T23:10');
  assert.equal(wideningInputs(tree)[1].props.value, '2027-01-16T00:30');
  assert.ok(!renderedWidening(tree).some(node => node.props?.children === 'Each group should open after the one before it. Check the times above.'));
  const auto = renderedWidening(tree, { escalationPlan: { mode: 'auto', everyHours: 12 },
    escalationDates: { LOCUM_CASUAL: '2027-01-15T12:10:00Z' } });
  const pharmacyTime = postingWindow.formatPharmacyShiftInstant('2027-01-15T12:10:00Z', 'Australia/Sydney');
  assert.ok(pharmacyTime && auto.some(node => node.props?.children === pharmacyTime));
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationDates.LOCUM_CASUAL, firstWidening);
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationDates.OWNER_CHAIN, secondWidening);
  wideningInputs(tree)[0].props.onChange({ target: { value: '2027-01-15T23:10' } });
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationDates.LOCUM_CASUAL, firstWidening);
  await nodeType(await openWizardStep(host, tree, 'review'), 'PostShiftWizardShell').props.onSubmit();
  assert.equal(host.submitted[0]?.escalate_to_locum_casual, firstWidening);
  assert.equal(host.submitted[0]?.escalate_to_owner_chain, secondWidening);
  assert.equal(host.submitted[0]?.escalate_to_platform, null);
});

test('manual widening retains an invalid gap or fold for correction without submitting the previous value', async () => {
  for (const wall of ['2027-04-04T02:30', '2027-10-03T02:30']) {
    const host = manualWideningHost(manualSite, { escalateToOwnerChain: null });
    let tree = await openWizardStep(host, await host.settle(), 'visibility');
    wideningInputs(tree)[0].props.onChange({ target: { value: wall } });
    tree = await host.settle();
    assert.equal(wideningInputs(tree)[0].props.value, wall);
    assert.equal(wideningInputs(tree)[0].props.error, true);
    assert.ok(renderedWidening(tree).some(node => node.props?.role === 'alert' && String(node.props.children).includes('occurs twice')));
    assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
    await nodeType(await openWizardStep(host, tree, 'review'), 'PostShiftWizardShell').props.onSubmit();
    assert.equal(host.submitted.length, 0);
    tree = await openWizardStep(host, await host.settle(), 'visibility');
    wideningInputs(tree)[0].props.onChange({ target: { value: '2027-02-01T13:30' } });
    tree = await host.settle();
    assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationDates.LOCUM_CASUAL, '2027-02-01T02:30:00.000Z');
    assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);
  }
});

test('old wall times require a deliberate choosing or clearing action; an unknown zone cannot use device time', async () => {
  const oldWall = '2027-01-15T09:30';
  const host = realPostShiftHost('owner', { pharmacies: [manualSite], realPricing: true });
  let tree = await host.settle();
  nodeType(tree, 'PrivatePostingDrafts').props.onRestore({
    id: 'old-draft', pharmacy_id: 4, revision: 1, payload: {
      roleNeeded: 'ASSISTANT', employmentType: 'CASUAL', visibility: 'FULL_PART_TIME',
      escalationDates: { LOCUM_CASUAL: oldWall }, slots: [],
    },
  });
  tree = await openWizardStep(host, await host.settle(), 'visibility');
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationDates.LOCUM_CASUAL, oldWall);
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  assert.equal(wideningInputs(tree)[0].props.value, oldWall);
  renderedWidening(tree).find(node => node.props?.children === 'Use this time').props.onClick();
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationDates.LOCUM_CASUAL, '2027-01-14T22:30:00.000Z');
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);

  const unknown = manualWideningHost({ ...manualSite, resolvedTimezone: undefined, timezone: undefined }, { escalateToOwnerChain: null });
  tree = await openWizardStep(unknown, await unknown.settle(), 'visibility');
  assert.equal(wideningInputs(tree)[0].props.value, '');
  assert.ok(renderedWidening(tree).some(node => node.props?.children === 'Pharmacy local time unavailable'));
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);
  const keepStoredSubmit = nodeType(await openWizardStep(unknown, tree, 'review'), 'PostShiftWizardShell').props.onSubmit;
  tree = await openWizardStep(unknown, await unknown.settle(), 'visibility');
  wideningInputs(tree)[0].props.onChange({ target: { value: oldWall } });
  tree = await unknown.settle();
  assert.ok(renderedWidening(tree).some(node => node.props?.role === 'alert' && String(node.props.children).includes('Check the pharmacy’s time zone')));
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  await keepStoredSubmit();
  assert.equal(unknown.submitted.length, 0);
  renderedWidening(tree).find(node => node.props?.children === 'Clear time').props.onClick();
  tree = await unknown.settle();
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationDates.LOCUM_CASUAL, '');
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);
});

test('the owner can edit an unrelated field when an already posted widening instant is known but the pharmacy time zone is not', async () => {
  const retainedEarlierSecond = '2027-01-15T11:30:00+00:00';
  const unknown = manualWideningHost({ ...manualSite, resolvedTimezone: undefined, timezone: undefined },
    { escalateToOwnerChain: retainedEarlierSecond });
  let tree = await unknown.settle();
  nodeType(tree, 'PostShiftDetailsStep').props.setDescription('Updated handover information');
  tree = await openWizardStep(unknown, await unknown.settle(), 'visibility');
  assert.ok(renderedWidening(tree).some(node => node.props?.children === 'Each group should open after the one before it. Check the times above.'));
  tree = await openWizardStep(unknown, tree, 'review');
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);
  await nodeType(tree, 'PostShiftWizardShell').props.onSubmit();
  assert.equal(unknown.submitted.length, 1);
  assert.equal(unknown.submitted[0].description, 'Updated handover information');
  assert.equal(unknown.submitted[0].escalate_to_locum_casual, firstWidening);
  assert.equal(unknown.submitted[0].escalate_to_owner_chain, retainedEarlierSecond);
  assert.equal(unknown.submitted[0].escalate_to_region, null);
});

test('an invalid manual widening edit cannot confirm an older FT/PT quote but an issued receipt still resumes exactly', async () => {
  const attemptedConfirmations = [], retriedBodies = [];
  let latestFormSignature, issuedBody;
  let view = { capability: 'enabled', busy: false, hasRecovery: false, purchases: [] };
  const controller = {
    review: async (_draft, payload, signature) => {
      view = { ...view, quote: { quote_token: 'reviewed-quote', policy: {} }, reviewedPayload: payload, formSignature: signature };
    },
    confirm: (...args) => attemptedConfirmations.push(args),
    retryPending: () => retriedBodies.push(issuedBody),
  };
  const host = realPostShiftHost('owner', {
    pharmacies: [manualSite], mountPurchasePanel: true, pricing: { minHourly: '60', maxHourly: '70' },
    purchaseBoundary: options => {
      latestFormSignature = options.formSignature;
      return { controller, view, locator: { kind: 'none' }, visible: options.applicable };
    },
  });
  let tree = await host.settle();
  const details = nodeType(tree, 'PostShiftDetailsStep').props;
  details.setRoleNeeded('PHARMACIST'); details.setEmploymentType('FULL_TIME');
  details.setDescription('Review exact posting');
  tree = await openWizardStep(host, await host.settle(), 'visibility');
  let visibility = nodeType(tree, 'PostShiftVisibilityStep').props;
  visibility.setEscalationPlan({ mode: 'custom', everyHours: 24 });
  tree = await host.settle();
  wideningInputs(tree)[0].props.onChange({ target: { value: '2027-02-01T13:30' } });
  tree = await host.settle();
  const purchaseButton = (nodes, label) => nodes.find(node => node.type === 'Button' && node.props.children === label);
  const acceptPurchase = nodes => nodes.find(node => node.type === 'FormControlLabel'
    && node.props.label === 'I have reviewed this retained posting, price and all purchase terms.')
    .props.control.props.onChange({ target: { checked: true } });
  purchaseButton(tree, 'Review posting price and terms').props.onClick();
  tree = await host.settle();
  assert.equal(view.formSignature, latestFormSignature);
  assert.equal(view.reviewedPayload.escalate_to_locum_casual, '2027-02-01T02:30:00.000Z');
  acceptPurchase(tree);
  tree = await host.settle();
  const previouslyCheckedConfirm = purchaseButton(tree, 'Save purchase and continue').props;
  assert.equal(previouslyCheckedConfirm.disabled, false);

  wideningInputs(tree)[0].props.onChange({ target: { value: '2027-10-03T02:30' } });
  tree = await host.settle();
  assert.equal(latestFormSignature, 'manual-widening-needs-review');
  assert.notEqual(view.formSignature, latestFormSignature);
  const currentConfirm = purchaseButton(tree, 'Save purchase and continue').props;
  assert.equal(currentConfirm.disabled, true);
  currentConfirm.onClick(); previouslyCheckedConfirm.onClick();
  assert.equal(attemptedConfirmations.length, 0);
  assert.equal(host.submitted.length, 0);

  issuedBody = JSON.stringify({ quote_token: 'issued-earlier', request_key: 'retained-request', posting_payload: view.reviewedPayload });
  view = { capability: 'enabled', busy: false, hasRecovery: true, hasPendingRequest: true, purchases: [],
    pendingReview: { policy: {}, postingPayload: view.reviewedPayload } };
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  acceptPurchase(tree);
  tree = await host.settle();
  const retry = purchaseButton(tree, 'Retry saved request').props;
  assert.equal(retry.disabled, false);
  retry.onClick();
  assert.deepEqual(retriedBodies, [issuedBody]);
  assert.equal(host.submitted.length, 0);
});

test('Web refuses a stale submit after ordinary automatic widening cadence changes', async () => {
  const host = realPostShiftHost('owner', { pharmacies: [manualSite], ordinaryAuto: true, pricing: { minHourly: '60', maxHourly: '70' } });
  let tree = await host.settle();
  const details = nodeType(tree, 'PostShiftDetailsStep').props;
  details.setRoleNeeded('PHARMACIST');
  details.setEmploymentType('FULL_TIME');
  details.setDescription('Automatic widening at the pharmacy');
  tree = await openWizardStep(host, await host.settle(), 'visibility');
  nodeType(tree, 'PostShiftVisibilityStep').props.setEscalationPlan({ mode: 'auto', everyHours: 12 });
  tree = await openWizardStep(host, await host.settle(), 'review');
  const staleSubmit = nodeType(tree, 'PostShiftWizardShell').props.onSubmit;
  tree = await openWizardStep(host, tree, 'visibility');
  nodeType(tree, 'PostShiftVisibilityStep').props.setEscalationPlan({ mode: 'auto', everyHours: 24 });
  tree = await openWizardStep(host, await host.settle(), 'review');
  await staleSubmit();
  assert.equal(host.submitted.length, 0);
  await nodeType(await host.settle(), 'PostShiftWizardShell').props.onSubmit();
  assert.equal(host.submitted.length, 1);
  assert.match(host.submitted[0].escalate_to_locum_casual, /Z$/);
});

test('choosing an overnight interval in the actual Web calendar keeps pharmacy date and clock in the posting request', async () => {
  const jsx = (type, props) => ({ type, props });
  const glyph = (name) => ({ __esModule: true, default: name });
  const timetableStep = execute('./PostShiftTimetableStep.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@mui/material': Object.fromEntries('Alert Box Button Checkbox Chip FormControlLabel Grid IconButton Paper Stack Switch TextField Tooltip Typography'
      .split(' ').map(name => [name, name])),
    '@mui/icons-material/Add': glyph('Add'), '@mui/icons-material/Edit': glyph('Edit'),
    '@mui/icons-material/Delete': glyph('Delete'), '@mui/icons-material/Block': glyph('Block'),
    'react-big-calendar': { Calendar: 'Calendar' }, 'react-big-calendar/lib/css/react-big-calendar.css': {},
    '@mui/x-date-pickers/LocalizationProvider': { LocalizationProvider: 'LocalizationProvider' },
    '@mui/x-date-pickers/AdapterDayjs': { AdapterDayjs: 'AdapterDayjs' },
    '@mui/x-date-pickers/DatePicker': { DatePicker: 'DatePicker' },
    dayjs, './helpers': helpers,
  });
  function findCalendar(value) {
    if (Array.isArray(value)) return value.map(findCalendar).find(Boolean);
    if (!value || typeof value !== 'object') return undefined;
    return value.type === 'Calendar' ? value : findCalendar(value.props?.children);
  }
  const host = realPostShiftHost('owner', { pharmacies: [manualSite] });
  let nodes = await host.settle();
  nodeType(nodes, 'PostShiftDetailsStep').props.setRoleNeeded('PHARMACIST');
  nodes = await openWizardStep(host, await host.settle(), 'timetable');
  nodeType(nodes, 'PostShiftTimetableStep').props.setCalendarView('day');
  nodes = await host.settle();
  const step = nodeType(nodes, 'PostShiftTimetableStep').props;
  const calendar = findCalendar(timetableStep.default(step));
  assert.ok(calendar);
  const start = step.todayStart.add(3, 'day').hour(22).minute(30).toDate();
  const end = step.todayStart.add(4, 'day').hour(2).minute(30).toDate();
  const day = step.todayStart.add(3, 'day').format('YYYY-MM-DD');
  calendar.props.onSelectSlot({ start, end, slots: [start] });
  nodes = await host.settle();
  const picked = nodeType(nodes, 'PostShiftTimetableStep').props;
  assert.deepEqual(JSON.parse(JSON.stringify(picked.selectedDateTimes[day])), { startTime: '22:30', endTime: '02:30' });
  assert.equal(picked.handleAddSelectedDate(day), true);
  nodes = await host.settle();
  await nodeType(nodes, 'PostShiftWizardShell').props.onSubmit();
  assert.deepEqual(JSON.parse(JSON.stringify(host.submitted[0].slots.map(s =>
    [s.date, s.start_time, s.end_time]))), [[day, '22:30', '02:30']]);
});

test('changing the starting audience drops only provisional widening controls that become hidden', async () => {
  const host = manualWideningHost(manualSite);
  let tree = await openWizardStep(host, await host.settle(), 'visibility');
  const [locum] = wideningInputs(tree);
  locum.props.onChange({ target: { value: '2027-10-03T02:30' } });
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  nodeType(tree, 'PostShiftVisibilityStep').props.setVisibility('LOCUM_CASUAL');
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);
  assert.equal(wideningInputs(tree)[0].props.value, '2027-01-16T00:30');
  await nodeType(await openWizardStep(host, tree, 'review'), 'PostShiftWizardShell').props.onSubmit();
  assert.equal(host.submitted[0].escalate_to_owner_chain, secondWidening);
  assert.equal(host.submitted[0].escalate_to_locum_casual, firstWidening);
  tree = await openWizardStep(host, await host.settle(), 'visibility');
  nodeType(tree, 'PostShiftVisibilityStep').props.setVisibility('FULL_PART_TIME');
  tree = await host.settle();
  assert.equal(wideningInputs(tree)[0].props.value, '2027-01-15T23:10');
  assert.equal(wideningInputs(tree)[0].props.error, false);
});

test('changing audience retains a provisional edit for a still-editable tier but never sends a hidden unresolved legacy wall value', async () => {
  const host = manualWideningHost(manualSite, { escalateToLocumCasual: '2027-01-15T09:30' });
  let tree = await openWizardStep(host, await host.settle(), 'visibility');
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  wideningInputs(tree)[1].props.onChange({ target: { value: '2027-10-03T02:30' } });
  tree = await host.settle();
  nodeType(tree, 'PostShiftVisibilityStep').props.setVisibility('LOCUM_CASUAL');
  tree = await host.settle();
  assert.equal(wideningInputs(tree)[0].props.value, '2027-10-03T02:30');
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  wideningInputs(tree)[0].props.onChange({ target: { value: '2027-01-16T00:30' } });
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);
  await nodeType(await openWizardStep(host, tree, 'review'), 'PostShiftWizardShell').props.onSubmit();
  assert.equal(host.submitted[0].escalate_to_locum_casual, null);
  assert.equal(host.submitted[0].escalate_to_owner_chain, secondWidening);
});

test('returning to a pharmacy after restoring its draft uses the pharmacy default rates', async () => {
  const first = { ...manualSite, rate_weekday: '60' };
  const second = { ...manualSite, id: 5, name: 'Other pharmacy', rate_weekday: '80' };
  const host = realPostShiftHost('owner', { pharmacies: [first, second], realPricing: true });
  let tree = await host.settle();
  const draft = () => nodeType(tree, 'PrivatePostingDrafts').props;
  assert.equal(draft().onRestore({ id: 'rate-draft', pharmacy_id: 4, revision: 1, payload: {
    roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', rateType: 'FIXED', rateWeekday: '70', slots: [],
  } }), true);
  tree = await host.settle();
  assert.equal(draft().draft().rateWeekday, '70');
  nodeType(tree, 'PostShiftDetailsStep').props.setPharmacyId(5);
  tree = await host.settle();
  assert.equal(draft().draft().rateWeekday, '80');
  nodeType(tree, 'PostShiftDetailsStep').props.setPharmacyId(4);
  tree = await host.settle();
  assert.equal(draft().draft().rateWeekday, '60');
});

test('changing pharmacy drops an unresolved edit but preserves already retained private-draft instants', async () => {
  const otherSite = { ...manualSite, id: 5, name: 'Brisbane pharmacy', resolvedTimezone: 'Australia/Brisbane' };
  const host = realPostShiftHost('owner', { pharmacies: [manualSite, otherSite], realPricing: true });
  let tree = await host.settle();
  nodeType(tree, 'PostShiftDetailsStep').props.setPharmacyId(4);
  tree = await host.settle();
  nodeType(tree, 'PrivatePostingDrafts').props.onRestore({
    id: 'site-draft', pharmacy_id: 4, revision: 1, payload: {
      roleNeeded: 'ASSISTANT', employmentType: 'CASUAL', visibility: 'FULL_PART_TIME',
      escalationDates: { LOCUM_CASUAL: firstWidening, OWNER_CHAIN: secondWidening }, slots: [],
    },
  });
  tree = await openWizardStep(host, await host.settle(), 'visibility');
  wideningInputs(tree)[0].props.onChange({ target: { value: '2027-10-03T02:30' } });
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  tree = await openWizardStep(host, tree, 'details');
  nodeType(tree, 'PostShiftDetailsStep').props.setPharmacyId(5);
  tree = await openWizardStep(host, await host.settle(), 'visibility');
  const visibility = nodeType(tree, 'PostShiftVisibilityStep').props;
  assert.equal(visibility.wideningTimezone, 'Australia/Brisbane');
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);
  assert.equal(wideningInputs(tree)[0].props.value, '2027-01-15T22:10');
  assert.equal(visibility.escalationDates.LOCUM_CASUAL, firstWidening);
  assert.equal(visibility.escalationDates.OWNER_CHAIN, secondWidening);
});

for (const schedule of ['omitted', 'fixed']) {
  test(`restoring a legacy private draft with widening dates ${schedule} replaces the previous form’s schedule`, async () => {
    const host = realPostShiftHost('owner', { pharmacies: [manualSite], realPricing: true });
    let tree = await host.settle();
    const ordinaryDraft = {
      roleNeeded: 'ASSISTANT', employmentType: 'FULL_TIME', visibility: 'FULL_PART_TIME',
      description: 'Saved pharmacy posting', minHourly: '60', maxHourly: '70', slots: [],
    };
    const load = (tree, id, payload) => nodeType(tree, 'PrivatePostingDrafts').props.onRestore({
      id, pharmacy_id: 4, revision: 1, payload,
    });
    load(tree, 'old-draft', { ...ordinaryDraft, escalationDates: { LOCUM_CASUAL: firstWidening, OWNER_CHAIN: secondWidening } });
    tree = await openWizardStep(host, await host.settle(), 'visibility');
    const old = nodeType(tree, 'PostShiftVisibilityStep').props;
    assert.equal(old.escalationPlan.mode, 'custom');
    assert.equal(old.escalationDates.LOCUM_CASUAL, firstWidening);
    assert.equal(old.escalationDates.OWNER_CHAIN, secondWidening);

    const expected = schedule === 'fixed' ? { LOCUM_CASUAL: firstWidening } : {};
    load(tree, 'replacement-draft', schedule === 'fixed' ? { ...ordinaryDraft, escalationDates: expected } : ordinaryDraft);
    tree = await openWizardStep(host, await host.settle(), 'visibility');
    const replacement = nodeType(tree, 'PostShiftVisibilityStep').props;
    assert.equal(replacement.escalationPlan.mode, schedule === 'fixed' ? 'custom' : 'off');
    assert.deepEqual(JSON.parse(JSON.stringify(replacement.escalationDates)), expected);
    assert.equal(host.submitted.length, 0, 'restoring a saved draft never submits');

    tree = await openWizardStep(host, tree, 'review');
    await nodeType(tree, 'PostShiftWizardShell').props.onSubmit();
    assert.equal(host.submitted.length, 1);
    assert.equal(host.submitted[0].escalate_to_locum_casual, schedule === 'fixed' ? firstWidening : null);
    for (const tier of ['owner_chain', 'region', 'org_chain', 'platform']) {
      assert.equal(host.submitted[0][`escalate_to_${tier}`], null);
    }
  });
}

test('restoring private relative widening discards stale dates and needs a fresh pharmacy-time review', async () => {
  const host = realPostShiftHost('owner', { pharmacies: [manualSite], realPricing: true });
  let tree = await host.settle();
  const draft = nodeType(tree, 'PrivatePostingDrafts').props;
  draft.onRestore({ id: 'relative-draft', pharmacy_id: 4, revision: 1, payload: {
    roleNeeded: 'ASSISTANT', employmentType: 'FULL_TIME', visibility: 'FULL_PART_TIME',
    description: 'Fresh review required', minHourly: '60', maxHourly: '70', slots: [],
    automaticWidening: { everyHours: 24 }, escalationDates: {},
  } });
  tree = await openWizardStep(host, await host.settle(), 'visibility');
  const visibility = nodeType(tree, 'PostShiftVisibilityStep').props;
  assert.equal(visibility.escalationPlan.mode, 'auto');
  assert.equal(visibility.escalationPlan.everyHours, 24);
  assert.deepEqual(Object.keys(visibility.escalationDates), []);
  assert.equal(visibility.automaticReviewPending, true);
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);
  assert.equal(host.submitted.length, 0);

  const reviewAt = Date.now();
  tree = await openWizardStep(host, tree, 'review');
  const dates = wizardDraft(tree).escalationDates;
  assert.ok(Math.abs(Date.parse(dates.LOCUM_CASUAL) - reviewAt - 86400000) < 61000);
  const assent = nodeType(tree, 'FormControlLabel');
  assert.equal(assent.props.control.props.checked, false);
  await nodeType(tree, 'PostShiftWizardShell').props.onSubmit();
  assert.equal(host.submitted.length, 0);
  assent.props.control.props.onChange(null, true);
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);
  assert.equal(host.submitted.length, 0, 'review acknowledgement is not a write');
});

test('switching a new post from Brisbane to Sydney requires a deliberate choice for a newly authored widening time', async () => {
  const brisbane = { ...manualSite, id: 4, name: 'Brisbane pharmacy', resolvedTimezone: 'Australia/Brisbane' };
  const sydney = { ...manualSite, id: 5 };
  const host = realPostShiftHost('owner', { pharmacies: [brisbane, sydney], pricing: { minHourly: '60', maxHourly: '70' } });
  let tree = await host.settle();
  const details = nodeType(tree, 'PostShiftDetailsStep').props;
  details.setRoleNeeded('ASSISTANT');
  details.setEmploymentType('FULL_TIME');
  details.setDescription('New pharmacy post');
  tree = await openWizardStep(host, await host.settle(), 'visibility');
  nodeType(tree, 'PostShiftVisibilityStep').props.setEscalationPlan({ mode: 'custom', everyHours: 24 });
  tree = await host.settle();
  wideningInputs(tree)[0].props.onChange({ target: { value: '2027-01-15T10:00' } });
  tree = await host.settle();
  wideningInputs(tree)[1].props.onChange({ target: { value: '2027-01-15T12:00' } });
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.escalationDates.LOCUM_CASUAL, '2027-01-15T00:00:00.000Z');
  const staleEdit = wideningInputs(tree)[0].props.onChange;
  const staleSubmit = nodeType(tree, 'PostShiftWizardShell').props.onSubmit;

  async function switchPharmacy(id) {
    tree = await openWizardStep(host, tree, 'details');
    nodeType(tree, 'PostShiftDetailsStep').props.setPharmacyId(id);
    tree = await openWizardStep(host, await host.settle(), 'visibility');
  }

  await switchPharmacy(5);
  assert.equal(wideningInputs(tree)[0].props.value, '', 'do not present the old Brisbane instant as Sydney 11:00');
  assert.equal(wideningInputs(tree)[0].props.error, true);
  await staleSubmit();
  await nodeType(tree, 'PostShiftWizardShell').props.onSubmit();
  assert.equal(host.submitted.length, 0);

  await switchPharmacy(4);
  staleEdit({ target: { value: '2027-01-15T09:00' } });
  tree = await host.settle();
  assert.equal(wideningInputs(tree)[0].props.value, '', 'switching back does not reinstate the old scope or callback');
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true);

  await switchPharmacy(5);
  wideningInputs(tree)[0].props.onChange({ target: { value: '2027-01-15T10:00' } });
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, true, 'another tier still needs a choice');
  const clear = renderedWidening(tree).find(node => node.type === 'ButtonBase' && node.props.children === 'Clear time');
  assert.ok(clear, 'the other tier offers a deliberate clear action');
  clear.props.onClick();
  tree = await openWizardStep(host, await host.settle(), 'review');
  assert.equal(nodeType(tree, 'PostShiftWizardShell').props.submitDisabled, false);
  await nodeType(tree, 'PostShiftWizardShell').props.onSubmit();
  assert.equal(host.submitted.length, 1);
  assert.equal(host.submitted[0].pharmacy, 5);
  assert.equal(host.submitted[0].escalate_to_locum_casual, '2027-01-14T23:00:00.000Z');
  assert.equal(host.submitted[0].escalate_to_owner_chain, null);
});

test('a user-driven pharmacy change clears draft outreach, including stale callbacks, without publishing', async () => {
  const host = realPostShiftHost('owner', { pharmacies: [manualSite, { ...manualSite, id: 5, name: 'Other pharmacy' }], realPricing: true });
  let tree = await openWizardStep(host, await host.settle(), 'visibility');
  let props = nodeType(tree, 'PostShiftVisibilityStep').props;
  assert.equal(props.showNotifyPharmacyStaff, true);
  props.setNotifyPharmacyStaff(true);
  props.setNotifyFavoriteStaff(true);
  props.setNotifyChainMembers(true);
  tree = await host.settle();
  props = nodeType(tree, 'PostShiftVisibilityStep').props;
  assert.equal(props.notifyPharmacyStaff, true);
  const oldToggle = props.setNotifyPharmacyStaff;
  tree = await openWizardStep(host, tree, 'details');
  nodeType(tree, 'PostShiftDetailsStep').props.setPharmacyId(4);
  tree = await openWizardStep(host, await host.settle(), 'visibility');
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.notifyPharmacyStaff, true, 'same-site selection is not a reset');
  tree = await openWizardStep(host, tree, 'details');
  nodeType(tree, 'PostShiftDetailsStep').props.setPharmacyId(5);
  oldToggle(true);
  tree = await openWizardStep(host, await host.settle(), 'visibility');
  props = nodeType(tree, 'PostShiftVisibilityStep').props;
  assert.equal(props.showNotifyPharmacyStaff, true, 'both sites can notify');
  assert.deepEqual([props.notifyPharmacyStaff, props.notifyFavoriteStaff, props.notifyChainMembers], [false, false, false]);
  assert.equal(props.draftNoticesReset, true);
  assert.ok(renderedWidening(tree).some(node => String(node.props?.children).includes('Changing pharmacy cleared your notice choices.')));
  props.setNotifyPharmacyStaff(true);
  tree = await host.settle();
  assert.equal(nodeType(tree, 'PostShiftVisibilityStep').props.notifyPharmacyStaff, true, 'a fresh choice at the new site is allowed');
  assert.equal(host.submitted.length, 0);
});

function expiryFixture() {
  let capture;
  let snapshot;
  return {
    capture(_owner, listener) { capture = listener; return () => {}; },
    read(_owner, consume = true) {
      const result = snapshot;
      if (consume) snapshot = undefined;
      return result;
    },
    save() { const value = capture?.(); assert.ok(value); snapshot = JSON.parse(JSON.stringify(value)); },
  };
}

test('GM01-Q08 resumes live edits after an unchanged reload and holds edits when the server changed', async () => {
  for (const changed of [false, true]) {
    const expiry = expiryFixture();
    const live = { id: 75, pharmacy: 4, roleNeeded: 'ASSISTANT', employmentType: 'CASUAL',
      visibility: 'LOCUM_CASUAL', slots: [], description: 'Published description' };
    const first = realPostShiftHost('owner', { ownerExpiry: expiry, shiftDetail: () => live });
    first.changeContext('?edit=75');
    nodeType(await first.settle(), 'PostShiftDetailsStep').props.setDescription('Unsaved live edit');
    await first.settle();
    expiry.save();
    const reopened = realPostShiftHost('owner', { ownerExpiry: expiry,
      shiftDetail: () => changed ? { ...live, description: 'Changed on server' } : live });
    reopened.changeContext('?edit=75');
    const result = await reopened.settle();
    assert.equal(nodeType(result, 'PostShiftDetailsStep').props.description, changed ? 'Changed on server' : 'Unsaved live edit');
    assert.equal(reopened.submitted.length, 0);
    assert.equal(Boolean(expiry.read('22', false)), changed);
    if (changed) assert.ok(result.some(row => row.type === 'Alert' && String(row.props.children).includes('source changed')));
  }
});

for (const persona of ['admin', 'organization']) test(`GM01-Q08 restores ${persona} posting only with current authority and no retained purchase`, async () => {
  for (const scenario of ['allowed', 'revoked', 'purchase', 'late purchase']) {
    const expiry = expiryFixture();
    const seen = [];
    const first = realPostShiftHost(persona, { ownerExpiry: expiry, copyRecovery: async () => cleanCopyRecord() });
    const step = nodeType(await first.settle(), 'PostShiftDetailsStep').props;
    step.setRoleNeeded('PHARMACIST');
    step.setEmploymentType('LOCUM');
    step.setDescription('Unsaved delegated edit');
    await first.settle();
    expiry.save();
    const reopened = realPostShiftHost(persona, { ownerExpiry: expiry, manages: scenario !== 'revoked', copyRecovery: async scope => {
      seen.push(scope.surface);
      const retainedPurchase = scenario === 'purchase' || (scenario === 'late purchase' && seen.length === 2);
      return { ...cleanCopyRecord(), purchaseId: retainedPurchase ? 'issued' : null };
    } });
    const result = await reopened.settle();
    const details = nodeType(result, 'PostShiftDetailsStep');
    if (persona === 'admin' && scenario === 'revoked') {
      // The admin entry now denies unauthorized pharmacies before mounting the
      // wizard, so test the safe exit instead of reading absent draft fields.
      assert.equal(details, undefined);
      assert.equal(nodeType(result, 'PostShiftWizardShell'), undefined);
      assert.equal(nodeType(result, 'Alert')?.props.severity, 'warning');
      assert.ok(result.some(node => node.type === 'Typography' &&
        node.props.children === 'You don’t have permission to post shifts for this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.'));
      const back = result.find(node => node.type === 'Button' && node.props.children === 'Back to overview');
      assert.equal(back?.props.component, 'Link');
      assert.equal(back?.props.to, '/dashboard/admin/4/overview?workspace=internal&pharmacy_id=4');
      assert.ok(expiry.read('22', false), 'a denied route must not consume the retained draft');
    } else {
      assert.ok(details, 'the reachable wizard must render its details step');
      assert.equal(details.props.description === 'Unsaved delegated edit', scenario === 'allowed');
    }
    assert.equal(reopened.submitted.length, 0);
    const checks = scenario === 'revoked' ? 0 : scenario === 'purchase' ? 1 : 2;
    assert.deepEqual(seen, Array(checks).fill(persona));
  }
});

test('GM01-Q08 resumes an authorized history seed and keeps current seed on conflict', async () => {
  for (const changed of [false, true]) {
    const expiry = expiryFixture();
    const open = async seed => {
      const host = realPostShiftHost('owner', { ownerExpiry: expiry,
        copyRecovery: async () => cleanCopyRecord(), copySeed: async () => seed });
      host.changeContext(copyUrl);
      return [host, await host.settle()];
    };
    const [first, initial] = await open(safeCopySeed);
    nodeType(initial, 'PostShiftDetailsStep').props.setDescription('Unsaved seeded details');
    await first.settle();
    expiry.save();
    const [reopened, result] = await open(changed
      ? { ...safeCopySeed, job: { ...safeCopySeed.job, description: 'Changed source' } } : safeCopySeed);
    assert.equal(nodeType(result, 'PostShiftDetailsStep').props.description, changed ? 'Changed source' : 'Unsaved seeded details');
    assert.equal(reopened.submitted.length, 0);
    assert.equal(Boolean(expiry.read('22', false)), changed);
  }
});

test('GM01-Q08 resumes a named pattern with the same saved draft revision and rejects a different revision', async () => {
  for (const actualRevision of [3, 4]) {
    const expiry = expiryFixture();
    const patternId = '3e00a4cf-254a-4207-b39c-9d35d2b6dc09';
    const open = async savedDraft => {
      const host = realPostShiftHost('owner', { ownerExpiry: expiry, pattern: async () => safeCopySeed,
        copyRecovery: async () => cleanCopyRecord(), savedDraft });
      host.changeContext(`?pattern=${patternId}&pattern_pharmacy_id=4`);
      return [host, await host.settle()];
    };
    const [first, initial] = await open();
    const saved = { id: nodeType(initial, 'PrivatePostingDrafts').props.freshDraftId, pharmacy_id: 4, revision: 3 };
    nodeType(initial, 'PrivatePostingDrafts').props.onFreshDraftSaved(saved);
    nodeType(initial, 'PostShiftDetailsStep').props.setDescription('Unsaved edits to saved pattern draft');
    await first.settle();
    expiry.save();
    const [reopened, result] = await open(async id => {
      assert.equal(id, saved.id);
      return { ...saved, revision: actualRevision };
    });
    assert.equal(nodeType(result, 'PostShiftDetailsStep').props.description,
      actualRevision === 3 ? 'Unsaved edits to saved pattern draft' : '');
    assert.equal(nodeType(result, 'PrivatePostingDrafts').props.latestFreshDraft?.revision, actualRevision === 3 ? 3 : undefined);
    assert.equal(reopened.submitted.length, 0);
    if (actualRevision !== 3) {
      const warning = result.find(row => row.type === 'Alert' && String(row.props.children).includes('private draft changed'));
      assert.ok(warning);
      const discard = warning.props.action.props.children.find(button => button?.props?.children === 'Discard saved inputs');
      assert.ok(discard);
      discard.props.onClick();
      assert.equal(expiry.read('22', false), undefined);
    }
  }
});

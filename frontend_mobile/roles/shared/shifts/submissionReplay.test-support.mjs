// Replay contract: optional Idempotency-Key; unique (user, operation, key) receipt;
// 409 payload mismatch includes existing shift_id; replay rechecks current authorization.
// Test-only runtime: execute shipping screen/hook logic; retain AsyncStorage across remounts.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { randomUUID } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : ['2026-11-13T12:00:00+10:00'])); }
  static now() { return new Date('2026-11-13T12:00:00+10:00').getTime(); }
}
export const clone = value => JSON.parse(JSON.stringify(value));
export const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

export function hooks() {
  let index = 0;
  let changed = false;
  const slots = [], effects = [], cleanups = [];
  const equal = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], value => { const next = typeof value === 'function' ? value(slots[i]) : value; if (!Object.is(next, slots[i])) changed = true; slots[i] = next; }];
    },
    useRef(initial) { const i = index++; return slots[i] ??= { current: initial }; },
    useMemo(fn, deps) {
      const i = index++;
      if (!slots[i] || !equal(slots[i].deps, deps)) slots[i] = { deps, value: fn() };
      return slots[i].value;
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(fn, deps) {
      const i = index++;
      if (!slots[i] || !equal(slots[i].deps, deps)) {
        slots[i] = { deps };
        effects.push(() => { cleanups[i]?.(); cleanups[i] = fn(); });
      }
    },
  };
  return { react, begin: () => { index = 0; }, resetChanged: () => { changed = false; }, changed: () => changed,
    effects: async () => { while (effects.length) effects.shift()(); await flush(); },
    unmount: () => cleanups.forEach(fn => fn?.()) };
}

export function world() {
  const data = new Map(), rows = [], calls = [], edits = [], receipts = new Map();
  const env = { userId: 1, lost: true, gate: null, cleanCalls: [] };
  const storage = {
    getItem: async key => data.get(key) ?? null,
    setItem: async (key, value) => { data.set(key, value); },
    removeItem: async key => { data.delete(key); },
  };
  async function send(operation, payload, key) {
    calls.push({ operation, payload: clone(payload), key, userId: env.userId, stored: [...data.entries()] });
    if (env.status) { const error = new Error('Rejected'); error.status = env.status; error.payload = {}; throw error; }
    const scope = JSON.stringify([env.userId, operation, key]);
    let row = key && receipts.get(scope);
    if (!row) { row = { id: rows.length + 1, userId: env.userId, operation, payload: clone(payload) }; rows.push(row); }
    if (key) receipts.set(scope, row);
    if (env.gate) await env.gate.promise;
    if (env.lost) { env.lost = false; throw Error('response lost AFTER commit'); }
    return { id: row.id };
  }
  return { data, rows, calls, edits, env, storage, send };
}

function runtime(w, h) {
  const cache = new Map();
  const Clock = w.env.reviewNow ? class extends Date {
    constructor(...args) { super(...(args.length ? args : [w.env.reviewNow])); }
    static now() { return new Date(w.env.reviewNow).getTime(); }
  } : FixedDate;
  const shared = {
    ApiError: Error,
    // This legacy replay cohort runs with the optional purchase feature off.
    // Its new enabled/failed-capability path is exercised by the purchase suite.
    postingPurchaseDraftSignature: value => JSON.stringify(value),
    getApiConfig: () => ({ baseURL: w.env.baseURL ?? '' }),
    createOwnerShiftService: (payload, key) => w.send('shift.create', payload, key),
    updateOwnerShiftService: async (id, payload) => {
      w.edits.push({ id, payload: clone(payload), stored: [...w.data] });
      if (w.env.editGate) await w.env.editGate.promise;
      const row = w.rows.find(value => value.id === id);
      if (w.env.editCommitThenFail && row) Object.assign(row.payload, clone(payload));
      if (w.env.editFailure) { const error = Error('PATCH failed'); if (typeof w.env.editFailure === 'number') error.status = w.env.editFailure; throw error; }
      if (row) Object.assign(row.payload, clone(payload));
      if (row?.slotIds && 'slots' in payload) { row.slotIds = [999]; row.counterOffers = []; }
      return { id };
    },
    fetchPharmaciesService: async () => w.env.pharmacies || [], listShiftDescriptionTemplates: async () => [],
    fetchWorkerShiftDetailService: async (id) => {
      (w.env.shiftReads ??= []).push(id);
      if (!w.env.shiftForEdit) throw Error('Unexpected shift detail read');
      return clone(w.env.shiftForEdit);
    },
    saveShiftDescriptionTemplate: async (...args) => { (w.env.templateWrites ??= []).push(args); },
    updatePharmacy: async (...args) => { (w.env.pharmacyWrites ??= []).push(args); },
    calculateShiftRates: async () => [], fetchShiftCounterOffersService: async () => [],
    getPharmacyHoursForDate: () => ({ startTime: '09:00', endTime: '17:00' }),
    normalizeWorkloadTags: (_registry, value) => value || [], pharmacySoftwareDefaults: (_registry, _role, software) => software,
    mergeSoftwareDefaults: (value, _must, previous, next) => [...value.filter(item => !previous.includes(item)), ...next.filter(item => !value.includes(item))],
    normalizeShiftRequirements: (_registry, value) => value || [],
    canNotifyShiftChainMembers: () => false, isPrivateShiftBooking: () => false,
    automaticShiftEscalationDates: () => ({}),
    fetchPostingCopySeed: async (source, site) => {
      (w.env.historyReads ??= []).push({ source, site });
      w.env.historyReadStarted?.resolve();
      if (w.env.historyGate) await w.env.historyGate.promise;
      if (w.env.historyError) throw w.env.historyError;
      return w.env.historySeed;
    },
    shiftPostingPatterns: { get: async (site, id) => {
      (w.env.patternReads ??= []).push({ site, id });
      w.env.patternReadStarted?.resolve();
      if (w.env.patternGate) await w.env.patternGate.promise;
      return w.env.patternSeed;
    } },
  };
  function load(file, screen = false) {
    if (cache.has(file)) return cache.get(file);
    let source = readFileSync(file, 'utf8');
    if (screen) {
      const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const component = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'PostShiftScreen');
      const actions = component.body.statements.flatMap(node => ts.isVariableStatement(node)
        ? node.declarationList.declarations.map(d => d.name.getText(ast)).filter(name => /another/i.test(name)) : []);
      const reviewRenderer = component.body.statements.find(node => ts.isVariableStatement(node)
        && node.declarationList.declarations.some(item => item.name.getText(ast) === 'renderStep'));
      // Retain the real step renderer when testing visible Review. State, effects and save callbacks run unchanged.
      source = source.slice(0, w.env.renderReview ? reviewRenderer.end : source.indexOf('    const chipStyle =')) + `
        return { handleSubmit, dismissToast, setDescription, setSlots, setPharmacyId, markTouched, description, slots, pharmacyId,
          setPharmacies, setPharmaciesLoaded, initialSlotsJsonRef, setInitialAudience, setEscalationDates, setRateWeekday, setNiceToHave, error, toast,
          setEmploymentType, setMinHourly, setMaxHourly, explicitActions: { ${actions.join(',')} },
          expiredPosting, resumeExpiredPosting, discardExpiredPosting, canUsePatterns, applyPostingPattern, postingDraft, namedPattern, patternDates, patternReviewKey, patternReviewProblem,
          setPatternApproval, setActiveStep, activeStep, allowedVis, resetNamedPatternToBlank, reviewPurchase, restoreSavedDraft,
          trackNamedWrite, trackNamedDraft, canSaveNamedDraft, namedWriteBlocked,
          setEscalationPlan, historyDraft, historyCurrent, historyFailure, handleSaveDescriptionTemplate, handleSavePharmacyRateDefaults
          ${w.env.renderReview ? ", review: () => renderStep('review'), visibility: () => renderStep('visibility'), details: () => renderStep('details')" : ""} };
      }`;
    }
    const exports = {};
    cache.set(file, exports);
    const js = ts.transpileModule(source, { fileName: file, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true,
    } }).outputText;
    const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children });
    vm.runInNewContext(js, { exports, console, Date: Clock, JSON, Promise, Error, Set, Map, URL, URLSearchParams,
      React: { createElement },
      AbortController, __DEV__: false, setTimeout, clearTimeout, require(name) {
        if (file.endsWith('pendingPitch.ts') && name === './api') return {};
        if (file.endsWith('regionalEscalation.ts') && name === '../../transport/application') return {};
        if (file.endsWith('privateDrafts.ts') && name === '../../transport/operational') return {};
        if (name === 'react') return { ...h.react, default: h.react,
          createElement };
        if (name === '@chemisttasker/shared-core') return shared;
        if (name === '@react-native-async-storage/async-storage') return { __esModule: true, default: w.storage };
        if (name === '@/features/parity/utils') return { idempotencyKey: randomUUID };
        if (name === '@/utils/authSession') return {
          getSessionGeneration: () => w.env.session ?? w.env.userId,
          watchExpiredForm(capture) {
            w.env.captureExpiry = () => { w.env.expiredForm = { ...capture(), owner: w.env.userId }; };
            return () => { w.env.captureExpiry = undefined; };
          },
          readExpiredForm(owner, scope, discard) {
            const form = w.env.expiredForm;
            if (form?.owner !== owner || form?.scope !== scope) return;
            if (discard) w.env.expiredForm = undefined;
            return form.inputs;
          },
        };
        if (name === '@/context/AuthContext') return { useAuth: () => ({ user: { id: w.env.userId },
          hasCapability: (_capability, pharmacyId) => !w.env.manageSites || w.env.manageSites.includes(pharmacyId) }) };
        if (name === 'expo-router') return { useRouter: () => ({ replace(route) { w.env.route = route; } }), useLocalSearchParams: () => w.env.params ?? {}, useFocusEffect(callback) { if (w.env.capturePostingExpiry) h.react.useEffect(callback, [callback]); } };
        if (name === 'react-native') return { View: 'View', Pressable: 'Pressable', StyleSheet: { create: styles => styles },
          Platform: { OS: 'ios' }, Alert: { alert(_title, _message, buttons) { w.env.alertButtons = buttons; } } };
        if (name === 'react-native-paper') return { Text: 'Text', Button: 'Button', HelperText: 'HelperText', Surface: 'Surface', Switch: 'Switch', Chip: 'Chip' };
        if (name === './PostShiftVisibilityStep' && w.env.renderNoticeCopy) return load(resolve(here, 'PostShiftVisibilityStep.tsx'));
        if (name === '@/components/ui/ResponsiveSegmentedButtons') return { ResponsiveSegmentedButtons: 'ResponsiveSegmentedButtons' };
        if (name === 'lucide-react-native') return { Check: 'Check' };
        if (name === '@/constants/tokens') return { themed: light => light, space: { xs: 4, sm: 8 }, touch: { min: 44 }, radius: { control: 12 },
          colors: { tone: { violet: {} } }, type: { labelLarge: {}, labelSmall: {}, bodyMedium: {}, bodySmall: {} } };
        if (name === './NativeShiftBoardPreview' || name === './PostShiftFeePreview') return { __esModule: true, default: name };
        if (name === './useShiftSurface') return { useShiftSurface: () => ({ scopeKey: `owner:${w.env.userId}`, userId: w.env.userId,
          persona: 'owner', scopedPharmacyId: 7, ready: true, canManageShifts: true, ...w.env.surface }) };
        if (name === './PostingPatterns') return {};
        if (name === './usePostingPurchase') return { inspectMobilePostingPurchase: async () => {
          w.env.recoveryReads = (w.env.recoveryReads ?? 0) + 1;
          w.env.recoveryReadStarted?.resolve();
          if (w.env.recoveryReadGate) await w.env.recoveryReadGate.promise;
          if (w.env.purchaseReadError) throw Error('Unreadable');
          return w.env.retainedPurchase ?? {};
        }, usePostingPurchase: options => {
          w.env.purchaseFormSignature = options.formSignature;
          w.env.lastFreshDraft = options.freshCopyDraftId;
          const userId=w.env.userId,enabled=w.env.purchaseCapability??false;
          const view={capability:enabled===false?'disabled':enabled===true?'enabled':'unavailable',busy:false,hasRecovery:false,error:enabled==='error'?'Capability unavailable':''};
          return {controller:{allowLegacy:async()=>{w.env.purchaseChecks=(w.env.purchaseChecks||0)+1;if(w.env.purchaseGate)await w.env.purchaseGate.promise;return enabled===false;},
            canAct:()=>w.env.userId===userId,getState:()=>view,review:async(...args)=>{(w.env.purchaseReviews??=[]).push(clone(args));}},
            view,locator:{kind:w.env.locator ?? 'none'},visible:enabled!==false};
        } };
        if (name === './shiftSurface') return { shiftRoute: () => '/shifts' };
        if (name.includes('useUnsavedChangesGuard')) return { useUnsavedChangesGuard: () => ({ markClean(...args) { w.env.cleanCalls.push(args); } }) };
        if (name.endsWith('PostShiftScreen.styles')) return { styles: {} };
        if (name.endsWith('/utils/counterOffers')) return { normalizeCounterOffers: value => value };
        if (name.endsWith('/utils/date')) return { formatDateLong: value => value };
        if (name.endsWith('/utils/location')) return { formatTravelLocation: () => '', normalizeOnboardingLocation: () => ({}) };
        if (name.endsWith('/utils/rates')) return { getSlotRate: () => 70 };
        if (name.endsWith('/utils/shift')) return { getUpcomingSlotsForDisplay: value => value, getShiftNegotiable: () => true };
        if (name.endsWith('/constants')) return { EMPTY_TRAVEL_LOCATION: {}, COUNTER_OFFER_STORAGE_KEY: 'badges', shiftStorageKey: (key, scope) => `${key}:${scope}` };
        if (name.startsWith('.')) {
          const target = resolve(dirname(file), name + '.ts');
          if (existsSync(target)) return load(target);
        }
        if (name.startsWith('@/') || name.includes('skills_registry') || name.includes('PostShift') || name.includes('NativeShiftBoardPreview') || name.startsWith('react-native')) return {};
        throw Error('Unmocked replay boundary: ' + name);
      } }, { filename: file });
    return exports;
  }
  Object.assign(shared, load(resolve(here, '../../../../shared-core/src/domains/talent/pendingPitch.ts')));
  Object.assign(shared, load(resolve(here, '../../../../shared-core/src/domains/organizations/regionalEscalation.ts')));
  Object.assign(shared, load(resolve(here, '../../../../shared-core/src/domains/shifts/postingWindow.ts')));
  Object.assign(shared, load(resolve(here, '../../../../shared-core/src/domains/shifts/remainingWork.ts')));
  Object.assign(shared, load(resolve(here, '../../../../shared-core/src/domains/shifts/commercialRates.ts')));
  Object.assign(shared, load(resolve(here, '../../../../shared-core/src/domains/shifts/privateDrafts.ts')));
  Object.assign(shared, load(resolve(here, '../../../../shared-core/src/domains/shifts/postingDraft.ts')));
  if (w.env.realPostingNoticePolicy) {
    const { canNotifyShiftChainMembers, isPrivateShiftBooking } = load(resolve(here, '../../../../shared-core/src/domains/shifts/visibility.ts'));
    Object.assign(shared, { canNotifyShiftChainMembers, isPrivateShiftBooking });
  }
  Object.assign(shared, load(resolve(here, '../../../../shared-core/src/domains/shifts/namedPatterns.ts')));
  shared.expandShiftDraftSlots = slots => slots;
  shared.reconcileShiftDraftRateRows = (_slots, rows) => rows || [];
  return { load, shared };
}

export async function postScreen(w, { fill = false } = {}) {
  const h = hooks(), r = runtime(w, h);
  const Component = r.load(resolve(here, 'PostShiftScreen.tsx'), true).default;
  let current;
  const render = () => { h.begin(); current = Component(); return current; };
  render();
  // Supply a loaded pharmacy/form through actual setters; isolate network initialization.
  current.setPharmacies(w.env.pharmacies || [{ id: 7, name: 'Replay Pharmacy', allowed_escalation_levels: ['LOCUM_CASUAL'] }]);
  current.setPharmaciesLoaded(true);
  if (fill && !savedIntents([...w.data]).some(intent => intent.recovery && intent.resultId)) {
    current.setPharmacyId(7);
    current.setInitialAudience('LOCUM_CASUAL');
    current.setSlots([{ date: '2026-12-01', startTime: '09:00', endTime: '17:00', isRecurring: false }]);
    current.setDescription('Original');
  }
  render();
  // Effects for durable intents still run; the screen's real initialization can finish first.
  await h.effects();
  current.setPharmaciesLoaded(true);
  if (fill && !savedIntents([...w.data]).some(intent => intent.recovery && intent.resultId)) {
    current.setPharmacyId(7);
    current.setSlots([{ date: '2026-12-01', startTime: '09:00', endTime: '17:00', isRecurring: false }]);
    current.setDescription('Original'); current.setInitialAudience('LOCUM_CASUAL');
  }
  render();
  const settle = async () => { for (let i = 0; ; i++) {
    if (i === 50) throw Error('PostShiftScreen effects did not stabilize');
    h.resetChanged(); await h.effects();
    if (!h.changed()) break;
    render();
  } };
  await settle();
  const intentStore = r.load(resolve(here, '../talent-board/pendingPitch.ts')).mobilePendingIntentStore;
  return { render, settle, unmount: h.unmount, effects: h.effects, intentStore, get current() { return current; } };
}

export function boardHandler(w, file, verified = true) {
  const source = readFileSync(resolve(here, file), 'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let initializer;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'handleSubmitCounterOffer') initializer = node.initializer.getText(ast);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  const js = ts.transpileModule(`exports.handler = ${initializer}`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const box = { exports: {}, console, Error, guardVerified: () => verified, errorMessage: e => e.message,
    submitShiftCounterOfferService: (payload, key) => w.send('shift.counter_offer.create', payload, key) };
  vm.runInNewContext(js, box);
  return box.exports.handler;
}

export async function offerHook(w, userId = w.env.userId, handler) {
  const h = hooks(), r = runtime(w, h);
  const useCounterOffers = r.load(resolve(here, 'ShiftsBoard/hooks/useCounterOffers.ts')).useCounterOffers;
  const params = { shifts: [], scopeKey: `worker:${userId}`, currentUserId: userId,
    clearSelection() {}, setAppliedShiftIds() {}, setAppliedSlotIds() {}, refreshShifts: async () => {},
    onSubmitCounterOffer: handler ?? ((payload, key) => w.send('shift.counter_offer.create', payload, key)) };
  let current;
  const render = () => { h.begin(); current = useCounterOffers(params); return current; };
  render(); await h.effects(); render();
  const open = async (id = 42, slotId = 17) => {
    await current.openCounterOffer({ id, roleNeeded: 'PHARMACIST', employmentType: 'LOCUM',
      slots: [{ id: slotId, date: '2026-12-01', startTime: '09:00', endTime: '17:00' }] });
    return render();
  };
  return { render, open, params, unmount: h.unmount, get current() { return current; } };
}

export function savedIntents(entries) {
  return entries.map(([, raw]) => JSON.parse(raw)).filter(value => value?.key && value?.exactPayload);
}

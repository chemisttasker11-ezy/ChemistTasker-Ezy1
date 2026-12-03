// GM-24-Q21 production Expo components mounted with synthetic transport and host controls.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, load, jsx, organizationPolicy } = require('./m4-notification-harness.cjs');
const path = 'roles/shared/shifts/';
const kit = new Proxy({}, { get: (_, key) => String(key) });
const tokens = { colors: { status: { red: {}, green: {}, amber: {} }, tone: { violet: {} } }, font: { inter: {}, outfit: {} },
  radius: {}, space: {}, type: new Proxy({}, { get: () => ({}) }), touch: {} };
const rn = { View: 'View', ScrollView: 'ScrollView', Text: 'Text', StyleSheet: { create: x => x },
  Animated: { Value: function () {}, event: () => () => {} }, useWindowDimensions: () => ({ width: 375 }) };
const eligibility = load(path + 'publicApplicationEligibility.ts', {});
const copies = /account isn't eligible for this role/i;
const button = (nodes, label) => nodes.find(n => n.type === 'Button' && n.props.label === label);

const { cancellationReviewDependencies } = require('./cancellation-review-harness.cjs');

function mountBoard(tab = 'browse', { detail = false, worker = false, projectedTerms = {}, personalOffer = false, allowPartial = true, slotCount = 2 } = {}) {
  const engine = createHookScheduler(), writes = [], opened = [], offerReads = [];
  const slots = [81, 82].slice(0, slotCount).map(id => ({ id, date: '2031-01-10', startTime: '09:00', endTime: '16:00' }));
  const serialization = load('../shared-core/src/utils/serialization.ts', {
    '../transport/application': {},
  });
  const { mapShift } = load('../shared-core/src/domains/shifts/mappers.ts', { '../../utils/serialization': serialization,
    '../../contracts/bookingCancellationAgreement': load('../shared-core/src/contracts/bookingCancellationAgreement.ts', {}) });
  const classification = mapShift({ published_rates_visible: worker, ...projectedTerms });
  const visibility = load('../shared-core/src/domains/shifts/visibility.ts', { './context': {} });
  const shift = { ...classification, id: 71, visibility: 'PLATFORM', roleNeeded: 'PHARMACIST', slots, canApply: worker,
    description: 'A short fictional job description' };
  let board, expanded = false;
  const common = { 'react-native': rn, 'react/jsx-runtime': { jsx, jsxs: jsx }, react: engine.react,
    '@/constants/tokens': tokens, '@/components/ui': kit, 'lucide-react-native': kit };
  const { scope, policy } = cancellationReviewDependencies(load, common);
  const ShiftList = load(path + 'ShiftsBoard/components/ShiftList.tsx', {
    ...common,
    'date-fns': {}, '@chemisttasker/shared-core/skills_registry.json': {},
    '@chemisttasker/shared-core': { shiftRequirementGroups: () => ({ requiredSkills: [], preferredSkills: [], software: [] }),
      ...visibility },
    '../../PharmacyContextDetails': { PharmacyContextDetails: 'PharmacyContextDetails' },
    '../../ShiftSummary': { ShiftSummary: props => jsx('ShiftSummary', { children: [props.children, props.footer, props.status] }), slotRateText: () => '' },
    '../../../skills/ReportButton': { ReportButton: 'ReportButton' },
    '../utils/date': { formatDateLong: x => x, formatTime: x => x },
    '../utils/rates': { getSlotRate: () => 70 },
    '../utils/shift': { getShiftPharmacyId: () => 1, getShiftPharmacyName: () => 'Fictional pharmacy',
      getUpcomingSlotsForDisplay: s => s, getShiftAllowPartial: () => allowPartial, getShiftNegotiable: () => true,
      getShiftFlexibleTime: () => false },
    './ShiftList.model': { buildMapAddress: () => '' },
  }).default;
  const capturedBoard = props => {
    board = props;
    return jsx(ShiftList, {
      ...props, processedShifts: props.shifts, handleApplyAll: props.onApplyAll, handleApplySlots: props.onApplySlots,
      handleApplySlot: props.onApplySlot, handleRejectShift: props.onRejectShift,
      toggleExpandedCard: () => { expanded = !expanded; }, expandedCards: { [shift.id]: expanded },
      ...Object.fromEntries(['appliedShiftIds', 'appliedSlotIds', 'rejectedShiftIds', 'rejectedSlotIds', 'savedShiftIds']
        .map(key => [key, new Set()])),
      selectedSlotIds: { [shift.id]: new Set([slots[0].id]) }, counterOffers: {}, pharmacyRatings: {},
      savedFeatureEnabled: true, toggleSaveShift: props.onToggleSave, openCounterOffer: s => opened.push(s.id),
    });
  };
  const logic = load(path + 'workerShiftDetailLogic.ts', {});
  const surface = { ready: true, scopeKey: worker ? 'worker-test' : 'explorer-test', persona: worker ? 'pharmacist' : 'explorer' };
  const expressInterest = async payload => writes.push(['interest', JSON.parse(JSON.stringify(payload))]);
  const offer = { id: 42, shift: 71, shiftDetail: shift, status: 'PENDING', engagementTermsPreview: {
    acceptanceRequired: true, blocked: false, termsVersion: 'synthetic-offer', paymentPreference: 'ABN',
    engagementKind: 'INDEPENDENT_CONTRACTOR',
  } };
  const offerDialog = personalOffer ? load(path + 'ShiftsBoard/components/ShiftEngagementTermsDialog.tsx', {
    ...common, '../../cancellation-policy-review': policy, '@/features/offers/requirementPresentation': { requirementModeLabel: {} },
    '@/components/ui': { BottomSheet: ({ open, title, children, footer }) => open
      ? jsx('BottomSheet', { title, children: [children, footer] }) : null, Button: 'Button', Pill: 'Pill', ScalePressable: 'ScalePressable' },
  }).default : 'TermsDialog';
  const Screen = load(detail ? 'roles/pharmacist/shifts/[id].tsx' : path + 'PublicShiftsView.tsx', {
    ...common, 'expo-router': { useRouter: () => ({}), useLocalSearchParams: () => ({ id: '71' }) }, 'react-native-paper': kit,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/ui/ScalePressable': { triggerHaptic() {} },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 9, role: worker ? 'PHARMACIST' : 'EXPLORER' } }) },
    './useShiftSurface': { useShiftSurface: () => surface }, '@/roles/shared/shifts/useShiftSurface': { useShiftSurface: () => surface },
    './cancellation-policy-review': policy, '@/roles/shared/shifts/cancellation-policy-review': policy,
    './useOfferReviewScope': scope, '@/roles/shared/shifts/useOfferReviewScope': scope,
    './AwaitingBookingReview': { AwaitingBookingReview: 'AwaitingBookingReview' }, './ShiftsBoard': capturedBoard,
    './ShiftsBoard/components/BoardTabs': { BoardTabs: 'BoardTabs' },
    './ShiftsBoard/components/ShiftEngagementTermsDialog': 'TermsDialog',
    './workerShiftDetailLogic': logic, '@/roles/shared/shifts/workerShiftDetailLogic': logic,
    './publicApplicationEligibility': eligibility, '@/roles/shared/shifts/publicApplicationEligibility': eligibility,
    '@/roles/shared/shifts/ShiftsBoard': capturedBoard,
    '@/roles/shared/shifts/ShiftsBoard/components/ShiftEngagementTermsDialog': offerDialog,
    '@/roles/shared/shifts/ShiftsBoard/utils/shift': { getShiftPharmacyName: () => 'Fictional pharmacy' },
    '@chemisttasker/shared-core': {
      fetchPublicShifts: async () => ({ results: [{ ...shift }], count: 1 }),
      fetchShiftInterests: async () => [], fetchSavedShifts: async () => [], fetchShiftRejections: async () => [],
      fetchWorkerShiftDetailService: async () => ({ ...shift }),
      fetchShiftOffersService: async ({ status, offerIds }) => {
        if (status !== 'PENDING') return [];
        if (personalOffer) {
          if (offerIds) offerReads.push(Array.from(offerIds));
          return [offer];
        }
        return worker ? [] : [{ id: 41, shiftDetail: { ...shift }, status, slot: 81 }];
      },
      acceptShiftOfferService: async (...args) => writes.push(['accept', ...args]),
      getOnboardingDetail: async () => ({ verified: true }),
      expressInterestInPublicShiftService: expressInterest, expressInterestInShiftService: expressInterest,
      submitShiftCounterOfferService: async (payload, key) => { writes.push(['counter', payload.shiftId, key]); return { id: 99 }; },
      saveShift: async id => { writes.push(['save', id]); return { id: 13 }; },
    },
  }, { setTimeout: () => 1, clearTimeout() {}, AbortController }).default;
  return { engine, shift, slots, writes, opened, offerReads, board: () => board, settle: () => engine.settle(() => jsx(Screen, { activeTabOverride: tab })) };
}

for (const details of [false, true]) {
  for (const [preference, classification] of [['TFN', 'Employee'], ['ABN', 'Contractor']]) {
    test(`pharmacist ${details ? 'shift detail' : 'public listing'} shows ${classification} before applying`, async () => {
      const app = mountBoard('browse', { detail: details, worker: true,
        projectedTerms: { payment_preference: preference, employment_type: 'LOCUM', published_rates_visible: true } });
      const nodes = await app.settle();
      const posted = `Posted as ${classification.toLowerCase()}`;
      const label = nodes.findIndex(n => n.type === 'Pill' && n.props.label === posted);
      const apply = button(nodes, 'Apply now');
      assert.ok(label >= 0 && label < nodes.indexOf(apply), 'the exact posted classification precedes the action');
      assert.equal(nodes[label].props.accessibilityLabel, posted);
      assert.deepEqual(app.writes, [], 'reading the listing is not an application');
      await apply.props.onPress();
      assert.deepEqual(app.writes, [['interest', { shiftId: 71, slotIds: [81, 82] }]]);
      app.engine.unmount();
    });
  }
}

for (const [slotCount, allowPartial, required] of [[2, false, true], [2, true, false], [1, false, false]]) {
  test(`collapsed shift card discloses all-dates rule only for a required bundle (${slotCount}, ${allowPartial})`, async () => {
    const app = mountBoard('browse', { worker: true, slotCount, allowPartial });
    const nodes = await app.settle();
    const labelIndex = nodes.findIndex(n => n.type === 'Pill' && n.props.label === 'All dates required');
    const applyIndex = nodes.indexOf(button(nodes, 'Apply now'));
    assert.ok(applyIndex >= 0, 'the worker can find the apply action without expanding');
    if (required) assert.ok(labelIndex >= 0 && labelIndex < applyIndex, 'the label precedes commitment');
    else assert.equal(labelIndex, -1);
    assert.deepEqual(app.writes, [], 'showing the label does not apply or write');
    app.engine.unmount();
  });
}

test('posted classification stays visibly separate from different personal offer terms on live detail', async () => {
  const app = mountBoard('browse', { detail: true, worker: true, personalOffer: true,
    projectedTerms: { payment_preference: 'TFN', employment_type: 'LOCUM', published_rates_visible: true } });
  const initially = await app.settle();
  const open = button(initially, 'Accept offer');
  assert.ok(open && !open.props.disabled, 'the active personal offer remains reviewable');
  assert.ok(initially.some(n => n.type === 'Pill' && n.props.label === 'Posted as employee'));
  assert.ok(!initially.some(n => n.type === 'Pill' && n.props.label === 'Payment: ABN'));
  assert.deepEqual(app.writes, []);

  await open.props.onPress();
  const reviewing = await app.settle();
  assert.deepEqual(app.offerReads, [[42]], 'review refreshes the exact personal offer');
  assert.ok(reviewing.some(n => n.type === 'BottomSheet' && n.props.title === 'Review shift engagement terms'));
  assert.ok(reviewing.some(n => n.type === 'Pill' && n.props.label === 'Payment: ABN'));
  assert.ok(reviewing.some(n => n.type === 'Pill' && n.props.label === 'Posted as employee'));
  assert.ok(!reviewing.some(n => n.type === 'Pill' && n.props.label === 'Posted as contractor'));
  assert.equal(button(reviewing, 'Accept & confirm').props.disabled, true, 'existing offer consent is still required');
  assert.deepEqual(app.writes, [], 'opening current offer terms does not accept or apply');
  app.engine.unmount();
});

for (const [description, projectedTerms] of [
  ['no selected payment preference', { employment_type: 'LOCUM' }],
  ['unknown payment preference', { payment_preference: 'unspecified', employment_type: 'FULL_TIME' }],
  ['published pay withheld', { payment_preference: 'TFN', published_rates_visible: false }],
]) {
  test(`a worker card does not infer Employee or Contractor when ${description}`, async () => {
    const app = mountBoard('browse', { worker: true, projectedTerms });
    const nodes = await app.settle();
    assert.ok(!nodes.some(n => n.type === 'Pill' && /^(?:posted as )?(?:employee|contractor)$/i.test(n.props.label)));
    assert.equal(button(nodes, 'Apply now').props.disabled, false);
    app.engine.unmount();
  });
}

test('Explorer can browse, view and save a public shift despite an explicit role block; new application paths never write', async () => {
  const app = mountBoard();
  let nodes = await app.settle();
  assert.equal(button(nodes, 'Apply now').props.disabled, true);
  assert.equal(button(nodes, 'Counter offer'), undefined);
  assert.ok(nodes.some(n => n.type === 'Text' && copies.test(n.props.children)));
  assert.ok(nodes.some(n => n.type === 'ReportButton'));
  const details = nodes.find(n => n.props.accessibilityLabel === 'Shift details');
  assert.ok(details);
  details.props.onPress();
  nodes = await app.settle();
  assert.ok(nodes.some(n => n.type === 'Text' && n.props.children === app.shift.description));
  assert.equal(nodes.filter(n => n.props.accessibilityRole === 'checkbox').length, 0);
  assert.equal(button(nodes, 'Apply for 1 selected').props.disabled, true);
  const board = app.board(), denied = board.shifts[0];
  for (const action of [() => board.onApplyAll(denied), () => board.onApplySlot(denied, 81),
    () => board.onApplySlots(denied, [81, 82]), () => board.onSubmitCounterOffer({ shiftId: denied.id, slots: [] }, 'blocked')]) {
    await assert.rejects(action, copies);
  }
  assert.deepEqual(app.writes, []);
  await nodes.find(n => n.props.accessibilityLabel === 'Save shift at Fictional pharmacy').props.onPress();
  assert.deepEqual(app.writes, [['save', 71]]);
  app.engine.unmount();
});

for (const flag of [true, undefined]) {
  test(`eligible or older omitted capability preserves Apply and counter-offer entry (${flag})`, async () => {
    const app = mountBoard();
    app.shift.canApply = flag;
    const nodes = await app.settle();
    assert.equal(button(nodes, 'Apply now').props.disabled, false);
    button(nodes, 'Counter offer').props.onPress();
    assert.deepEqual(app.opened, [71]);
    await button(nodes, 'Apply now').props.onPress();
    await app.board().onSubmitCounterOffer({ shiftId: 71, slots: [] }, 'eligible');
    assert.deepEqual(app.writes, [['interest', { shiftId: 71, slotIds: [81, 82] }], ['counter', 71, 'eligible']]);
    app.engine.unmount();
  });
}

test('a currently denied refresh also stops a previously rendered and held application callback', async () => {
  const app = mountBoard();
  app.shift.canApply = true;
  let nodes = await app.settle();
  const apply = button(nodes, 'Apply now').props.onPress;
  const counter = app.board().onSubmitCounterOffer;
  app.shift.canApply = false;
  await app.board().onRefresh();
  nodes = await app.settle();
  assert.equal(button(nodes, 'Apply now').props.disabled, true);
  await assert.rejects(apply, copies);
  await assert.rejects(() => counter({ shiftId: 71, slots: [] }, 'old-intent'), copies);
  assert.deepEqual(app.writes, []);
  app.engine.unmount();
});

test('Offers renders enabled existing Confirm and Decline alongside the new-counter restriction', async () => {
  const app = mountBoard('accepted', { projectedTerms: { payment_preference: 'ABN', published_rates_visible: true } });
  const nodes = await app.settle();
  assert.equal(button(nodes, 'Confirm').props.disabled, false);
  assert.equal(button(nodes, 'Reject entire shift').props.disabled, false);
  assert.equal(button(nodes, 'Counter offer'), undefined);
  assert.ok(!nodes.some(n => n.type === 'Pill' && /^(?:posted as )?contractor$/i.test(n.props.label)), 'posted choice is not frozen offer terms');
  assert.ok(nodes.some(n => n.type === 'Text' && /review the offer.*new counter offer/i.test(n.props.children)));
  assert.deepEqual(app.writes, []);
  app.engine.unmount();
});

function mountShare(user, projection) {
  const engine = createHookScheduler(), routes = [], reads = [];
  const handoff = load('../shared-core/src/domains/shifts/sharedHandoff.ts', { '../../policy/accessPolicy': organizationPolicy() });
  const route = load(path + 'publicShiftRoute.ts', {
    '@chemisttasker/shared-core': handoff, './shiftSurface': load(path + 'shiftSurface.ts', {}),
    '@/utils/mobilePersona': { readPersonaSelection: async () => null },
  });
  const router = { replace: p => routes.push(p), push: p => routes.push(p) };
  const Screen = load(path + 'SharedShiftLandingScreen.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': rn,
    'expo-router': { useLocalSearchParams: () => ({ token: 'synthetic-server-share' }), useRouter: () => router },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ bottom: 0 }) },
    'lucide-react-native': kit, '@/components/ui': kit, '@/constants/tokens': tokens,
    './ShiftSummary': { ShiftSummary: 'ShiftSummary' }, './publicShiftRoute': route, './publicApplicationEligibility': eligibility,
    '@/context/AuthContext': { useAuth: () => ({ user, isLoading: false }) },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ isLoading: false }) },
    '@chemisttasker/shared-core': { ...handoff, getViewSharedShift: async input => {
      reads.push(input.token);
      return { id: 71, visibility: 'PLATFORM', role_needed: 'PHARMACIST', description: 'A public fictional role', ...projection };
    } },
  }).SharedShiftLandingScreen;
  return { engine, routes, reads, settle: () => engine.settle(Screen) };
}

test('signed-in ineligible shared public job stays readable, with no route to worker application', async () => {
  const app = mountShare({ id: 9, role: 'EXPLORER' }, { can_apply: false });
  const nodes = await app.settle();
  assert.deepEqual(app.reads, ['synthetic-server-share']);
  assert.ok(nodes.some(n => n.type === 'Text' && copies.test(n.props.children)));
  assert.ok(nodes.some(n => n.type === 'Text' && n.props.children === 'A public fictional role'));
  assert.ok(button(nodes, 'Browse more shifts'));
  assert.deepEqual(app.routes, []);
  app.engine.unmount();
});

test('signed share still hands off eligible worker and the server-authorized owner; stale manager context never grants worker passage', async () => {
  for (const [user, dto, path] of [
    [{ id: 9, role: 'EXPLORER' }, { can_apply: true }, '/explorer/shifts/71'],
    [{ id: 9, role: 'EXPLORER' }, {}, '/explorer/shifts/71'],
    [{ id: 10, role: 'OWNER' }, { can_apply: false, management_context: { persona: 'owner', pharmacy_id: 1 } }, '/owner/shifts/71'],
    [{ id: 11, role: 'PHARMACIST' }, { can_apply: false, management_context: { persona: 'admin', pharmacy_id: 1 } }, null],
  ]) {
    const app = mountShare(user, dto);
    await app.settle();
    assert.equal(app.routes.at(-1) ?? null, path);
    app.engine.unmount();
  }
});

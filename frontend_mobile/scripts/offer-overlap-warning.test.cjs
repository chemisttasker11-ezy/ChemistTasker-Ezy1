// GM-12-Q22: mounted production route handlers and terms renderers, with synthetic DTOs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, deferred, load, jsx } = require('./m4-notification-harness.cjs');
const tokens = { colors: { status: { amber: {}, red: {}, green: {} }, tone: { violet: {} } }, font: { inter: {}, outfit: {} },
  space: {}, radius: {}, touch: {}, type: { titleSmall: {}, titleMedium: {}, labelLarge: {}, bodySmall: {}, bodyMedium: {} } };
const kit = Object.fromEntries(['BottomSheet', 'Button', 'ConfirmDialog', 'ContentState', 'Pill', 'ScalePressable'].map(k => [k, k]));
const words = 'This offer overlaps work already in your schedule.';
const mobile = 'roles/shared/shifts';
const web = '../frontend_web/src/pages/dashboard/sidebar';
const { cancellationReviewDependencies } = require('./cancellation-review-harness.cjs');
const termsFile = '/ShiftsBoard/components/ShiftEngagementTermsDialog.tsx';

function mount({ native, community, detail, warning = true, consent = false, blocked = false, reviewFails = false, reviewGate, canApply, cancellation, policyMissing = false }) {
  const scheduler = createHookScheduler();
  const shift = { id: 71, visibility: community ? 'COMMUNITY' : 'PLATFORM', slots: [], canApply };
  const offer = { id: 32, user: 17, status: 'PENDING', shiftDetail: shift, shift: shift.id, engagementTermsPreview: {
    acceptanceRequired: consent, blocked, termsVersion: 'reviewed-terms', scheduleOverlapWarning: warning,
  } };
  if (cancellation) {
    offer.engagementTermsPreview.cancellationPolicyConsentRequired = true;
    if (!policyMissing) offer.engagementTermsPreview.cancellationCompensation = {
      policyVersion: 'admitted-v1', noticeBands: [{ minimumNoticeHours: 72, percent: 3 }],
      beforeStartPercent: 11, atOrAfterStartPercent: 19,
    };
  }
  let session = 1;
  const webSessionListeners = new Set();
  const posts = [], exactReads = [], reviewSignals = [], applications = [];
  let listedOffer = offer, targetOffer;
  const user = { id: 17, role: 'PHARMACIST', verified: true };
  const surface = { ready: true, scopeKey: 'worker17', persona: 'pharmacist' };
  const nav = { useLocation: () => ({ pathname: '/dashboard/pharmacist/shifts/public', search: '' }), useNavigate: () => () => {} };
  const RN = { Text: 'Text', View: 'View', ScrollView: 'ScrollView', StyleSheet: { create: x => x },
    Animated: { Value: function () {}, event: () => () => {} } };
  const ui = new Proxy({ useTheme: () => ({ palette: { divider: '#888' } }), alpha: x => x },
    { get: (target, key) => target[key] ?? String(key) });
  const react = { ...scheduler.react, useContext: context => context.defaultValue }, jsxs = jsx;
  const logic = load(mobile + '/workerShiftDetailLogic.ts', {});
  const visual = {
    react, 'react/jsx-runtime': { jsx, jsxs }, 'react-native': RN, '@mui/material': ui,
    'lucide-react-native': ui, '@/components/ui': kit, '@/constants/tokens': tokens,
  };
  const { scope, policy } = native ? cancellationReviewDependencies(load, visual, () => session) : {};
  const dialog = load((native ? mobile : web) + termsFile, {
    ...visual, '../../cancellation-policy-review': policy,
    '@chemisttasker/shared-core': load('../shared-core/src/utils/slotDisplay.ts', {}),
    '@/features/offers/requirementPresentation': { requirementModeLabel: {} },
    '../../../../../features/offers/requirementPresentation': { requirementModeLabel: {} },
  }).default;
  const imports = {
    react, 'react/jsx-runtime': { jsx, jsxs }, 'react-native': RN, '@mui/material': ui, 'react-native-paper': ui,
    'lucide-react-native': ui, 'react-router-dom': nav,
    'expo-router': { useRouter: () => ({ push() {} }), useLocalSearchParams: () => ({ id: String(shift.id), offer_id: targetOffer }) },
    '@chemisttasker/shared-core': {
      ...load('../shared-core/src/domains/shifts/publicJobRoles.ts', {}),
      fetchShiftOffersService: async ({ status, offerIds, signal }) => {
        if (status !== 'PENDING' && !offerIds) return [];
        if (!offerIds) return [{ ...listedOffer, engagementTermsPreview: { ...listedOffer.engagementTermsPreview, scheduleOverlapWarning: false } }];
        exactReads.push(Array.from(offerIds));
        if (signal) { assert.ok(signal instanceof AbortSignal); reviewSignals.push(signal); }
        if (reviewGate && signal) await reviewGate.promise;
        if (reviewFails) throw Error('Synthetic detail load failed');
        return [signal ? offer : listedOffer].filter(row => offerIds.includes(row.id));
      },
      fetchShiftInterests: async () => [], fetchShiftRejections: async () => [], fetchSavedShifts: async () => [],
      fetchPublicShifts: async () => [], fetchCommunityShifts: async () => [], getOnboardingDetail: async () => ({ verified: true }),
      fetchWorkerShiftDetailService: async () => shift,
      expressInterestInShiftService: async payload => applications.push(['apply', payload.shiftId]),
      submitShiftCounterOfferService: async (payload, key) => { applications.push(['counter', payload.shiftId, key]); return { id: 99 }; },
      acceptShiftOfferService: async (offerId, payload) => { posts.push({ offerId, payload }); return { status: 'ACCEPTED_AWAITING_PAYMENT' }; },
    },
    '../../../contexts/AuthContext': { useAuth: () => ({ user }) },
    '../../../contexts/WorkspaceContext': { useWorkspace: () => ({ workspace: 'platform' }) },
    '@/context/AuthContext': { useAuth: () => ({ user }) },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ workspace: 'platform' }) },
    './useShiftSurface': { useShiftSurface: () => surface }, './workerShiftDetailLogic': logic,
    './shiftSurface': load(mobile + '/shiftSurface.ts', {}),
    './ShiftsBoard/utils/workerBoardSettings': load(web + '/ShiftsBoard/utils/workerBoardSettings.ts', {}),
    './cancellation-policy-review': policy, '@/roles/shared/shifts/cancellation-policy-review': policy,
    './useOfferReviewScope': scope, '@/roles/shared/shifts/useOfferReviewScope': scope,
    './AwaitingBookingReview': { AwaitingBookingReview: 'AwaitingBookingReview' },
    '@/features/offers/OfferRequirements': { WorkerOfferRequirementsInbox: 'RequirementsInbox' },
    '../../../features/offers/OfferRequirements': { WorkerOfferRequirementsInbox: 'RequirementsInbox' },
    './ShiftsBoard/components/BoardTabs': { BoardTabs: 'BoardTabs' }, './ShiftsBoard': 'ShiftsBoard',
    './ShiftsBoard/components/DatedWorkerOffers': 'DatedWorkerOffers',
    './ShiftsBoard/utils/recurringWorkerOffers': native ? {} : load(web + '/ShiftsBoard/utils/recurringWorkerOffers.ts', {
      '@chemisttasker/shared-core': load('../shared-core/src/domains/shifts/visibility.ts', { './context': {} }),
    }),
    './ShiftsBoard/components/ShiftEngagementTermsDialog': dialog,
    './ShiftsBoard/utils/submitCounterOffer': {},
    '../../../components/ui/PageHeader': 'PageHeader',
    '../../../components/ui/SegmentTabs': {
      __esModule: true, default: 'SegmentTabs',
      tabPanelProps: load('../frontend_web/src/components/ui/SegmentTabs.tsx', {
        'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': { Tab: 'Tab', Tabs: 'Tabs' },
      }).tabPanelProps,
    },
    '../shiftCenter/StaffShiftCentreTabs': { STAFF_SECTION_COPY: {}, StaffShiftCentreTabs: 'StaffShiftCentreTabs' },
    '../../../components/dashboard/DashboardContentState': 'DashboardContentState',
    '../../../layouts/dashboardShell/WorkerShiftRecoveryContext': { WorkerShiftRecoveryContext: { defaultValue: null } },
    '@/components/ui': kit, '@/constants/tokens': tokens,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/ui/ScalePressable': { triggerHaptic() {} },
    '@/roles/shared/shifts/useShiftSurface': { useShiftSurface: () => surface },
    '@/roles/shared/shifts/ShiftsBoard': 'ShiftsBoard',
    '@/roles/shared/shifts/ShiftsBoard/components/ShiftEngagementTermsDialog': dialog,
    '@/roles/shared/shifts/ShiftsBoard/utils/shift': { getShiftPharmacyName: () => 'Fictional pharmacy' },
    '@/roles/shared/shifts/workerShiftDetailLogic': logic,
  };
  if (!native) imports['../../../../landing_next/shared/browser-session'] = {
    getSessionGeneration: () => session,
    watchSession: listener => { webSessionListeners.add(listener); return () => webSessionListeners.delete(listener); },
  };
  const name = community ? 'CommunityShifts' : 'PublicShifts';
  const file = detail ? 'roles/pharmacist/shifts/[id].tsx' : native ? mobile + '/' + name + 'View.tsx' : web + '/' + name + 'Page.tsx';
  let timer = 0;
  const eligibility = load('roles/shared/shifts/publicApplicationEligibility.ts', {});
  imports['./publicApplicationEligibility'] = eligibility;
  imports['@/roles/shared/shifts/publicApplicationEligibility'] = eligibility;
  const Screen = load(file, imports, {
    setTimeout: () => ++timer, clearTimeout() {},
    AbortController, window: { location: { origin: 'https://example.test' } },
  }).default;
  const settle = () => scheduler.settle(() => jsx(Screen, { activeTabOverride: 'accepted', hideTabs: true }));
  const openReader = async () => {
    const nodes = await settle();
    if (detail) {
      const button = nodes.find(n => n.type === 'Button' && n.props.label === 'Accept offer');
      assert.ok(button, 'owned pending offer is actionable on direct detail');
      await button.props.onPress();
    } else {
      const board = nodes.find(n => n.type === 'ShiftsBoard' && n.props.title === 'Offers');
      assert.ok(board, 'pending board offers rendered');
      assert.equal(board.props.readOnlyActions, true, 'reviewing an offer should not mark it as applied');
      await board.props.onApplyAll(shift);
    }
    return settle();
  };
  const isOpen = node => node.type === (native ? 'BottomSheet' : 'Dialog') && node.props.open;
  const findAlert = nodes => nodes.find(n => (
    native ? n.props.accessibilityRole === 'alert' : n.type === 'Alert' && n.props.severity === 'warning'
  ) && String(n.props.children).startsWith(words));
  const findConfirm = nodes => native
    ? nodes.find(n => n.type === 'BottomSheet' && n.props.open)?.props.footer.props.children.find(n => n.props.label === 'Accept offer')
    : nodes.find(n => n.type === 'Button' && n.props.children === 'Accept offer');
  return { rotateSession() { session++; for (const listener of webSessionListeners) listener('login', true); }, posts, applications, exactReads, reviewSignals, settle, openReader, isOpen, findAlert, findConfirm, scheduler,
    replaceListedOffer: (id, termsVersion) => { listedOffer = { ...offer, id, engagementTermsPreview: { ...offer.engagementTermsPreview, termsVersion } }; },
    changeDetailTarget: id => { targetOffer = String(id); },
  };
}

for (const [scope, options] of [
  ['Vite public board', { native: false }], ['Vite community board', { native: false, community: true }],
  ['Expo public board', { native: true }], ['Expo community board', { native: true, community: true }],
  ['Expo direct detail', { native: true, detail: true }],
]) {
  test(`${scope} warns before accepting without reserving and still allows continuation`, async () => {
    const app = mount(options);
    const nodes = await app.openReader();
    assert.deepEqual(app.exactReads, [[32]], 'read the exact offer instead of trusting cached no-warning');
    assert.ok(nodes.some(app.isOpen));
    assert.match(app.findAlert(nodes)?.props.children ?? '', /without reserving the shift/);
    assert.deepEqual(app.posts, [], 'opening review must not accept before the worker elects to continue');
    const confirm = app.findConfirm(nodes);
    assert.ok(confirm && !confirm.props.disabled, 'an advisory does not block acceptance');
    await (confirm.props.onPress ?? confirm.props.onClick)();
    assert.equal(app.posts.length, 1);
    assert.equal(app.posts[0].offerId, 32);
    assert.equal(app.posts[0].payload.termsVersion, 'reviewed-terms');
    app.scheduler.unmount();
  });
}
test('Expo still requires contractual consent and never treats warning as an override for blocked terms', async () => {
  const requireConsent = mount({ native: true, detail: true, consent: true });
  const review = await requireConsent.openReader();
  assert.ok(requireConsent.findAlert(review));
  assert.equal(requireConsent.findConfirm(review)?.props.disabled, true);
  assert.equal(requireConsent.posts.length, 0);
  requireConsent.scheduler.unmount();
  const cannotAccept = mount({ native: true, detail: true, blocked: true });
  const blocked = await cannotAccept.openReader();
  assert.equal(cannotAccept.findConfirm(blocked)?.props.disabled, true);
  assert.equal(cannotAccept.posts.length, 0);
  cannotAccept.scheduler.unmount();
});
test('Vite preserves immediate no-consent path when no strict-true warning is served', async () => {
  const app = mount({ native: false, warning: false });
  const nodes = await app.openReader();
  assert.ok(!nodes.some(app.isOpen));
  assert.equal(app.posts.length, 1);
  app.scheduler.unmount();
});

test('when fresh offer detail cannot load, remain on the board without submitting cached acceptance', async () => {
  const app = mount({ native: false, reviewFails: true });
  const nodes = await app.openReader();
  assert.deepEqual(app.exactReads, [[32]]);
  assert.ok(!nodes.some(app.isOpen));
  assert.ok(nodes.some(n => n.props.children === 'Could not refresh this offer. Please try again.'));
  assert.equal(app.posts.length, 0);
  app.scheduler.unmount();
});


test('Expo simple accept dialog submits only the exact reviewed offer after a background list refresh', async () => {
  const app = mount({ native: true, detail: true, warning: false });
  const nodes = await app.openReader();
  assert.ok(nodes.some(n => n.type === 'ConfirmDialog' && n.props.open));
  assert.equal(app.posts.length, 0);
  app.replaceListedOffer(89, 'unreviewed-replacement');
  await nodes.find(n => n.type === 'ShiftsBoard').props.onRefresh();
  const rerender = await app.settle();
  const confirmation = rerender.find(n => n.type === 'ConfirmDialog' && n.props.open);
  assert.ok(confirmation, 'same-route refresh does not change the offer the worker reviewed');
  await confirmation.props.onConfirm();
  assert.equal(app.posts.length, 1);
  assert.equal(app.posts[0].offerId, 32);
  assert.equal(app.posts[0].payload.termsVersion, 'reviewed-terms');
  app.scheduler.unmount();
});

test('Expo same-shift deep-link retarget aborts any outstanding review and never shows its result', async () => {
  const gate = deferred();
  const app = mount({ native: true, detail: true, reviewGate: gate });
  const nodes = await app.settle();
  const earlier = nodes.find(n => n.type === 'Button' && n.props.label === 'Accept offer').props.onPress();
  assert.equal(app.reviewSignals.length, 1);
  assert.equal(app.reviewSignals[0].aborted, false);
  app.replaceListedOffer(89, 'new-target-terms');
  app.changeDetailTarget(89);
  await app.settle();
  assert.equal(app.reviewSignals[0].aborted, true);
  gate.resolve();
  await earlier;
  const result = await app.settle();
  assert.ok(!result.some(n => app.isOpen(n) || n.type === 'ConfirmDialog' && n.props.open));
  assert.equal(app.posts.length, 0);
  app.scheduler.unmount();
});


for (const canApply of [false, true, undefined]) {
  test(`Expo direct public detail respects explicit application eligibility without hiding an existing offer (${canApply})`, async () => {
    const app = mount({ native: true, detail: true, canApply, warning: false });
    const nodes = await app.settle();
    const board = nodes.find(n => n.type === 'ShiftsBoard').props;
    const shift = board.shifts[0];
    const payload = { shiftId: shift.id, slots: [] };
    const submit = () => board.onSubmitCounterOffer(payload, 'intent-fixture');
    if (canApply === false) {
      assert.match(board.applicationUnavailableReason(shift), /account isn't eligible for this role/i);
      for (const action of [() => board.onApplyAll(shift), () => board.onApplySlot(shift, 81),
        () => board.onApplySlots(shift, [81, 82]), submit]) {
        await assert.rejects(action, /account isn't eligible for this role/i);
      }
      assert.deepEqual(app.applications, []);
    } else {
      assert.equal(board.applicationUnavailableReason(shift), undefined);
      await board.onApplyAll(shift);
      await submit();
      assert.deepEqual(app.applications, [['apply', 71], ['counter', 71, 'intent-fixture']]);
    }
    const offer = await app.openReader();
    const confirm = offer.find(n => n.type === 'ConfirmDialog' && n.props.open);
    assert.ok(confirm, 'an existing addressed offer keeps its own review');
    assert.equal(app.posts.length, 0);
    await confirm.props.onConfirm();
    assert.equal(app.posts[0].offerId, 32);
    app.scheduler.unmount();
  });
}

test('Expo Offers denies a generic new counter for an explicit mismatch and still submits the exact addressed offer', async () => {
  const app = mount({ native: true, canApply: false, warning: false });
  const nodes = await app.settle();
  const board = nodes.find(n => n.type === 'ShiftsBoard' && n.props.title === 'Offers').props;
  assert.match(board.applicationUnavailableReason(board.shifts[0]), /review the offer.*can't send a new counter offer/i);
  await assert.rejects(() => board.onSubmitCounterOffer({ shiftId: 71, slots: [] }, 'ineligible'),
    /can't send a new counter offer/i);
  assert.deepEqual(app.applications, []);
  assert.ok(board.onRejectShift, 'the addressed offer still supports decline');
  await app.openReader();
  assert.equal(app.posts.length, 1);
  assert.equal(app.posts[0].offerId, 32, 'separate confirmed action uses the addressed offer ID');
  app.scheduler.unmount();
});

for (const options of [{}, { community: true }, { detail: true }]) {
  test('Expo ' + (options.detail ? 'signed detail' : options.community ? 'community' : 'public') + ' requires exact displayed cancellation consent on opt-in only', async () => {
    const app = mount({ ...options, native: true, warning: false, cancellation: true });
    let nodes = await app.openReader();
    const confirm = () => nodes.find(app.isOpen)?.props.footer.props.children.find(n => n.props.label === 'Accept offer');
    assert.ok(nodes.some(node => node.props.children === 'The pharmacy still needs to confirm your booking.'));
    assert.ok(!nodes.find(app.isOpen)?.props.footer.props.children.some(node => node.props.label === 'Accept & confirm'));
    assert.ok(confirm()?.props.disabled, 'no final action before the policy checkbox');
    await confirm().props.onPress();
    assert.equal(app.posts.length, 0);
    assert.ok(nodes.some(node => node.props.children === 'At or after start: 19%'));
    const check = nodes.find(node => node.props.accessibilityLabel === 'I have reviewed and agree to the cancellation pay policy.');
    assert.equal(check.props.accessibilityState.checked, false);
    check.props.onPress();
    nodes = await app.settle();
    const accepted = confirm();
    assert.equal(accepted.props.disabled, false);
    await accepted.props.onPress();
    assert.deepEqual(JSON.parse(JSON.stringify(app.posts)), [{ offerId: 32, payload: { termsVersion: 'reviewed-terms', cancellationPolicyAccepted: true } }]);
    app.scheduler.unmount();
  });
}
test('Expo malformed opt-in terms cannot post; held approval is inert across a same-ID session change', async () => {
  const invalid = mount({ native: true, warning: false, cancellation: true, policyMissing: true });
  assert.ok((await invalid.openReader()).some(node => node.props.label === 'Retry reload'));
  assert.equal(invalid.posts.length, 0);
  invalid.scheduler.unmount();

  const app = mount({ native: true, warning: false, cancellation: true });
  const nodes = await app.openReader();
  nodes.find(node => node.props.accessibilityLabel === 'I have reviewed and agree to the cancellation pay policy.').props.onPress();
  const checked = (await app.settle()).find(app.isOpen).props.footer.props.children.find(node => node.props.label === 'Accept offer');
  app.rotateSession();
  await checked.props.onPress();
  assert.equal(app.posts.length, 0);
  app.scheduler.unmount();
});

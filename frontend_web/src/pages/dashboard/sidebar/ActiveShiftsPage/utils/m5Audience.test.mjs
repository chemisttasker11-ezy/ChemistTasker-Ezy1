import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const icons = Object.fromEntries(['Building2','Heart','Network','Sparkles','Store'].map(name => [name, { name }]));

function transpile(path, imports, globals = {}) {
  const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module, exports: module.exports, ...globals,
    require(name) {
      if (Object.prototype.hasOwnProperty.call(imports, name)) return imports[name];
      if (name === '../../utils/slotDisplay') return transpile('../../../../../../../shared-core/src/utils/slotDisplay.ts', {});
      throw new Error('Unmocked import: ' + name);
    },
  }, { filename: path });
  return module.exports;
}
test('C web audience levels retain existing labels, reach, scope, order, icons and lookup', () => {
  // The web production module must execute; the shared contract is imported from production source.
  const sharedPath = new URL('../../../../../../../shared-core/src/domains/shifts/audience.ts', import.meta.url);
  const shared = existsSync(sharedPath) ? transpile('../../../../../../../shared-core/src/domains/shifts/audience.ts', {}) : {};
  const web = transpile('./audience.ts', {
    'lucide-react': icons, '@chemisttasker/shared-core': shared,
  });
  const expected = [
    ['FULL_PART_TIME','My Pharmacy','your full-time and part-time team','internal','Building2'],
    ['LOCUM_CASUAL','Favourites','your favourite locums and casuals','internal','Heart'],
    ['OWNER_CHAIN','Chain','staff across your other pharmacies','internal','Store'],
    ['ORG_CHAIN','Organization','members of your organisation','internal','Network'],
    ['PLATFORM','ChemistTasker','verified professionals across ChemistTasker','platform','Sparkles'],
  ];
  assert.deepEqual(Array.from(web.AUDIENCE_LEVELS, level => [
    level.key,level.label,level.reach,level.scope,level.icon.name,
  ]), expected);
  assert.equal(web.getAudienceLevel('ORG_CHAIN').requiresOrganization, true);
  assert.equal(web.getAudienceLevel('NO_SUCH_LEVEL'), undefined);
});

test('M1 Vite no-fee booking requires explicit confirmation, keeps exact dates, and fences old scope', async () => {
  const { createHookScheduler, deferred, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
  const engine = createHookScheduler();
  const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
  const calls = [], notices = [], location = { href: '' };
  const response = deferred();
  let scope = 'owner:1', reloads = 0;
  const loadShifts = async () => { reloads++; }, show = m => notices.push(m);
  const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
    react: engine.react,
    '@chemisttasker/shared-core': {
      postedBookingSelection,
      chargeShiftFulfillment: async (...args) => { calls.push(args); return response.promise; },
    },
  }, { window: { location } });
  let actions;
  function Host() { actions = useShiftPaymentActions(loadShifts, show, scope); return jsx('div', {}); }
  const shift = { id: 5, paymentOptions: [{ offerId: 12, confirmationMethod: 'trial',
    occurrences: [{ occurrenceId: '4:2026-12-09' }] }] };
  await engine.settle(Host);
  await actions.handlePayWithStripe(shift, [12]);
  await engine.settle(Host);
  assert.equal(calls.length, 0);
  assert.ok(actions.bookingConfirmation);
  actions.cancelBookingConfirmation();
  await engine.settle(Host);
  assert.equal(actions.bookingConfirmation, null);
  assert.equal(calls.length, 0);
  await actions.handlePayWithStripe(shift, [12]);
  await engine.settle(Host);
  const first = actions.confirmBooking(), duplicate = actions.confirmBooking();
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), [5, { offerIds: [12],
    occurrenceIds: { 12: ['4:2026-12-09'] }, confirmationMethod: 'trial', mixed: false }]);
  scope = 'owner:2';
  await engine.settle(Host);
  response.resolve({ free: true });
  await Promise.all([first, duplicate]);
  await engine.settle(Host);
  assert.equal(actions.bookingConfirmation, null);
  assert.equal(reloads, 0, 'old account completion must not refresh the new account');
  assert.equal(notices.length, 0);
  engine.unmount();
});

for (const method of ['covered_days', 'posting_purchase', 'internal_recruitment']) {
  test(`approved ${method} keeps Vite explicit confirmation and the exact selection without a provider redirect`, async () => {
    const { createHookScheduler, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
    const engine = createHookScheduler();
    const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
    const calls = [], location = { href: '' };
    let actions, reloads = 0;
    const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
      react: engine.react,
      '@chemisttasker/shared-core': { postedBookingSelection,
        chargeShiftFulfillment: async (...args) => { calls.push(args); return { free: true }; } },
    }, { window: { location } });
    const reload = async () => { reloads++; };
    function Host() { actions = useShiftPaymentActions(reload, () => {}, 'owner:1'); return jsx('div', {}); }
    const shift = { id: 5, paymentOptions: [{ offerId: 12, confirmationMethod: method,
      occurrences: [{ occurrenceId: '4:2026-12-09' }] }] };
    await engine.settle(Host);
    await actions.handlePayWithStripe(shift, [12]);
    await engine.settle(Host);
    assert.equal(calls.length, 0);
    actions.cancelBookingConfirmation();
    await engine.settle(Host);
    assert.equal(calls.length, 0, 'cancel is inert');
    await actions.handlePayWithStripe(shift, [12]);
    await engine.settle(Host);
    await Promise.all([actions.confirmBooking(), actions.confirmBooking()]);
    assert.equal(calls.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), [5, { offerIds: [12],
      occurrenceIds: { 12: ['4:2026-12-09'] }, confirmationMethod: method, mixed: false }]);
    assert.equal(location.href, '');
    assert.equal(reloads, 1);
    engine.unmount();
  });
}

test('M6 Vite reviews the server fee before charging, then requires confirmation again after a price change', async () => {
  const { createHookScheduler, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
  const engine = createHookScheduler();
  const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
  const previews = [], charges = [], location = { href: '' };
  let cents = 5000, actions;
  const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
    react: engine.react,
    '@chemisttasker/shared-core': {
      postedBookingSelection,
      previewShiftFulfillment: async (...args) => {
        previews.push(args); return { free: false, currency: 'AUD', amountCents: cents, confirmationMethod: null };
      },
      chargeShiftFulfillment: async (...args) => {
        charges.push(args);
        if (charges.length === 1) { cents = 3000; throw { status: 409, payload: { code: 'booking_fee_changed' } }; }
        return { url: 'https://checkout.stripe.com/reviewed' };
      },
    },
  }, { window: { location } });
  function Host() { actions = useShiftPaymentActions(async () => {}, () => {}, 'owner:1'); return jsx('div', {}); }
  const shift = { id: 5, paymentOptions: [{ offerId: 12, occurrences: [{ occurrenceId: '4:2026-12-09' }] }] };
  await engine.settle(Host);
  await Promise.all([actions.handlePayWithStripe(shift, [12]), actions.handlePayWithStripe(shift, [12])]);
  await engine.settle(Host);
  assert.equal(previews.length, 1); assert.equal(charges.length, 0);
  assert.equal(actions.bookingConfirmation.quote.amountCents, 5000);
  await actions.confirmBooking(); await engine.settle(Host);
  assert.equal(charges.length, 1); assert.equal(location.href, '');
  assert.equal(charges[0][1].quotedAmountCents, 5000);
  assert.equal(actions.bookingConfirmation.quote.amountCents, 3000, 'changed quote remains open for a new user decision');
  await actions.confirmBooking(); await engine.settle(Host);
  assert.equal(charges.length, 2); assert.equal(charges[1][1].quotedAmountCents, 3000);
  assert.equal(location.href, 'https://checkout.stripe.com/reviewed');
  engine.unmount();
});

test('M6 Vite ignores a fee preview returned after account change', async () => {
  const { createHookScheduler, deferred, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
  const engine = createHookScheduler(), reply = deferred();
  const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
  let actions, scope = 'owner:1';
  const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
    react: engine.react, '@chemisttasker/shared-core': { postedBookingSelection, previewShiftFulfillment: () => reply.promise },
  }, { window: { location: {} } });
  function Host() { actions = useShiftPaymentActions(async () => {}, () => {}, scope); return jsx('div', {}); }
  await engine.settle(Host);
  const pending = actions.handlePayWithStripe({ id: 1, paymentOptions: [{ offerId: 1, occurrences: [] }] }, [1]);
  scope = 'owner:2'; await engine.settle(Host);
  reply.resolve({ free: false, currency: 'AUD', amountCents: 3000, confirmationMethod: null });
  await pending; await engine.settle(Host);
  assert.equal(actions.bookingConfirmation, null);
  engine.unmount();
});

for (const channel of ['card', 'waived', 'pills']) {
  test(`GM15-47 ${channel} opt-in waits for exact reviewed cancellation assent and keeps the original occurrence bundle`, async () => {
    const { createHookScheduler, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
    const engine = createHookScheduler();
    const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
    const reads = [], writes = [], policy = { policyVersion: '2026-v1', noticeBands: [{minimumNoticeHours: 24, percent: 10}],
      beforeStartPercent: 15, atOrAfterStartPercent: 20 };
    let agreement = { status: 'worker_review_required', policy }, actions;
    const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
      react: engine.react, '@chemisttasker/shared-core': {
        postedBookingSelection,
        previewShiftFulfillment: async (...args) => { reads.push(['card', ...args]); return { free: channel === 'waived',
          amountCents: channel === 'waived' ? 0 : 5000, confirmationMethod: channel === 'waived' ? 'trial' : null, cancellationAgreement: agreement }; },
        getPillsCancellationReview: async (...args) => { reads.push(['pills', ...args]); return agreement; },
        chargeShiftFulfillment: async (...args) => { writes.push(['card', ...args]); return { free: true }; },
        payShiftWithPills: async (...args) => { writes.push(['pills', ...args]); return {}; },
      },
    });
    function Host() { actions = useShiftPaymentActions(async () => {}, () => {}, 'owner:1'); return jsx('div', {}); }
    const shift = { id: 5, paymentOptions: [{ offerId: 12, cancellationAgreementReviewRequired: true,
      confirmationMethod: channel === 'waived' ? 'trial' : undefined, occurrences: [{ occurrenceId: '4:2026-12-09' }] }] };
    const start = () => actions[channel === 'pills' ? 'handlePayWithPills' : 'handlePayWithStripe'](shift, [12]);
    await engine.settle(Host); await start(); await engine.settle(Host);
    await actions.confirmBooking(true);
    assert.equal(writes.length, 0, 'manager cannot approve for the worker');
    actions.cancelBookingConfirmation(); await engine.settle(Host);
    agreement = { status: 'ready', policy, token: 'exact-preview-token' };
    await start(); await engine.settle(Host);
    assert.equal(reads.length, 2);
    const selected = { 12: ['4:2026-12-09'] };
    assert.deepEqual(JSON.parse(JSON.stringify(reads[1])), channel === 'pills'
      ? ['pills', 5, [12], selected] : ['card', 5, {offerIds: [12], occurrenceIds: selected}]);
    await actions.confirmBooking(); assert.equal(writes.length, 0);
    const old = actions.confirmBooking;
    await actions.confirmBooking(true); await engine.settle(Host);
    await old(true);
    assert.equal(writes.length, 1);
    const consent = { cancellationPolicyAccepted: true, cancellationAgreementToken: 'exact-preview-token' };
    if (channel === 'pills') assert.deepEqual(JSON.parse(JSON.stringify(writes[0])), ['pills', 5, [12], selected, consent]);
    else assert.deepEqual(JSON.parse(JSON.stringify(writes[0][2].occurrenceIds)), selected);
    if (channel !== 'pills') for (const [k,v] of Object.entries(consent)) assert.equal(writes[0][2][k], v);
    engine.unmount();
  });
}

test('GM15-47 legacy Pills does not acquire a preview or consent; opted review cannot advance after same-account rotation', async () => {
  const { createHookScheduler, deferred, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
  const engine = createHookScheduler(), response = deferred();
  const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
  const payment = [], reads = [];
  let actions, generation = 1;
  const session = () => generation;
  const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
    react: engine.react, '@chemisttasker/shared-core': {
      postedBookingSelection, getPillsCancellationReview: (...args) => { reads.push(args); return response.promise; },
      payShiftWithPills: async (...args) => { payment.push(args); return {}; },
    },
  });
  function Host() { actions = useShiftPaymentActions(async () => {}, () => {}, 'owner:1:site:8', session); return jsx('div', {}); }
  const legacy = { id: 5, paymentOptions: [{ offerId: 12, occurrences: [] }] };
  await engine.settle(Host); await actions.handlePayWithPills(legacy, [12]);
  assert.equal(reads.length, 0);
  assert.equal(payment.length, 1);
  assert.equal(payment[0].length, 3, 'no legacy consent payload');
  const oldPills = actions.handlePayWithPills;
  const pending = actions.handlePayWithPills({ ...legacy,
    paymentOptions: [{ ...legacy.paymentOptions[0], cancellationAgreementReviewRequired: true }] }, [12]);
  assert.equal(reads.length, 1);
  generation++;
  await oldPills(legacy, [12]);
  response.resolve({status: 'ready', token: 'old'});
  await pending; await engine.settle(Host);
  assert.equal(actions.bookingConfirmation, null);
  assert.equal(payment.length, 1, 'late preview and held callback are inert');
  engine.unmount();
});

function pillsRecoveryHarness(preview, rejection) {
  const { createHookScheduler, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
  const engine = createHookScheduler(), events = [];
  const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
  let actions, writes = 0;
  const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
    react: engine.react, '@chemisttasker/shared-core': {
      postedBookingSelection,
      getPillsCancellationReview: async (...args) => {
        events.push(['review', ...JSON.parse(JSON.stringify(args))]);
        return preview();
      },
      payShiftWithPills: async (...args) => {
        events.push(['pay', ...JSON.parse(JSON.stringify(args))]);
        if (++writes === 1) throw { status: 400, payload: { code: rejection } };
        return {};
      },
    },
  });
  const load = async () => { events.push(['reload']); };
  const notice = value => { events.push(['notice', value]); };
  function Host() { actions = useShiftPaymentActions(load, notice, 'owner:1:site:8'); return jsx('div', {}); }
  return { events, calls: () => events.filter(([kind]) => kind !== 'notice'), actions: () => actions,
    settle: () => engine.settle(Host), unmount: engine.unmount };
}

for (const preExistingReview of [false, true]) {
  test(`GM15-47 Pills recovery after a ${preExistingReview ? 'stale reviewed token' : 'stale unflagged list'} rereads only that selection and never resubmits`, async () => {
    const policy = { policyVersion:'v1', noticeBands:[{minimumNoticeHours:24,percent:10}],
      beforeStartPercent:15, atOrAfterStartPercent:20 };
    let previews = 0;
    const h = pillsRecoveryHarness(() => ({status:'ready', policy,
      token:++previews === 1 && preExistingReview ? 'old-token' : 'fresh-token'}),
    preExistingReview ? 'cancellation_terms_changed' : 'cancellation_agreement_required');
    const exact = {12:['4:2026-12-09']};
    const row = {id:5,paymentOptions:[{offerId:12,occurrences:[{occurrenceId:exact[12][0]}],
      ...(preExistingReview ? {cancellationAgreementReviewRequired:true} : {})}]};
    await h.settle();
    await h.actions().handlePayWithPills(row,[12]);
    await h.settle();
    if (preExistingReview) {
      const oldReview = h.actions().bookingConfirmation;
      const priorConfirm = h.actions().confirmBooking;
      await priorConfirm(true);
      await h.settle();
      await priorConfirm(true);
      assert.notEqual(h.actions().bookingConfirmation, oldReview, 'checkbox is tied to a new review object');
    }
    assert.deepEqual(h.calls(), preExistingReview
      ? [['review',5,[12],exact],['pay',5,[12],exact,{cancellationPolicyAccepted:true,cancellationAgreementToken:'old-token'}],['review',5,[12],exact]]
      : [['pay',5,[12],exact],['review',5,[12],exact]]);
    assert.equal(h.actions().bookingConfirmation.cancellationAgreement.token, 'fresh-token');
    await h.actions().confirmBooking(false);
    assert.equal(h.calls().filter(([kind]) => kind === 'pay').length,1,'new review stays unchecked');
    await h.actions().confirmBooking(true);
    assert.deepEqual(h.calls().at(-2), ['pay',5,[12],exact,{cancellationPolicyAccepted:true,cancellationAgreementToken:'fresh-token'}]);
    h.unmount();
  });
}

for (const previewFailure of ['null','malformed','network']) {
  test(`GM15-47 Pills known required review remains held when re-review is ${previewFailure}`, async () => {
    const h = pillsRecoveryHarness(() => {
      if (previewFailure === 'null') return null;
      throw Error(previewFailure === 'malformed' ? 'The cancellation terms could not be verified.' : 'Could not load the review.');
    }, 'worker_cancellation_review_required');
    const oldSelection = {id:5,paymentOptions:[{offerId:12,occurrences:[{occurrenceId:'4:2026-12-09'}]}]};
    const exact = {12:['4:2026-12-09']};
    await h.settle();
    await h.actions().handlePayWithPills(oldSelection,[12]);
    await h.settle();
    assert.equal(h.actions().bookingConfirmation,null);
    await h.actions().confirmBooking(true);
    await h.actions().handlePayWithPills(oldSelection,[12]);
    await h.settle();
    assert.deepEqual(h.calls(), [['pay',5,[12],exact],['review',5,[12],exact],['review',5,[12],exact]]);
    assert.equal(h.actions().bookingConfirmation,null);
    const separate = {id:5,paymentOptions:[{offerId:13,occurrences:[{occurrenceId:'6:2026-12-11'}]}]};
    await h.actions().handlePayWithPills(separate,[13]);
    assert.deepEqual(h.calls().at(-2), ['pay',5,[13],{13:['6:2026-12-11']}],
      'known required review does not spill into a different unaffected selection');
    h.unmount();
  });
}

for (const separateProof of [false, true]) {
test(`Vite presents one unchecked choice for ${separateProof ? 'two distinct proofs' : 'versioned booking terms'} on the original dates and resets changed review`, async () => {
  const { load, createHookScheduler, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
  const engine = createHookScheduler();
  const base = '../frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/';
  const location = { search: '', href: '' };
  const first = { occurrenceId: '4:2026-12-09', date: '2026-12-09', startTime: '08:00', endTime: '12:00', agreedRate: '72.50' };
  const second = { occurrenceId: '4:2026-12-10', date: '2026-12-10', startTime: '08:00', endTime: '12:00', agreedRate: '84.00' };
  const shift = { id: 5, paymentOptions: [{ offerId: 12, candidateName: 'Fixture Worker',
    cancellationAgreementReviewRequired: separateProof, occurrences: [first, second],
    reducedDateProposal: { occurrenceIds: [second.occurrenceId], occurrences: [{ ...second, startTime: '09:00' }] } }] };
  const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
  const checkout = [];
  let version = 1;
  const react = engine.react;
  const runtime = { jsx, jsxs: jsx, Fragment: 'Fragment' };
  const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
    react, '@chemisttasker/shared-core': {
      postedBookingSelection,
      previewShiftFulfillment: async () => ({ free: false, amountCents: 3000, currency: 'AUD', confirmationMethod: null,
        ...(separateProof ? { cancellationAgreement: { status: 'ready', token: 'independent-' + version,
          policy: { noticeBands: [{ minimumNoticeHours: 24, percent: 10 }], beforeStartPercent: 15, atOrAfterStartPercent: 20 } } } : {}),
        bookingAgreement: { token: 'unified-' + version, documents: {
          bookingPayment: { version: 'p' + version, text: 'Synthetic payment version ' + version },
          cancellation: { version: 'c' + version, text: 'Synthetic cancellation version ' + version },
        } } }),
      chargeShiftFulfillment: async (_, payload) => {
        checkout.push(payload);
        if (version === 1) { version = 2; throw { status: 400, payload: { code: 'booking_agreement_required' } }; }
        return { url: 'https://checkout.stripe.com/test' };
      },
    },
  }, { window: { location } });
  const stub = {};
  const mui = new Proxy({}, { get: (_, key) => key === 'useTheme' ? () => ({ palette: {} }) : key });
  const { ConfirmDialog } = load('../frontend_web/src/components/ui/ConfirmDialog.tsx', {
    'react/jsx-runtime': runtime, '@mui/material': mui,
  }, {}, ts);
  const { default: Page } = load(base + 'index.tsx', {
    react, 'react/jsx-runtime': runtime,
    '@mui/material': mui, '@mui/icons-material': { Close: 'Close' }, '@mui/utils': {},
    'react-router-dom': { useLocation: () => location, useNavigate: () => () => {} },
    '@chemisttasker/shared-core': {},
    '../../../../contexts/AuthContext': { useAuth: () => ({ user: { id: 1 }, activePersona: 'owner' }) },
    '../../../../contexts/WorkspaceContext': { useWorkspace: () => ({ workspace: 'pharmacy' }) },
    '../../../../../landing_next/shared/browser-session': { getSessionGeneration: () => 0, watchSession: () => {} },
    '../BookingPaymentCountdown': { BookingPaymentClock: 'Clock', SelectedBookingPaymentCountdown: 'Countdown' },
    '../../../../components/ui/ConfirmDialog': { ConfirmDialog },
    './ActiveShiftsList': { __esModule: true, default: 'ActiveShiftsList' },
    './CheckoutReturnNotice': { __esModule: true, default: 'CheckoutReturnNotice' },
    './ActiveShiftsDialogs': { __esModule: true, default: 'ActiveShiftsDialogs' },
    './hooks/useShiftSlotAttention': { useShiftSlotAttention: () => stub },
    './hooks/useOfferDecisions': { useOfferDecisions: () => stub },
    './hooks/useShiftPaymentActions': { useShiftPaymentActions },
    './hooks/useCandidateReview': { useCandidateReview: () => stub },
    './hooks/useShiftsData': { useShiftsData: () => ({ shifts: [shift], loadShifts: async () => {} }) },
    './hooks/useTabData': { useTabData: () => stub },
    './hooks/useCounterOffers': { useCounterOffers: () => ({ counterOffersByShift: { 5: {} } }) },
    './hooks/useRevealInterest': { useRevealInterest: () => stub },
    './hooks/useShiftActions': { useShiftActions: () => stub },
    './hooks/useShareShift': { useShareShift: () => stub },
    './utils/activeShiftRuntime': transpile('./activeShiftRuntime.ts', {}),
    './utils/shiftHelpers': {},
  }, {}, ts);
  async function mount() { return engine.settle(() => jsx(Page, { title: 'Active Shifts' })); }
  let nodes = await mount();
  await nodes.find(n => n.type === 'ActiveShiftsList').props.actions.handlePayWithStripe(shift, [12]);
  nodes = await mount();
  const getTermsChoice = () => {
    const choices = nodes.filter(n => n.type === 'FormControlLabel');
    assert.equal(choices.length, 1);
    assert.equal(choices[0].props.label, 'I agree to the payment and cancellation terms for this booking.');
    return choices[0].props.control.props;
  };
  const confirm = () => nodes.find(n => n.type === 'Button' && n.props.children === 'Continue to payment').props;
  const screenText = () => nodes.filter(n => n.type === 'Typography' && typeof n.props.children === 'string').map(n => n.props.children);
  assert.equal(getTermsChoice().checked, false);
  assert.equal(confirm().disabled, true);
  assert.ok(screenText().includes('Synthetic payment version 1'));
  assert.ok(screenText().includes('Synthetic cancellation version 1'));
  const rendered = JSON.stringify(nodes);
  assert.match(rendered, /Original accepted dates/);
  assert.match(rendered, /Proposed schedule \(not applied\)/);
  assert.match(rendered, /Agreed hourly pay: .*72\.50 AUD/);
  assert.match(rendered, /Agreed hourly pay: .*84\.00 AUD/);
  if (separateProof) assert.match(rendered, /not the platform fee/);
  confirm().onClick(); assert.deepEqual(checkout, []);
  getTermsChoice().onChange(null, true); nodes = await mount();
  assert.equal(confirm().disabled, false);
  confirm().onClick(); nodes = await mount();
  assert.equal(checkout.length, 1);
  assert.equal(checkout[0].bookingAgreementToken, 'unified-1');
  assert.equal(getTermsChoice().checked, false);
  assert.equal(confirm().disabled, true);
  assert.ok(screenText().includes('Synthetic cancellation version 2'));
  confirm().onClick(); assert.equal(checkout.length, 1);
  getTermsChoice().onChange(null, true); nodes = await mount();
  confirm().onClick(); await mount();
  assert.equal(checkout.length, 2);
  assert.equal(checkout[1].acceptBookingAgreement, true);
  assert.equal(checkout[1].bookingAgreementToken, 'unified-2');
  assert.equal(checkout[1].cancellationAgreementToken, separateProof ? 'independent-2' : undefined);
  assert.equal(checkout[1].cancellationPolicyAccepted, separateProof ? true : undefined);
  assert.ok(!('cancellationPolicyVersions' in checkout[1]));
  assert.deepEqual(JSON.parse(JSON.stringify(checkout[1].occurrenceIds)), { 12: [first.occurrenceId, second.occurrenceId] });
  engine.unmount();
});
}

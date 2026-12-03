// Complete manager hooks, candidate views and shared adapter execute against a paged transport boundary.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, deferred, load, jsx } = require('./m4-notification-harness.cjs');
const widgets = new Proxy({}, { get: (_, key) => String(key) });
const row = (id, slot) => ({ id, slot_id: slot, user_id: id + 100, user: 'Anonymous Interest User',
  expressed_at: `2026-11-${String(id).padStart(2, '0')}T09:00:00Z`, revealed: false });
const rows = [row(8, 5), row(1, null), row(4, 6), row(2, 5)];

function mount(native) {
  const scheduler = createHookScheduler(), calls = [], responses = [], reveals = [], reviews = [];
  let session = 1;
  const transport = { getSessionGeneration: () => session, fetchApi: async url => {
    calls.push(url);
    const next = responses.shift();
    if (!next) throw new Error('No response queued for ' + url);
    if (next instanceof Error) throw next;
    return next.promise || next;
  } };
  const serialization = load('../shared-core/src/utils/serialization.ts', { '../transport/application': transport });
  const agreementCodec = load('../shared-core/src/contracts/bookingCancellationAgreement.ts', {});
  const mappers = load('../shared-core/src/domains/shifts/mappers.ts', { '../../utils/serialization': serialization,
    '../../contracts/bookingCancellationAgreement': agreementCodec });
  const api = load('../shared-core/src/domains/shifts/api.ts', {
    '../../contracts/bookingCancellationAgreement': agreementCodec,
    '../../utils/serialization': serialization, '../../transport/application': transport,
    '../../constants/endpoints': { API_ENDPOINTS: {} }, './mappers': mappers,
    ...Object.fromEntries(['offerRequirements', 'postLifecycle', 'bookingNotes'].map(name => [
      `./${name}`, load(`../shared-core/src/domains/shifts/${name}.ts`, { '../../transport/application': transport }),
    ])),
  });
  const prefix = native ? 'roles/shared/shifts/ActiveShiftsPage'
    : '../frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage';
  const helpers = load(prefix + '/utils/candidateHelpers.ts', {});
  const hook = load(prefix + '/hooks/useTabData.ts', {
    react: scheduler.react, '@chemisttasker/shared-core': api,
    '../utils/shiftHelpers': { PUBLIC_LEVEL_KEY: 'PLATFORM', getCurrentLevelKey: () => 'PLATFORM', deriveLevelSequence: () => ['PLATFORM'] },
    '../utils/activeShiftRuntime': load('roles/shared/shifts/ActiveShiftsPage/utils/activeShiftRuntime.ts', {}),
  });
  const candidateView = load(prefix + '/components/Candidates/PublicLevelView.tsx', {
    react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': widgets, 'lucide-react': widgets, '@chemisttasker/shared-core': {},
    '../../../../shiftCenter/ShiftCentreParts': widgets, '../../../../../../components/ui/Pill': widgets,
    './SlotSelector': { default: 'SlotSelector', SlotSelector: 'SlotSelector' },
    '../../utils/candidateHelpers': helpers,
    'react-native': { View: 'View', Image: 'Image', ScrollView: 'ScrollView', TouchableOpacity: 'TouchableOpacity', StyleSheet: { create: x => x } },
    'react-native-paper': widgets, '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    'lucide-react-native': widgets, '@/components/ui/Pill': widgets,
    '@/constants/tokens': { colors: {}, font: { inter: {} }, radius: {}, space: {}, touch: {} },
    '../../../../../../assets/images/chemisttasker-platform.png': 'badge',
  });
  const View = native ? candidateView.default : candidateView.PublicLevelView;
  const shift = { id: 31, visibility: 'PLATFORM', slots: [{ id: 5, isRecurring: true }, { id: 6 }] };
  const shifts = [shift], levels = { 31: 'PLATFORM' }, tabKey = (id, level) => `${id}_${level}`;
  let value, selectedSlot = null, counterOffers = [];
  function App() {
    value = hook.useTabData(shifts, levels, tabKey);
    const data = value.tabData['31_PLATFORM'];
    if (!data || data.loading || data.error) return jsx('State', { data });
    return jsx(View, { shift, slotId: selectedSlot, interestsAll: data.interestsAll || [],
      counterOffers, counterOffersLoaded: true, revealingInterestId: null,
      onReveal: (_shift, interest) => reveals.push(interest.id),
      onReviewOffer: (...args) => reviews.push(args) });
  }
  return { calls, responses, scheduler, App, shift, reveals, reviews, helpers,
    data: () => value.tabData['31_PLATFORM'], reload: () => value.loadTabDataForShift(shift, 'PLATFORM'),
    slot: id => { selectedSlot = id; }, switchSession: () => { session += 2; },
    offers: value => { counterOffers = value; },
    render: () => scheduler.settle(App),
    actions: nodes => nodes.filter(node => native ? node.type === 'TouchableOpacity' && node.props.onPress
      : node.type === 'CandidateRow').map(node => native ? node.props.onPress : node.props.actions.props.children[0].props.onClick),
    reviewActions: nodes => native
      ? nodes.filter(node => node.type === 'TouchableOpacity' && /^(Reveal|Review) offer from /.test(node.props.accessibilityLabel || ''))
          .map(node => ({ label: node.props.accessibilityLabel, invoke: node.props.onPress }))
      : nodes.filter(node => node.type === 'CandidateRow' && ['Reveal offer', 'Review offer'].includes(node.props.actions?.props?.children))
          .map(node => ({ label: node.props.actions.props.children, name: node.props.name, invoke: node.props.actions.props.onClick })),
  };
}

for (const native of [false, true]) {
  const name = native ? 'Expo' : 'Vite';
  test(`${name} manager loads the second page and renders/actions applicants in server order, including slot/whole interests`, async () => {
    const h = mount(native), second = deferred();
    h.responses.push({ results: rows.slice(0, 2), next: '?page=2' }, second);
    await h.render();
    assert.equal(h.data().loading, true);
    assert.equal(h.data().interestsAll, undefined, 'partial page is never presented as complete');
    second.resolve({ results: rows.slice(2), next: null });
    let nodes = await h.render();
    assert.deepEqual(h.calls, ['/shift-interests/?shift=31&page=1', '/shift-interests/?shift=31&page=2']);
    assert.deepEqual(Array.from(h.data().interestsAll, item => item.id), [8, 1, 4, 2]);
    assert.deepEqual(Array.from(h.data().interestsBySlot[5], item => item.id), [8, 1, 2]);
    h.actions(nodes).forEach(action => action());
    assert.deepEqual(h.reveals, [8, 1, 4, 2]);
    h.reveals.length = 0; h.slot(5); nodes = await h.render();
    h.actions(nodes).forEach(action => action());
    assert.deepEqual(h.reveals, [8, 1, 2]);
  });

  test(`${name} later-page error retains a retryable failure, then reloads from page one`, async () => {
    const h = mount(native);
    h.responses.push({ results: rows.slice(0, 2), next: '?page=2' }, new Error('Network unavailable'));
    await h.render();
    assert.ok(h.data().error);
    assert.equal(h.data().interestsAll, undefined);
    h.responses.push({ results: rows.slice(0, 2), next: '?page=2' }, { results: rows.slice(2), next: null });
    await h.reload(); await h.render();
    assert.equal(Boolean(h.data().error), false);
    assert.deepEqual(Array.from(h.data().interestsAll, item => item.id), [8, 1, 4, 2]);
    assert.equal(h.calls[2], '/shift-interests/?shift=31&page=1');
  });

  test(`${name} discards late pages after session change and cannot overwrite a newer refresh`, async () => {
    const h = mount(native), stale = deferred();
    h.responses.push({ results: rows.slice(0, 2), next: '?page=2' }, stale);
    await h.render();
    h.switchSession();
    stale.resolve({ results: rows.slice(2), next: null });
    await h.render();
    assert.ok(h.data().error);
    assert.equal(h.data().interestsAll, undefined);
    const delayed = deferred(); h.responses.push(delayed);
    const old = h.reload();
    h.responses.push({ results: [row(7, null)], next: null });
    await h.reload();
    delayed.resolve({ results: rows, next: null }); await old;
    await h.render();
    assert.deepEqual(Array.from(h.data().interestsAll, item => item.id), [7]);
  });

  test(`${name} whole-shift counter interest stays anonymous and exposes the real reveal action for its offer slot`, async () => {
    const h = mount(native), offer = { id: 700, user: 104, slots: [{ slot_id: 5 }] };
    h.shift.singleUserOnly = true;
    h.offers([offer]);
    h.responses.push({ results: [row(4, null)], next: null });
    const nodes = await h.render(), actions = h.reviewActions(nodes);
    assert.equal(actions.length, 1);
    assert.match(actions[0].label, /^Reveal offer(?: from Someone sent a counter offer)?$/);
    if (!native) assert.equal(actions[0].name, 'Anonymous applicant');
    assert.equal(h.helpers.findInterestForOffer(offer, h.data(), 5).id, 4);
    actions[0].invoke();
    assert.deepEqual(h.reviews[0], [h.shift, offer, 5]);
    assert.equal(nodes.filter(node => native
      ? node.type === 'TouchableOpacity' && node.props.accessibilityLabel === 'Reveal Anonymous applicant'
      : node.type === 'CandidateRow').length, native ? 0 : 1,
      'the same counter applicant is not duplicated into ordinary interest actions');
  });

  test(`${name} an exact-slot interest wins over an earlier whole-shift profile and controls reveal state`, async () => {
    const h = mount(native), offer = { id: 701, user: 104, slots: [{ slot_id: 5 }] };
    h.offers([offer]); h.slot(5);
    h.responses.push({ results: [
      { ...row(4, null), user: 'Whole Profile', revealed: true,
        user_detail: { id: 104, first_name: 'Whole', last_name: 'Profile' } },
      { ...row(9, 5), user_id: 104 },
    ], next: null });
    let actions = h.reviewActions(await h.render());
    assert.equal(h.helpers.findInterestForOffer(offer, h.data(), 5).id, 9);
    assert.match(actions[0].label, /^Reveal offer/);
    assert.ok(!actions[0].label.includes('Whole Profile'));
    if (!native) assert.equal(actions[0].name, 'Anonymous applicant');
    h.responses.push({ results: [row(4, null), {
      ...row(9, 5), user_id: 104, user: 'Exact Profile', revealed: true,
      user_detail: { id: 104, first_name: 'Exact', last_name: 'Profile' },
    }], next: null });
    await h.reload(); actions = h.reviewActions(await h.render());
    assert.match(actions[0].label, /^Review offer/);
    if (native) assert.match(actions[0].label, /Exact Profile$/);
    else assert.equal(actions[0].name, 'Exact Profile');
  });

  test(`${name} foreign slots, foreign users and missing user identities never supply the counter profile`, async () => {
    const h = mount(native), offer = { id: 702, user: 104, slots: [{ slot_id: 5 }] };
    h.offers([offer]); h.slot(5);
    h.responses.push({ results: [
      { ...row(4, 6), revealed: true, user_detail: { id: 104, first_name: 'Foreign', last_name: 'Slot' } },
      { ...row(5, 5), revealed: true, user_detail: { id: 105, first_name: 'Foreign', last_name: 'User' } },
    ], next: null });
    const actions = h.reviewActions(await h.render());
    assert.equal(h.helpers.findInterestForOffer(offer, h.data(), 5) ?? null, null);
    assert.equal(h.helpers.findInterestForOffer(offer, h.data(), null) ?? null, null);
    assert.equal(h.helpers.findInterestForOffer({ user: { id: null } }, { interestsAll: [{ userId: null, slotId: null }] }, null) ?? null, null);
    assert.ok(!actions[0].label.includes('Foreign'));
    if (!native) assert.equal(actions[0].name, 'Anonymous applicant');
    actions[0].invoke();
    assert.deepEqual(h.reviews[0], [h.shift, offer, 5]);
  });
}

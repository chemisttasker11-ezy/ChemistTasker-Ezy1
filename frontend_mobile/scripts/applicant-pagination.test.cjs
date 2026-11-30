// Complete manager hooks, candidate views and shared adapter execute against a paged transport boundary.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, deferred, load, jsx } = require('./m4-notification-harness.cjs');
const widgets = new Proxy({}, { get: (_, key) => String(key) });
const row = (id, slot) => ({ id, slot_id: slot, user_id: id + 100, user: 'Anonymous Interest User',
  expressed_at: `2026-11-${String(id).padStart(2, '0')}T09:00:00Z`, revealed: false });
const rows = [row(8, 5), row(1, null), row(4, 6), row(2, 5)];

function mount(native) {
  const scheduler = createHookScheduler(), calls = [], responses = [], reveals = [];
  let session = 1;
  const transport = { getSessionGeneration: () => session, fetchApi: async url => {
    calls.push(url);
    const next = responses.shift();
    if (!next) throw new Error('No response queued for ' + url);
    if (next instanceof Error) throw next;
    return next.promise || next;
  } };
  const serialization = load('../shared-core/src/utils/serialization.ts', { '../transport/application': transport });
  const mappers = load('../shared-core/src/domains/shifts/mappers.ts', { '../../utils/serialization': serialization });
  const api = load('../shared-core/src/domains/shifts/api.ts', {
    '../../utils/serialization': serialization, '../../transport/application': transport,
    '../../constants/endpoints': { API_ENDPOINTS: {} }, './mappers': mappers,
    ...Object.fromEntries(['offerRequirements', 'postLifecycle', 'bookingNotes'].map(name => [
      `./${name}`, load(`../shared-core/src/domains/shifts/${name}.ts`, { '../../transport/application': transport }),
    ])),
  });
  const prefix = native ? 'roles/shared/shifts/ActiveShiftsPage'
    : '../frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage';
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
    '../../utils/candidateHelpers': { getInterestDisplayName: () => 'Visible applicant' },
    'react-native': { View: 'View', Image: 'Image', ScrollView: 'ScrollView', TouchableOpacity: 'TouchableOpacity', StyleSheet: { create: x => x } },
    'react-native-paper': widgets, '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    'lucide-react-native': widgets, '@/components/ui/Pill': widgets,
    '@/constants/tokens': { colors: {}, font: { inter: {} }, radius: {}, space: {}, touch: {} },
    '../../../../../../assets/images/chemisttasker-platform.png': 'badge',
  });
  const View = native ? candidateView.default : candidateView.PublicLevelView;
  const shift = { id: 31, visibility: 'PLATFORM', slots: [{ id: 5, isRecurring: true }, { id: 6 }] };
  const shifts = [shift], levels = { 31: 'PLATFORM' }, tabKey = (id, level) => `${id}_${level}`;
  let value, selectedSlot = null;
  function App() {
    value = hook.useTabData(shifts, levels, tabKey);
    const data = value.tabData['31_PLATFORM'];
    if (!data || data.loading || data.error) return jsx('State', { data });
    return jsx(View, { shift, slotId: selectedSlot, interestsAll: data.interestsAll || [],
      counterOffers: [], counterOffersLoaded: true, revealingInterestId: null,
      onReveal: (_shift, interest) => reveals.push(interest.id) });
  }
  return { calls, responses, scheduler, App, shift, reveals,
    data: () => value.tabData['31_PLATFORM'], reload: () => value.loadTabDataForShift(shift, 'PLATFORM'),
    slot: id => { selectedSlot = id; }, switchSession: () => { session += 2; },
    render: () => scheduler.settle(App),
    actions: nodes => nodes.filter(node => native ? node.type === 'TouchableOpacity' && node.props.onPress
      : node.type === 'CandidateRow').map(node => native ? node.props.onPress : node.props.actions.props.children[0].props.onClick),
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
}

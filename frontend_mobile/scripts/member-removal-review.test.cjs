const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler, deferred } = require('./m4-notification-harness.cjs');

const asyncScope = load('../shared-core/src/utils/asyncScope.ts', {});
const cancellationLinks = load('../frontend_web/src/features/cancellations/links.ts', {});
const text = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join(' ') : text(node?.props?.children || '');
const impact = (pharmacy = 42, member = 9) => ({ membership_id: member, pharmacy_id: pharmacy, worker_id: 17,
  review_token: `review-${pharmacy}`, confirmed_bookings: [], roster_url: `/dashboard/owner/manage-pharmacies/roster?pharmacy=${pharmacy}`,
  assignments: [{ assignment_id: 77, shift_id: 8, slot_id: 5, worker_id: 17, worker_name: 'Retained worker', kind: 'INTERNAL_ROSTER',
    start_at: '2030-01-02T09:00:00+11:00', end_at: '2030-01-02T17:00:00+11:00', timezone: 'Australia/Sydney', role: 'PHARMACIST',
    can_request_cover: true, needs_unpublish: false, cover_audiences: ['FULL_PART_TIME', 'PLATFORM'], cover_vacancy: null }] });

function harness(native) {
  const scheduler = createHookScheduler(), calls = [], pushes = [];
  let props = { membershipId: 9, pharmacyId: 42, name: 'Retained worker' }, user = { id: 1 };
  let read = () => Promise.resolve(impact()), write = () => Promise.resolve(), removed = 0;
  const transport = { getSessionGeneration: () => 1, fetchApi(path, options = {}) {
    calls.push({ path, ...options });
    if (options.method === 'DELETE') return write();
    if (options.method === 'POST') return Promise.resolve({ requires_republish: true });
    return read();
  } };
  const serialization = load('../shared-core/src/utils/serialization.ts', { '../transport/application': transport });
  const api = load('../shared-core/src/domains/memberships/api.ts', {
    '../../transport/application': transport, '../../utils/serialization': serialization,
    './mappers': load('../shared-core/src/domains/memberships/mappers.ts', { '../../utils/serialization': serialization }),
  });
  const roster = load('../shared-core/src/domains/roster/api.ts', {
    '../../transport/application': transport, '../../utils/serialization': serialization,
    '../../constants/endpoints': load('../shared-core/src/constants/endpoints.ts', {}),
    '../../transport/operational': load('../shared-core/src/transport/operational.ts', {
      './application': transport, '../utils/serialization': serialization,
    }),
    '../organizations/mappers': {}, '../shiftRequests/api': {}, '../shifts/api': {}, './mappers': {},
  });
  const common = { react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@chemisttasker/shared-core': { ...api, ...asyncScope, rosterV2: roster.rosterV2 } };
  const mui = Object.fromEntries(['Alert', 'Button', 'Checkbox', 'Dialog', 'DialogActions', 'DialogContent', 'DialogTitle',
    'FormControlLabel', 'Stack', 'Typography', 'FormControl', 'InputLabel', 'MenuItem', 'Select', 'TextField'].map(name => [name, name]));
  const paper = { Button: 'Button', Checkbox: { Item: 'CheckboxItem' }, Modal: 'Modal', Text: 'Text', Portal: 'Portal',
    RadioButton: { Group: 'RadioGroup', Item: 'RadioItem' }, TextInput: 'TextInput' };
  const ui = native ? { 'react-native': { View: 'View', ScrollView: 'ScrollView' }, 'react-native-paper': paper }
    : { '@mui/material': mui };
  const prefix = native ? 'features/workforce/' : '../frontend_web/src/features/workforce/';
  const Review = load(prefix + 'MemberWorkReview.tsx', { ...common, ...ui }).default;
  const Component = load(prefix + 'MembershipRemovalDialog.tsx', { ...common, ...ui,
    [native ? 'expo-router' : 'react-router-dom']: native
      ? { useRouter: () => ({ push: path => pushes.push(path) }) } : { useNavigate: () => path => pushes.push(path) },
    [native ? '@/context/AuthContext' : '../../contexts/AuthContext']: { useAuth: () => ({ user }) },
    './MemberWorkReview': { __esModule: true, default: Review },
    ...(native ? {} : { '../cancellations/links': cancellationLinks }),
  }).default;
  const Page = () => jsx(Component, { ...props, onClose() {}, onRemoved() { removed += 1; } });
  const click = node => (native ? node.props.onPress : node.props.onClick)();
  const check = nodes => native ? nodes.find(node => node.type === 'CheckboxItem').props.onPress()
    : nodes.find(node => node.type === 'FormControlLabel').props.control.props.onChange({}, true);
  return { scheduler, Page, calls, pushes, click, check, removed: () => removed,
    setRead: fn => { read = fn; }, setWrite: fn => { write = fn; },
    changeScope: value => { props = { ...props, ...value }; }, logout: () => { user = null; } };
}

for (const native of [false, true]) {
  const label = native ? 'Expo' : 'Vite';
  test(`${label}: confirmed-booking navigation uses the reviewed pharmacy and worker without removing membership`, async () => {
    const h = harness(native);
    h.changeScope({ membershipId: 10, pharmacyId: 43 });
    h.setRead(() => Promise.resolve({ ...impact(43, 10), worker_id: 29,
      confirmed_bookings: [{ shift_id: 8, date: '2030-01-02' }] }));
    const nodes = await h.scheduler.settle(h.Page);
    const button = nodes.find(node => node.type === 'Button' && text(node).startsWith('Review confirmed'));
    assert.ok(button);
    assert.equal(button.props.disabled, false);
    h.click(button);
    assert.deepEqual(h.pushes, [native
      ? '/booking-cancellations?pharmacy_id=43&worker_id=29'
      : '/dashboard/booking-cancellations?pharmacy_id=43&worker_id=29']);
    assert.equal(h.calls.filter(row => ['DELETE', 'POST'].includes(row.method)).length, 0);
    assert.equal(h.removed(), 0);
  });

  test(`${label}: actual review and shared DELETE require an explicit current decision and suppress double tap`, async () => {
    const h = harness(native), save = deferred();
    h.setWrite(() => save.promise);
    let nodes = await h.scheduler.settle(h.Page);
    let button = nodes.find(node => node.type === 'Button' && text(node) === 'Remove and keep reviewed work');
    assert.equal(button.props.disabled, true);
    h.click(button);
    assert.equal(h.calls.filter(row => row.method === 'DELETE').length, 0);
    h.check(nodes); nodes = await h.scheduler.settle(h.Page);
    button = nodes.find(node => node.type === 'Button' && text(node) === 'Remove and keep reviewed work');
    assert.equal(button.props.disabled, false);
    h.click(button); h.click(button);
    assert.equal(h.calls.filter(row => row.method === 'DELETE').length, 1);
    assert.equal(h.calls.at(-1).path, '/memberships/9/?confirmed_bookings=keep&removal_review=review-42');
    save.resolve(); await h.scheduler.settle(h.Page);
    assert.equal(h.removed(), 1);
  });

  test(`${label}: failed/stale removal requires fresh review and a new explicit keep choice`, async () => {
    const h = harness(native);
    h.setWrite(() => Promise.reject(new Error('The work changed. Review again.')));
    let nodes = await h.scheduler.settle(h.Page); h.check(nodes); nodes = await h.scheduler.settle(h.Page);
    h.click(nodes.find(node => node.type === 'Button' && text(node) === 'Remove and keep reviewed work'));
    nodes = await h.scheduler.settle(h.Page);
    assert.equal(h.removed(), 0);
    const retry = nodes.find(node => node.type === 'Button' && text(node) === 'Retry review')
      || nodes.find(node => node.type === 'Alert')?.props.action;
    assert.ok(retry); h.click(retry); nodes = await h.scheduler.settle(h.Page);
    assert.equal(nodes.find(node => node.type === 'Button' && text(node) === 'Remove and keep reviewed work').props.disabled, true);
  });

  test(`${label}: a late old pharmacy or logged-out response cannot supply the current removal review`, async () => {
    const h = harness(native), old = deferred();
    h.setRead(() => old.promise);
    h.scheduler.render(h.Page); await h.scheduler.flush();
    h.changeScope({ membershipId: 10, pharmacyId: 43 });
    h.setRead(() => Promise.resolve(impact(43, 10)));
    await h.scheduler.settle(h.Page);
    old.resolve(impact(42, 9)); let nodes = await h.scheduler.settle(h.Page);
    h.check(nodes); nodes = await h.scheduler.settle(h.Page);
    const oldButton = nodes.find(node => node.type === 'Button' && text(node) === 'Remove and keep reviewed work');
    h.logout(); await h.scheduler.settle(h.Page);
    h.click(oldButton); await h.scheduler.flush();
    assert.equal(h.calls.filter(row => row.method === 'DELETE').length, 0);
    assert.equal(h.removed(), 0);
  });

  test(`${label}: open-cover choice uses the existing canonical command and clears the removal decision`, async () => {
    const h = harness(native);
    let nodes = await h.scheduler.settle(h.Page); h.check(nodes);
    h.click(nodes.find(node => node.type === 'Button' && text(node) === 'Review open cover'));
    nodes = await h.scheduler.settle(h.Page);
    if (native) nodes.find(node => node.type === 'RadioGroup').props.onValueChange('FULL_PART_TIME');
    else nodes.find(node => node.type === 'Select').props.onChange({ target: { value: 'FULL_PART_TIME' } });
    nodes = await h.scheduler.settle(h.Page);
    h.click(nodes.find(node => node.type === 'Button' && text(node) === 'Open cover'));
    nodes = await h.scheduler.settle(h.Page);
    const command = h.calls.find(row => row.method === 'POST');
    assert.equal(command.path, '/attendance/roster/manager/open-cover/');
    assert.deepEqual(JSON.parse(command.body), { assignment_id: 77, expected_start_at: impact().assignments[0].start_at,
      expected_end_at: impact().assignments[0].end_at, visibility: 'FULL_PART_TIME' });
    assert.equal(h.calls.filter(row => row.method === 'DELETE').length, 0);
    assert.equal(nodes.find(node => node.type === 'Button' && text(node) === 'Remove and keep reviewed work').props.disabled, true);
  });
}

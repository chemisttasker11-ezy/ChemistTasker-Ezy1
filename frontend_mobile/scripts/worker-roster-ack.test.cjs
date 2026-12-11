const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => readFileSync(path.join(root, file), 'utf8');

test('worker roster shows server-published shifts and acknowledges each period through shared-core', () => {
  const screen = read('app/attendance/published-roster.tsx');
  const entry = read('features/parity/attendance.tsx');
  assert.match(screen, /rosterV2\.getWorkerRoster\(\{\}\)/);
  assert.match(screen, /rosterV2\.acknowledge\(\{ period_id: periodId/);
  // D144: the acknowledged filter moved to the shared predicate (truth table in parity-p2-roster.test.cjs).
  assert.match(screen, /isPendingPublishedRoster\(shift\)/);
  assert.match(read('features/parity/PublishedRosterNotice.tsx'), /!shift\.is_acknowledged/);
  assert.match(screen, /showAction && period != null/);
  assert.match(entry, /\/attendance\/published-roster/);
});

test('a published roster offers optional proof of sight, not a second shift confirmation', async () => {
  const { createHookScheduler, load, jsx } = require('./m4-notification-harness.cjs');
  const hooks = createHookScheduler(), routes = [];
  const { PublishedRosterNotice } = load('features/parity/PublishedRosterNotice.tsx', {
    react: hooks.react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'expo-router': {
      useFocusEffect: effect => hooks.react.useEffect(effect, [effect]),
      useRouter: () => ({ push: route => routes.push(route) }),
    },
    'react-native-paper': { Button: 'Button' },
    '@chemisttasker/shared-core': { rosterV2: { getWorkerRoster: async () => ({
      shifts: [{ period_id: 14, can_acknowledge: true, is_acknowledged: false }],
    }) } },
    './ParityUI': { InfoNote: 'InfoNote' },
  });
  const rows = await hooks.settle(PublishedRosterNotice);
  const notice = rows.find(row => row.type === 'InfoNote');
  assert.equal(notice.props.title, 'Roster ready to review');
  assert.match(notice.props.children, /optional/);
  const review = rows.find(row => row.type === 'Button');
  assert.equal(review.props.accessibilityLabel, 'Review published roster');
  review.props.onPress();
  assert.deepEqual(routes, ['/attendance/published-roster']);
  assert.match(read('app/attendance/published-roster.tsx'), /It does not confirm or change your shifts/);
  hooks.unmount();
});

const { createHookScheduler, deferred, load, jsx } = require('./m4-notification-harness.cjs');
const publishedAt = '2026-12-01T12:45:02.985432+00:00';
const republishedAt = '2026-12-01T12:45:02.985433+00:00';
const shift = (fields = {}) => ({ assignment_id: 6, period_id: 14, pharmacy_id: 41, pharmacy_name: 'Synthetic Pharmacy',
  slot_date: '2026-12-04', start_time: '09:00:00', end_time: '16:00:00', role: 'PHARMACIST', is_acknowledged: false,
  can_acknowledge: true, published_at: publishedAt, ...fields });
const response = (rows, worker = 9) => ({ worker_id: worker, total_shifts: rows.length, shifts: rows });
const renderedText = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(renderedText).join(' ') : node && typeof node === 'object' ? renderedText(node.props?.children) : '';
const controls = (rows, label) => rows.filter(node => node.type === 'Button' && renderedText(node) === label);
const screenHas = (rows, value) => rows.some(node => renderedText(node).includes(value));
const content = (rows, kind) => rows.find(node => node.type === 'ContentState' && node.props.kind === kind);
const mark = 'Mark this week as seen';

function mountedScreen() {
  const hooks = createHookScheduler();
  let account = { id: 9 }, generation = 1;
  const reads = [], writes = [], exits = [];
  const rosterV2 = {
    getWorkerRoster(query) { const next = { query, ...deferred() }; reads.push(next); return next.promise; },
    acknowledge(body) { const next = { body, ...deferred() }; writes.push(next); return next.promise; },
  };
  const imports = {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'expo-router': { useFocusEffect: hooks.useFocusEffect, useRouter: () => ({}) },
    'react-native-paper': { Button: 'Button', Card: { Content: 'Card.Content' }, Chip: 'Chip', Text: 'Text' },
    'react-native': { ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: style => style } },
    '@chemisttasker/shared-core': { rosterV2 },
    '@/context/AuthContext': { useAuth: () => ({ user: account }) },
    '@/utils/authSession': { getSessionGeneration: () => generation },
    '@/components/RootPageHeader': { RootPageHeader: () => null, useRootBackAction: options => ({ handleBack: () => exits.push(options) }) },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyName: null }) },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    '@/components/ui/ContentState': { ContentState: 'ContentState' },
    '@/constants/tokens': { colors: { status: { green: {}, amber: {} } }, radius: {}, space: {}, touch: {} },
  };
  const note = load('features/parity/PublishedRosterNotice.tsx', { ...imports, './ParityUI': { InfoNote: 'InfoNote' } });
  const Screen = load('app/attendance/published-roster.tsx', { ...imports, '@/features/parity/PublishedRosterNotice': note }).default;
  hooks.focus();
  return { reads, writes, exits, render: () => hooks.settle(Screen),
    blur: hooks.blur, focus: hooks.focus, unmount: hooks.unmount,
    renew: () => { ++generation; }, changeAccount: id => { account = { id }; ++generation; } };
}
async function withInitial(h, rows) {
  await h.render();
  assert.equal(h.reads.length, 1);
  h.reads[0].resolve(response(rows));
  return h.render();
}

test('invalid or wrong-account reads are not empty success, never show rows and can safely recover', async () => {
  const failures = [null, { shifts: [] }, response([shift()], 44),
    response([null]), response([shift({ pharmacy_name: { invalid: true } })])];
  for (const payload of failures) {
    const h = mountedScreen();
    await h.render();
    h.reads[0].resolve(payload);
    const failed = await h.render();
    assert.ok(content(failed, 'error'), JSON.stringify(payload));
    assert.equal(content(failed, 'empty'), undefined);
    assert.equal(screenHas(failed, 'Synthetic Pharmacy'), false);
    assert.equal(controls(failed, mark).length, 0);
    content(failed, 'error').props.onAction();
    h.reads[1].resolve(response([]));
    assert.ok(content(await h.render(), 'empty'));
    assert.equal(h.writes.length, 0);
  }
});

test('same-tick acknowledgement posts the exact viewed publication once and validates current proof', async () => {
  const h = mountedScreen();
  const current = await withInitial(h, [shift(), shift({ assignment_id: 7, slot_date: '2026-12-05' })]);
  assert.equal(controls(current, mark).length, 1);
  assert.match(current.map(renderedText).join(' '), /optional.*does not confirm or change your shifts/);
  const press = controls(current, mark)[0].props.onPress;
  press(); press();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].body.period_id, 14);
  assert.equal(h.writes[0].body.published_at, publishedAt);
  h.writes[0].resolve({ status: 'ACKNOWLEDGED', period_id: 14 });
  await h.render();
  h.reads[1].resolve(response([shift({ is_acknowledged: true })]));
  const saved = await h.render();
  assert.equal(controls(saved, mark).length, 0);
  assert.equal(screenHas(saved, 'Your manager can now see'), true);
});

test('stale 409 reloads without acknowledging a new publication until a new tap', async () => {
  const h = mountedScreen();
  const current = await withInitial(h, [shift()]);
  controls(current, mark)[0].props.onPress();
  h.writes[0].reject(Object.assign(Error('synthetic private error'), { status: 409 }));
  await h.render();
  assert.equal(h.reads.length, 2);
  h.reads[1].resolve(response([shift({ published_at: republishedAt })]));
  const refreshed = await h.render();
  assert.equal(screenHas(refreshed, 'Your manager can now see'), false);
  assert.equal(screenHas(refreshed, 'The roster changed'), true);
  assert.equal(screenHas(refreshed, 'synthetic private error'), false);
  assert.equal(h.writes.length, 1);
  controls(refreshed, mark)[0].props.onPress();
  assert.equal(h.writes[1].body.published_at, republishedAt);
});

test('held callbacks and late acknowledgements do not adopt new focus, account or loaded site/week', async () => {
  for (const change of ['focus', 'session', 'site/week']) {
    const h = mountedScreen();
    const initial = await withInitial(h, [shift()]);
    const press = controls(initial, mark)[0].props.onPress;
    if (change === 'focus') { h.blur(); h.focus(); }
    if (change === 'session') h.renew();
    if (change === 'site/week') controls(initial, 'Refresh roster')[0].props.onPress();
    press();
    assert.equal(h.writes.length, 0, change);
  }
  for (const late of ['success', 'stale']) {
    const h = mountedScreen();
    const initial = await withInitial(h, [shift()]);
    controls(initial, mark)[0].props.onPress();
    h.blur(); h.changeAccount(11); await h.render(); h.focus(); await h.render();
    h.reads[1].resolve(response([shift({ pharmacy_name: 'New scoped roster', pharmacy_id: 52, period_id: 21 })], 11));
    if (late === 'success') h.writes[0].resolve({ status: 'ACKNOWLEDGED', period_id: 14 });
    else h.writes[0].reject(Object.assign(Error('synthetic private error'), { status: 409 }));
    const next = await h.render();
    assert.equal(h.reads.length, 2, late);
    assert.equal(screenHas(next, 'Your manager can now see'), false, late);
    assert.equal(screenHas(next, 'The roster changed'), false, late);
    assert.equal(screenHas(next, 'New scoped roster'), true, late);
  }
});

test('missing publication is safe browse-only, a conflicting period is never actionable, and ack denial clears private rows', async () => {
  const older = mountedScreen();
  const browse = await withInitial(older, [shift({ published_at: undefined })]);
  assert.ok(screenHas(browse, 'Synthetic Pharmacy'));
  assert.equal(controls(browse, mark).length, 0);

  const affected = mountedScreen();
  const inconsistent = await withInitial(affected, [
    shift(), shift({ assignment_id: 13, pharmacy_id: 55, slot_date: '2026-12-11', published_at: republishedAt }),
  ]);
  assert.ok(content(inconsistent, 'error'));
  assert.equal(controls(inconsistent, mark).length, 0);

  const h = mountedScreen();
  const initial = await withInitial(h, [shift()]);
  controls(initial, mark)[0].props.onPress();
  h.writes[0].reject(Object.assign(Error('synthetic private error'), { status: 403 }));
  const denied = await h.render();
  assert.ok(content(denied, 'error'));
  assert.equal(screenHas(denied, 'Synthetic Pharmacy'), false);
  assert.doesNotMatch(content(denied, 'error').props.description, /synthetic private error/);
  assert.equal(controls(denied, mark).length, 0);
});

test('a malformed success or interrupted acknowledgement never looks successful and requires a fresh read', async () => {
  for (const failure of ['wrong period', 'transport']) {
    const h = mountedScreen();
    const initial = await withInitial(h, [shift()]);
    const press = controls(initial, mark)[0].props.onPress;
    press();
    if (failure === 'wrong period') h.writes[0].resolve({ status: 'ACKNOWLEDGED', period_id: 99 });
    else h.writes[0].reject(Error('synthetic private failure'));
    const failed = await h.render();
    assert.equal(screenHas(failed, 'Your manager can now see'), false);
    assert.ok(content(failed, 'error'));
    assert.doesNotMatch(content(failed, 'error').props.description, /synthetic private failure/);
    assert.equal(controls(failed, mark).length, 0);
    press();
    assert.equal(h.writes.length, 1);
    content(failed, 'error').props.onAction();
    h.reads[1].resolve(response([shift()]));
    assert.equal(controls(await h.render(), mark).length, 1);
  }
});

test('a previous-account GET never replaces the current signed-in roster', async () => {
  const h = mountedScreen();
  await h.render();
  h.changeAccount(11);
  await h.render();
  h.reads[1].resolve(response([shift({ pharmacy_name: 'Current pharmacy' })], 11));
  h.reads[0].resolve(response([shift({ pharmacy_name: 'Earlier private pharmacy' })], 9));
  const current = await h.render();
  assert.ok(screenHas(current, 'Current pharmacy'));
  assert.equal(screenHas(current, 'Earlier private pharmacy'), false);
  assert.equal(h.writes.length, 0);
});


test('denied roster reads offer only guarded exit and never expose the previous publication', async () => {
  for (const [status, afterConfirmed] of [[401, false], [403, true], [404, false]]) {
    const h = mountedScreen();
    if (afterConfirmed) {
      const rows = await withInitial(h, [shift()]);
      assert.equal(controls(rows, mark).length, 1);
      controls(rows, 'Refresh roster')[0].props.onPress();
    } else await h.render();
    h.reads.at(-1).reject({ response: { status, data: { detail: 'private pharmacy message' } } });
    const failed = await h.render();
    const notice = content(failed, 'error');
    assert.equal(notice.props.title, 'Published roster unavailable');
    assert.equal(notice.props.actionLabel, 'Leave published shifts');
    assert.doesNotMatch(notice.props.description, /private pharmacy message/);
    assert.equal(controls(failed, 'Refresh roster').length, 0);
    assert.equal(controls(failed, mark).length, 0);
    assert.equal(screenHas(failed, 'Synthetic Pharmacy'), false);
    assert.equal(content(failed, 'empty'), undefined);
    notice.props.onAction();
    assert.equal(h.exits.length, 1);
    assert.equal(h.exits[0].active, false);
    assert.equal(h.reads.length, afterConfirmed ? 2 : 1);
    assert.equal(h.writes.length, 0);
  }
});

test('one recoverable read action fetches the same worker roster and shows current server weeks', async () => {
  const h = mountedScreen();
  await h.render();
  h.reads[0].reject({ status: 503 });
  const failed = await h.render();
  const notice = content(failed, 'error');
  assert.equal(notice.props.title, 'Couldn’t load published shifts');
  assert.equal(notice.props.actionLabel, 'Try again');
  assert.equal(controls(failed, 'Refresh roster').length, 0);
  assert.equal(content(failed, 'empty'), undefined);
  notice.props.onAction();
  assert.equal(JSON.stringify(h.reads.map(attempt => attempt.query)), '[{},{}]');
  h.reads[1].resolve(response([shift({ slot_date: '2026-12-11', period_id: 21,
    published_at: republishedAt, pharmacy_name: 'Current pharmacy', pharmacy_id: 72 })]));
  const recovered = await h.render();
  assert.ok(screenHas(recovered, 'Current pharmacy'));
  assert.ok(screenHas(recovered, '2026-12-11'));
  assert.equal(screenHas(recovered, 'Synthetic Pharmacy'), false);
  assert.equal(controls(recovered, mark).length, 1);
  assert.equal(h.writes.length, 0);
  assert.deepEqual(h.exits, []);
});

test('confirmed empty roster exposes one read-only refresh and no acknowledgement', async () => {
  const h = mountedScreen();
  const empty = await withInitial(h, []);
  const notice = content(empty, 'empty');
  assert.equal(notice.props.actionLabel, 'Refresh roster');
  assert.equal(controls(empty, 'Refresh roster').length, 0);
  assert.equal(controls(empty, mark).length, 0);
  notice.props.onAction();
  assert.equal(JSON.stringify(h.reads.map(read => read.query)), '[{},{}]');
  assert.equal(h.writes.length, 0);
});

test('a successful receipt not yet confirmed by the roster keeps shifts visible and pauses acknowledgement', async () => {
  for (const settlement of ['verified', 'republished']) {
    const h = mountedScreen();
    const initial = await withInitial(h, [shift()]);
    const initialAcknowledgement = controls(initial, mark)[0].props.onPress;
    initialAcknowledgement();
    h.writes[0].resolve({ status: 'ACKNOWLEDGED', period_id: 14 });
    await h.render();
    h.reads[1].resolve(response([shift()]));
    for (const attempt of [2, 3]) {
      const paused = await h.render();
      assert.ok(screenHas(paused, 'Synthetic Pharmacy'));
      assert.equal(controls(paused, mark).length, 0);
      assert.equal(controls(paused, 'Refresh roster').length, 0);
      assert.equal(screenHas(paused, 'Your manager can now see'), false);
      const check = content(paused, 'error');
      assert.equal(check.props.actionLabel, 'Check roster status');
      initialAcknowledgement();
      check.props.onAction();
      assert.equal(h.reads.length, attempt + 1);
      assert.equal(JSON.stringify(h.reads[attempt].query), '{}');
      assert.equal(h.writes.length, 1);
      const observedRow = attempt === 2 ? shift() : settlement === 'verified'
        ? shift({ is_acknowledged: true }) : shift({ published_at: republishedAt });
      h.reads[attempt].resolve(response([observedRow]));
    }
    const settled = await h.render();
    assert.equal(content(settled, 'error'), undefined);
    assert.equal(screenHas(settled, 'Your manager can now see'), settlement === 'verified');
    assert.equal(screenHas(settled, 'The roster changed'), settlement === 'republished');
    assert.equal(controls(settled, mark).length, settlement === 'republished' ? 1 : 0);
    assert.equal(h.writes.length, 1);
  }
});

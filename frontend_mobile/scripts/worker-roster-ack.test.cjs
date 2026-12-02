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

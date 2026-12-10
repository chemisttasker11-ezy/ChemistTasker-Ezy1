const test = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx } = require('./m4-notification-harness.cjs');

const longName = 'Amelia Carmen Nguyen de la Cruz-Williams';
const date = 'Covering Sun 6 Dec, 9am-4pm';
const pharmacy = 'Harbourview Community Pharmacy and Wellness Centre';
const photo = 'local-portrait-fixture';
const flatten = value => Object.assign({}, ...[value].flat(Infinity).filter(Boolean));

function render({ wrapDetails, width = 390, fontScale = 1 } = {}) {
  const common = {
    react: { Fragment: 'Fragment' },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': {
      Platform: { OS: 'ios' }, StyleSheet: { create: value => value, hairlineWidth: 1 },
      useWindowDimensions: () => ({ width, fontScale }), View: 'View', Text: 'Text',
    },
  };
  const tokens = load('constants/tokens.ts', common);
  const { PersonRow } = load('roles/shared/dashboard/ManagerHome.tsx', {
    ...common,
    'lucide-react-native': { ChevronRight: 'ChevronRight' },
    '@chemisttasker/shared-core': {},
    '@/components/ui': { ScalePressable: 'Pressable', InitialsAvatar: 'Avatar' },
    '@/constants/tokens': tokens,
    './managerHomeLogic': {},
  });
  const calls = [];
  const row = PersonRow({ name: longName, detail: date, meta: pharmacy, photoUrl: photo, wrapDetails, onPress: () => calls.push('shift') });
  const [rowStart, rowRemainder, externalMeta] = row.props.children.props.children;
  return { row, rowStart, rowRemainder, externalMeta, calls };
}

test('existing person rows retain their title/date cap, trailing pharmacy and spoken label', () => {
  const { row, rowStart, rowRemainder, externalMeta, calls } = render({ width: 320, fontScale: 1.8 });
  assert.equal(flatten(row.props.style).flexDirection, 'row');
  assert.equal(rowStart.props.photoUrl, photo);
  assert.equal(rowRemainder.props.children[0].props.numberOfLines, 1);
  assert.equal(rowRemainder.props.children[1].props.numberOfLines, 1);
  assert.equal(externalMeta.props.children, pharmacy);
  assert.equal(externalMeta.props.numberOfLines, 1);
  assert.equal(row.props.accessibilityLabel, [longName, date, pharmacy].join(', '));
  row.props.onPress();
  assert.deepEqual(calls, ['shift']);
});

test('Owner rows wrap at standard sizes without altering photo, facts or shift action', () => {
  const { row, rowStart, rowRemainder, externalMeta } = render({ wrapDetails: true });
  assert.equal(flatten(row.props.style).flexDirection, 'row');
  assert.equal(rowStart.props.photoUrl, photo);
  assert.equal(externalMeta, null);
  assert.deepEqual(Array.from(rowRemainder.props.children, text => text.props.children), [longName, date, pharmacy]);
  assert.ok(rowRemainder.props.children.every(text => text.props.numberOfLines == null));
});

for (const dims of [{ width: 320 }, { width: 430, fontScale: 1.6 }]) {
  test(`Owner row gives shift time and site full width at ${dims.width}px/${dims.fontScale ?? 1} type`, () => {
    const { row, rowStart, rowRemainder, calls } = render({ ...dims, wrapDetails: true });
    assert.equal(flatten(row.props.style).flexDirection, 'column');
    assert.equal(rowStart.props.children[0].props.photoUrl, photo);
    assert.equal(rowStart.props.children[1].props.children, longName);
    assert.equal(rowStart.props.children[1].props.numberOfLines, undefined);
    assert.deepEqual(Array.from(rowRemainder.props.children, text => text.props.children), [date, pharmacy]);
    assert.ok(rowRemainder.props.children.every(text => text.props.numberOfLines == null));
    assert.equal(row.props.accessibilityLabel, [longName, date, pharmacy].join(', '));
    row.props.onPress();
    assert.deepEqual(calls, ['shift']);
  });
}

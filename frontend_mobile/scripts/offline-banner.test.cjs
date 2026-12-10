const test = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx } = require('./m4-notification-harness.cjs');

function harness({ top = 59, connected = false, drafts = [], error = null } = {}) {
  const state = { top, connected, drafts, error, routes: [] };
  const Banner = load('components/OfflineBanner.tsx', {
    react: {},
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { View: 'View', StyleSheet: { create: value => value } },
    'react-native-paper': { Button: 'Button', Icon: 'Icon', Text: 'Text' },
    '@/constants/tokens': require('./tokens-fixture.cjs'),
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: state.top, bottom: 34, left: 0, right: 0 }) },
    '@react-native-community/netinfo': { useNetInfo: () => ({ isConnected: state.connected, isInternetReachable: state.connected }) },
    'expo-router': { router: { push: route => state.routes.push(route) } },
    '../features/nextShift/useOfflineActions': { useOfflineActions: () => ({ drafts: state.drafts, error: state.error }) },
  }).default;
  return { state, render: Banner };
}

const styleOf = node => Object.assign({}, ...[node.props.style].flat());
const topPadding = node => styleOf(node).paddingTop ?? styleOf(node).paddingVertical;
const bottomPadding = node => styleOf(node).paddingBottom ?? styleOf(node).paddingVertical;
const child = (node, type) => node.props.children.find(item => item?.type === type);

test('offline notice clears the device top inset without applying bottom or side insets', () => {
  const h = harness();
  const banner = h.render();
  assert.equal(topPadding(banner), 69);
  assert.equal(bottomPadding(banner), 10);
  assert.equal(styleOf(banner).paddingHorizontal, 12);
  assert.equal(banner.props.accessibilityRole, 'alert');
  assert.equal(child(banner, 'Icon').props.source, 'wifi-off');
  assert.equal(child(banner, 'Text').props.children, 'You are offline. Saved drafts will sync when your connection returns.');
  assert.equal(child(banner, 'Button'), undefined);
});

test('zero and changed safe insets preserve the original content padding', () => {
  const h = harness({ top: 0 });
  assert.equal(topPadding(h.render()), 10);
  h.state.top = 24;
  assert.equal(topPadding(h.render()), 34);
  h.state.top = 0;
  assert.equal(topPadding(h.render()), 10);
});

test('online saved-change and error notices keep the Review route and alert behavior', () => {
  const h = harness({ top: 44, connected: true, drafts: [{ id: 'synthetic-draft' }] });
  let banner = h.render();
  assert.equal(topPadding(banner), 54);
  assert.equal(child(banner, 'Icon').props.source, 'cloud-upload-outline');
  assert.equal(child(banner, 'Text').props.children, '1 saved changes on this phone.');
  child(banner, 'Button').props.onPress();
  assert.deepEqual(h.state.routes, ['/offline-changes']);
  h.state.drafts = [];
  h.state.error = 'Saved changes need review.';
  banner = h.render();
  assert.equal(banner.props.accessibilityRole, 'alert');
  assert.equal(child(banner, 'Text').props.children, h.state.error);
  child(banner, 'Button').props.onPress();
  assert.deepEqual(h.state.routes, ['/offline-changes', '/offline-changes']);
});

test('a healthy connection with no saved work renders no notice or safe-area spacer', () => {
  const h = harness({ top: 59, connected: true });
  assert.equal(h.render(), null);
});

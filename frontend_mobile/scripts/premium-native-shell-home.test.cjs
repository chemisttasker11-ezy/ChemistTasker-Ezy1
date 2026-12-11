const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, load, jsx } = require('./m4-notification-harness.cjs');

const flatten = (...styles) => Object.assign({}, ...styles.flat(Infinity).filter(Boolean));

function fixture({ width = 390, fontScale = 1, os = 'ios', ...safeArea } = {}) {
  const engine = createHookScheduler();
  const insets = { top: 0, bottom: 34, left: 0, right: 0, ...safeArea };
  const dimensions = { width, fontScale };
  const common = {
    react: { ...engine.react, createContext: value => ({ value }) },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': {
      Platform: { OS: os },
      StyleSheet: { create: style => style, hairlineWidth: 1 },
      useWindowDimensions: () => dimensions,
      Text: 'Text', View: 'View', ScrollView: 'ScrollView', RefreshControl: 'RefreshControl',
    },
  };
  const design = load('constants/tokens.ts', common);
  const ui = { ScalePressable: 'Pressable', CountBadge: 'CountBadge', Pill: 'Pill', IconTile: 'IconTile' };
  const destinationSpots = load('components/ui/destinationSpots.generated.ts', common);
  const DestinationSpot = load('components/ui/DestinationSpot.tsx', {
    ...common,
    'react-native-svg': { default: 'Svg', G: 'G', Path: 'Path', Rect: 'Rect', Circle: 'Circle' },
    '@/constants/tokens': design,
    './destinationSpots.generated': destinationSpots,
  });
  const ShellTabBar = load('components/shell/ShellTabBar.tsx', {
    ...common,
    'react-native-safe-area-context': { useSafeAreaInsets: () => insets },
    '@/components/ui': ui,
    '@/components/ui/DestinationSpot': DestinationSpot,
    '@/constants/tokens': design,
    './ShellContext': load('components/shell/ShellContext.tsx', common),
  }).ShellTabBar;
  const ItemRow = load('roles/shared/dashboard/ManagerHome.tsx', {
    ...common,
    'lucide-react-native': { ChevronRight: 'ChevronRight' },
    '@chemisttasker/shared-core': {},
    '@/components/ui': ui,
    '@/constants/tokens': design,
    './managerHomeLogic': {},
  }).ItemRow;
  const render = (Component, props) => engine.settle(() => jsx(Component, props));
  return { design, dimensions, insets, render, ShellTabBar, ItemRow };
}

const tabs = [
  ['dashboard', 'Home'], ['shifts/index', 'Shifts'], ['pharmacies/index', 'Pharmacies'],
  ['chat', 'Chat'], ['more', 'More'],
].map(([name, label], i) => ({
  name, label, accessibilityLabel: `${label} tab`, hero: i === 2, icon: 'Icon',
}));

for (const scenario of [
  { name: 'compact phone', width: 320, fontScale: 1, raised: false },
  { name: 'wide phone with large type', width: 430, fontScale: 1.8, raised: false, os: 'android' },
  { name: 'phone with standard type', width: 390, fontScale: 1, raised: true },
  { name: 'tablet with side safe areas', width: 834, fontScale: 1, left: 12, right: 20, raised: true },
]) {
  test(`shell: ${scenario.name} keeps five labels and safe touch geometry`, async () => {
    const h = fixture(scenario);
    const nodes = await h.render(h.ShellTabBar, { tabs, currentName: 'shifts/41', onNavigate() {} });
    const bar = nodes.find(n => n.props.accessibilityRole === 'tablist');
    assert.equal(bar.props.style.marginTop < 0, scenario.raised);
    const surface = flatten(bar.props.children[0].props.style);
    assert.equal(surface.backgroundColor, h.design.tokens.light.surfaceBg);
    const safe = bar.props.children[1];
    assert.equal(safe.props.style.paddingBottom, 34);
    assert.equal(safe.props.style.paddingLeft, scenario.left ?? 0);
    assert.equal(safe.props.style.paddingRight, scenario.right ?? 0);
    const row = safe.props.children;
    assert.equal(flatten(row.props.style).maxWidth, 640);
    assert.equal(flatten(row.props.style).height, undefined, 'row can grow without clipping a wrapped label');
    const items = nodes.filter(n => n.props.accessibilityRole === 'tab');
    assert.deepEqual(items.map(t => t.props.accessibilityLabel), tabs.map(t => t.accessibilityLabel));
    assert.equal(items.filter(t => t.props.accessibilityState.selected).length, 1);
    assert.equal(items[1].props.accessibilityState.selected, true);
    assert.ok(items.every(t => t.props['aria-selected'] === t.props.accessibilityState.selected));
    assert.equal(items[2].props.haptic, scenario.raised ? 'medium' : 'selection');
    const spots = nodes.filter(n => n.props.viewBox === '0 0 24 24');
    assert.equal(spots.length, 4, 'home, shifts, pharmacies and chat have art, More keeps its icon');
    assert.ok(spots.every(spot => spot.props.accessible === false));
    assert.equal(spots[2].props.width, scenario.raised ? 26 : 22);
    if (!scenario.raised) assert.ok(flatten(items[2].props.style).flexGrow > flatten(items[0].props.style).flexGrow);
    for (const tab of items) {
      assert.equal(flatten(tab.props.style).minHeight, scenario.os === 'android' ? 48 : 44);
      const label = tab.props.children[1];
      assert.equal(label.props.numberOfLines, undefined);
      assert.equal(label.props.maxFontSizeMultiplier, undefined);
      assert.equal(flatten(label.props.style).textAlign, 'center');
    }
  });
}

test('shell: capability-reduced tabs do not fabricate a hero, and navigations retain selected and guarded handling', async () => {
  const h = fixture({ width: 834 });
  const actionLog = [];
  const guarded = { ...tabs[2], onPress: () => actionLog.push('guarded: pharmacies') };
  const visible = [tabs[0], guarded, tabs[3], tabs[4]];
  const props = { tabs: visible, currentName: 'profile/edit', onNavigate: tab => actionLog.push(tab.name) };
  const nodes = await h.render(h.ShellTabBar, props);
  const items = nodes.filter(n => n.props.accessibilityRole === 'tab');
  assert.equal(items.length, 4);
  assert.equal(items[1].props.haptic, 'selection');
  assert.equal(items[3].props.accessibilityState.selected, true);
  items[1].props.onPress();
  items[2].props.onPress();
  assert.deepEqual(actionLog, ['guarded: pharmacies', 'chat']);
  const focused = await h.render(h.ShellTabBar, { ...props, currentName: 'chat' });
  focused.find(n => n.props.accessibilityLabel === 'Chat tab').props.onPress();
  assert.equal(actionLog.length, 2, 'tapping the focused root does not push a duplicate');
});

for (const s of [
  { width: 320, fontScale: 1, stacked: true },
  { width: 430, fontScale: 1.8, stacked: true },
  { width: 834, fontScale: 1, stacked: false },
]) {
  test(`Home: ${s.width}dp at ${s.fontScale}x preserves date and status without affecting navigation`, async () => {
    const h = fixture(s);
    const calls = [];
    const label = 'North Broadwater Community Pharmacy';
    const detail = 'Mon 14 December, 11:00 am – 5:30 pm, Pharmacist in charge';
    const nodes = await h.render(h.ItemRow, {
      label, detail, tone: 'blue', count: 2, pill: { label: 'Booked', tone: 'green' }, onPress: () => calls.push('shift'),
    });
    const button = nodes.find(n => n.type === 'Pressable');
    assert.equal(button.props.accessibilityLabel, `${label}, ${detail}, 2, Booked`);
    const [, copy, trailing] = button.props.children;
    const [titleNode, detailNode, below] = copy.props.children;
    assert.equal(titleNode.props.children, label);
    assert.equal(detailNode.props.children, detail);
    assert.equal(titleNode.props.numberOfLines, undefined);
    assert.equal(detailNode.props.numberOfLines, undefined);
    assert.equal(Boolean(below), s.stacked);
    assert.equal(Boolean(trailing), !s.stacked);
    assert.equal((below || trailing).props.children[1].props.label, 'Booked');
    button.props.onPress();
    assert.deepEqual(calls, ['shift']);
  });
}

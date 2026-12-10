const test = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx } = require('./m4-notification-harness.cjs');

const flatten = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

function fixture(os, fontScale) {
  const common = {
    react: {},
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': {
      Platform: { OS: os },
      StyleSheet: { create: value => value },
      useWindowDimensions: () => ({ width: 320, fontScale }),
      Text: 'Text',
      View: 'View',
    },
  };
  const tokens = load('constants/tokens.ts', common);
  return load('components/ui/SectionCard.tsx', {
    ...common,
    'lucide-react-native': { ArrowRight: 'ArrowRight' },
    'react-native-reanimated': {
      default: { View: 'AnimatedView' },
      useAnimatedStyle: get => get(),
      useReducedMotion: () => true,
      useSharedValue: value => ({ value }),
    },
    '@/constants/tokens': tokens,
    '@/constants/motion': {},
    './icon': { sizeIcon: () => 'Decorative icon' },
    './ScalePressable': { ScalePressable: 'ScalePressable' },
  });
}

function render(os, fontScale, wrapHeaderAction) {
  const { SectionCard, ViewAllLink } = fixture(os, fontScale);
  const calls = [];
  const action = ViewAllLink({ children: 'My leave', onPress: () => calls.push('/my-leave') });
  const card = SectionCard({ title: 'Requests', icon: 'Decorative icon', action, flush: true, wrapHeaderAction });
  const [header] = card.props.children;
  const [heading, actionSlot] = header.props.children;
  const title = heading.props.children[0].props.children[1];
  return {
    header: flatten(header.props.style),
    heading: flatten(heading.props.style),
    title,
    action: actionSlot.props.children,
    calls,
  };
}

test('plain SectionCard consumers keep their existing layout and reading order', () => {
  const normal = render('ios', 1, undefined);
  const enlarged = render('ios', 1.6, undefined);
  assert.equal(normal.header.flexWrap, undefined);
  assert.equal(normal.heading.flex, 1);
  assert.deepEqual(enlarged.header, normal.header);
  assert.deepEqual(enlarged.heading, normal.heading);
  assert.equal(normal.title.props.accessibilityRole, 'header');
  assert.equal(normal.title.props.children, 'Requests');
  assert.equal(normal.action.props.accessibilityLabel, 'My leave');
});

for (const [os, minTarget] of [['ios', 44], ['android', 48]]) {
  test(`opt-in header reserves more title room with ${os} text scaling without clipping or changing its action`, () => {
    const normal = render(os, 1, true);
    const larger = render(os, 1.6, true);
    assert.equal(normal.header.flexWrap, 'wrap');
    assert.ok(larger.heading.flexBasis > normal.heading.flexBasis);
    assert.equal(larger.title.props.accessibilityRole, 'header');
    assert.equal(larger.title.props.numberOfLines, undefined);
    assert.equal(larger.title.props.maxFontSizeMultiplier, undefined);
    assert.equal(larger.action.props.accessibilityLabel, 'My leave');
    assert.equal(flatten(larger.action.props.style).minWidth, minTarget);
    assert.equal(flatten(larger.action.props.style).minHeight, minTarget);
    larger.action.props.onPress();
    assert.deepEqual(larger.calls, ['/my-leave']);
  });
}

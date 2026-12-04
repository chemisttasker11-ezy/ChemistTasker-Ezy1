// Execute the shipped brand strip and its native route-option lifecycle.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, load, jsx } = require('./m4-notification-harness.cjs');

function harness({ platform = 'ios', focused = true, route = 'welcome' } = {}) {
  const hooks = createHookScheduler();
  const state = { focused, route, mounted: true, calls: [], options: new Map() };
  const navigations = new Map();
  const navigationFor = name => {
    if (!navigations.has(name)) navigations.set(name, {
      setOptions: options => {
        state.calls.push({ route: name, ...options });
        state.options.set(name, { ...state.options.get(name), ...options });
      },
    });
    return navigations.get(name);
  };
  const native = { Platform: { OS: platform }, StyleSheet: { create: value => value, absoluteFill: {} },
    View: 'View', Text: 'Text', TextInput: 'TextInput', ScrollView: 'ScrollView', KeyboardAvoidingView: 'KeyboardAvoidingView' };
  const tokens = load('constants/tokens.ts', { 'react-native': native });
  const { BrandStatusStrip } = load('components/AuthLayout.tsx', {
    react: { ...hooks.react, useLayoutEffect: hooks.react.useEffect },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': native,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 59 }) },
    'expo-router': { useIsFocused: () => state.focused, useNavigation: () => navigationFor(state.route) },
    'expo-status-bar': { StatusBar: 'ExpoStatusBar' },
    'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    'react-native-reanimated': {}, 'lucide-react-native': {},
    '@/components/ui': { ScalePressable: 'ScalePressable' },
    '@/components/ui/tone': load('components/ui/tone.ts', { '@/constants/tokens': tokens }),
    '@/constants/tokens': tokens, '@/constants/motion': {}, '../assets/images/official-logo.png': 'official-logo',
  });
  const Component = () => state.mounted ? jsx(BrandStatusStrip, { topRowEnd: { x: 1, y: 0 } }) : null;
  return { state, settle: () => hooks.settle(Component), unmount: hooks.unmount, replayEffects: hooks.replayEffects };
}

for (const route of ['welcome', 'login']) {
  test(`focused iOS ${route} configures its own native controller and releases the override on blur`, async () => {
    const h = harness({ route });
    let nodes = await h.settle();
    assert.equal(h.state.options.get(route)?.statusBarStyle, 'light');
    assert.deepEqual(h.state.calls, [{ route, statusBarStyle: 'light' }]);
    assert.ok(nodes.some(node => node.type === 'ExpoStatusBar' && node.props.style === 'light'));
    assert.equal(nodes.find(node => node.type === 'LinearGradient').props.style.height, 59);
    h.state.focused = false;
    nodes = await h.settle();
    assert.equal(h.state.options.get(route).statusBarStyle, undefined, 'Blur restores the containing route default.');
    assert.equal(h.state.calls.length, 2);
    assert.equal(nodes.some(node => node.type === 'ExpoStatusBar'), false);
    assert.equal(h.state.options.has('pharmacist/dashboard'), false, 'No dashboard/global option is written.');
    h.state.focused = true;
    await h.settle();
    assert.equal(h.state.options.get(route).statusBarStyle, 'light');
    h.unmount();
    assert.equal(h.state.options.get(route).statusBarStyle, undefined);
  });
}

test('unfocused iOS auth screens never acquire native status-bar authority', async () => {
  const h = harness({ focused: false });
  const nodes = await h.settle();
  assert.equal(h.state.calls.length, 0);
  assert.equal(nodes.some(node => node.type === 'ExpoStatusBar'), false);
  h.unmount();
  assert.equal(h.state.calls.length, 0);
});

test('navigation to a non-brand screen removes the native override without writing that screen', async () => {
  const h = harness({ route: 'login' });
  await h.settle();
  assert.equal(h.state.options.get('login')?.statusBarStyle, 'light');
  h.state.mounted = false;
  h.state.route = 'pharmacist/dashboard';
  await h.settle();
  assert.equal(h.state.options.get('login').statusBarStyle, undefined);
  assert.equal(h.state.options.has('pharmacist/dashboard'), false);
  assert.ok(h.state.calls.every(call => call.route === 'login'));
  h.unmount();
});

test('strict effect replay leaves only the focused auth route override and final unmount releases it', async () => {
  const h = harness();
  await h.settle();
  assert.equal(h.state.options.get('welcome')?.statusBarStyle, 'light');
  h.replayEffects();
  assert.equal(h.state.options.get('welcome').statusBarStyle, 'light');
  assert.deepEqual(h.state.calls.map(call => call.statusBarStyle), ['light', undefined, 'light']);
  h.unmount();
  assert.equal(h.state.options.get('welcome').statusBarStyle, undefined);
});

for (const platform of ['android', 'web']) {
  test(`${platform} keeps the existing focused Expo status bar without native navigation options`, async () => {
    const h = harness({ platform });
    let nodes = await h.settle();
    assert.ok(nodes.some(node => node.type === 'ExpoStatusBar' && node.props.style === 'light'));
    assert.equal(h.state.calls.length, 0);
    h.state.focused = false;
    nodes = await h.settle();
    assert.equal(nodes.some(node => node.type === 'ExpoStatusBar'), false);
    h.unmount();
    assert.equal(h.state.calls.length, 0);
  });
}

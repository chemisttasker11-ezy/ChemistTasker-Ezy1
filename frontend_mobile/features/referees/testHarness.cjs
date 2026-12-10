// Executes the complete shipped TSX and canonical shared request API. Native
// rendering, connectivity, session identity and HTTP transport are isolated.
const assert = require('node:assert/strict');
const { createHookScheduler, load, deferred, jsx } = require('../../scripts/m4-notification-harness.cjs');
const routes = load('utils/authReturnRoute.ts', {});
const draft = load('../shared-core/src/domains/onboarding/refereeDraft.ts', {});
const model = load('features/referees/model.ts', { '@chemisttasker/shared-core': draft });
const ahpra = load('../shared-core/src/domains/onboarding/ahpra.ts', {});
const errors = load('../shared-core/src/transport/errors.ts', { '../domains/onboarding/ahpra': ahpra });
const refereePolicy = load('../shared-core/src/domains/onboarding/referees.ts', { '../../transport/client': errors });
const endpoints = load('../shared-core/src/constants/endpoints.ts', {});
const text = value => value == null || typeof value === 'boolean' ? '' : typeof value === 'string' || typeof value === 'number' ? String(value)
  : Array.isArray(value) ? value.map(text).join(' ') : text(value.props?.children);

function harness(options = {}) {
  const engine = createHookScheduler();
  const scope = { user: { id: 10, role: 'PHARMACIST', email: 'referee@example.test' }, generation: 1,
    token: 'referee-v2:826ec7d7-c83f-4d48-a048-ac820087e226:1vTest:synthetic_signature', mode: 'questionnaire', online: true,
    isLoading: false, logoutCalls: 0, ...options };
  const calls = [], navigations = [], networkListeners = new Set(), timers = new Map();
  let sequence = 0;
  const api = load('../shared-core/src/domains/onboarding/api.ts', {
    '../../constants/endpoints': endpoints,
    './referees': refereePolicy,
    '../../transport/application': { fetchApi: (path, request = {}) => {
      const waiting = deferred(); calls.push({ path, request, ...waiting }); return waiting.promise;
    } },
  });
  const Component = load('features/referees/RefereeScreen.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { View: 'View', ScrollView: 'ScrollView', KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: options.os || 'ios' }, StyleSheet: { create: value => value } },
    'react-native-paper': { ActivityIndicator: 'ActivityIndicator', Button: 'Button', Text: 'Text', TextInput: 'TextInput',
      Checkbox: { Item: 'Checkbox' }, RadioButton: { Group: 'RadioGroup', Item: 'Radio' } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@react-native-community/netinfo': { addEventListener: callback => { networkListeners.add(callback);
      callback({ isConnected: scope.online, isInternetReachable: scope.online }); return () => networkListeners.delete(callback); } },
    'expo-router': { useFocusEffect: engine.useFocusEffect, useLocalSearchParams: () => ({ token: scope.token,
      candidate_name: 'Untrusted URL name', position_applied_for: 'Untrusted role' }),
      useRouter: () => ({ push: route => navigations.push(route), replace: route => navigations.push(route) }) },
    '@chemisttasker/shared-core': api,
    '@/context/AuthContext': { useAuth: () => ({ user: scope.user, isLoading: scope.isLoading, logout: async () => {
      scope.logoutCalls++; scope.user = null; scope.generation++;
    } }) },
    '@/utils/authSession': { getSessionGeneration: () => scope.generation },
    '@/utils/authReturnRoute': routes,
    '@/constants/tokens': { themed: light => light, colors: { pageBg: '#fff', status: { red: { fg: '#900' } } }, space: { xs: 4, sm: 8, md: 12, lg: 16, '3xl': 32 }, touch: { min: 44 } },
    './model': model,
  }, { setTimeout: callback => { const id = ++sequence; timers.set(id, callback); return id; }, clearTimeout: id => timers.delete(id) }).default;
  const Root = () => jsx(Component, { mode: scope.mode });
  let nodes = [];
  engine.focus();
  const settle = async () => (nodes = await engine.settle(Root));
  const find = (type, predicate) => {
    const node = nodes.find(value => value.type === type && predicate(value.props));
    assert.ok(node, `Missing ${type}; ${nodes.map(text).join(' ')}`); return node;
  };
  const button = label => find('Button', props => text(props.children) === label);
  return {
    scope, calls, navigations, engine, settle, button,
    get nodes() { return nodes; }, get text() { return nodes.map(text).join(' '); },
    async click(label) { const node = button(label); assert.equal(Boolean(node.props.disabled), false, `${label} disabled`); node.props.onPress(); return settle(); },
    async input(label, value) { const node = find('TextInput', props => props.label === label); assert.equal(Boolean(node.props.disabled), false); node.props.onChangeText(value); return settle(); },
    async choose(title, value) {
      const node = find('View', props => Array.isArray(props.children) && props.children.some(child => child?.type === 'Text' && text(child) === title));
      const group = node.props.children.find(child => child?.type === 'RadioGroup'); assert.ok(group); group.props.onValueChange(value); return settle();
    },
    async check(label) { const node = find('Checkbox', props => props.label === label); assert.equal(Boolean(node.props.disabled), false); node.props.onPress(); return settle(); },
    async resolve(index, value) { assert.ok(calls[index], `Missing request ${index}`); calls[index].resolve(value); return settle(); },
    async reject(index, value) { assert.ok(calls[index], `Missing request ${index}`); calls[index].reject(value); return settle(); },
    async network(online) { scope.online = online; for (const callback of networkListeners) callback({ isConnected: online, isInternetReachable: online }); return settle(); },
    async slow() { for (const callback of [...timers.values()]) callback(); return settle(); },
    async refocus() { engine.blur(); engine.focus(); return settle(); },
  };
}

module.exports = { harness, text, routes, model, deferred };

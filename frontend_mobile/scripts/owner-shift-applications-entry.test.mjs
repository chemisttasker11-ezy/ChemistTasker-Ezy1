import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { load, jsx, createHookScheduler } = require('./m4-notification-harness.cjs');

function mount(id) {
  const engine = createHookScheduler();
  const visits = [];
  const scope = { scopeKey: 'owner:all:4:101' };
  const jsxRuntime = { jsx, jsxs: jsx };
  const runtime = load('roles/shared/shifts/ActiveShiftsPage/utils/activeShiftRuntime.ts', {});
  const screen = load('roles/owner/shifts/[id]/applications.tsx', {
    react: engine.react,
    'react/jsx-runtime': jsxRuntime,
    'react-native': { StyleSheet: { create: v => v }, View: 'View' },
    'expo-router': { useLocalSearchParams: () => ({ id }), useRouter: () => ({ replace: href => visits.push(href) }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/ui/ContentState': { ContentState: 'ContentState' },
    '@/constants/tokens': { colors: { surfaceBg: 'white' }, space: { xl: 20 } },
    '@/roles/shared/shifts/ActiveShiftsPage': { __esModule: true, default: 'ActiveShifts' },
    '@/roles/shared/shifts/useShiftSurface': { useShiftSurface: () => scope },
    '@/roles/shared/shifts/ActiveShiftsPage/utils/activeShiftRuntime': runtime,
  });
  const entry = load('app/owner/shifts/[id]/applications.tsx', {
    '@/roles/owner/shifts/[id]/applications': screen,
  }).default;
  return { render: () => engine.render(entry), scope, visits };
}

nodeTest('malformed owner application links offer scoped recovery without mounting candidate data', () => {
  for (const input of [undefined, '', 'abc', '0', '-42', '1.5', '5e2', '0x12', '9007199254740992', ['4', '8']]) {
    const app = mount(input);
    const nodes = app.render();
    assert.equal(nodes.some(n => n.type === 'ActiveShifts'), false, String(input));
    const notice = nodes.find(n => n.type === 'ContentState');
    assert.equal(notice.props.title, 'This shift link can’t be opened');
    assert.equal(notice.props.actionLabel, 'Open active shifts');
    assert.deepEqual(app.visits, []);
    notice.props.onAction();
    assert.deepEqual(app.visits, ['/owner/shifts?section=active']);
  }
});

nodeTest('non-canonical numeric IDs never mount the board', () => {
  for (const input of ['-42', '1.5', '5e2', '0x12', '9007199254740992', ['4']]) {
    assert.equal(mount(input).render().some(n => n.type === 'ActiveShifts'), false, String(input));
  }
});

nodeTest('valid owner application links pass the exact shift and new pharmacy scope to the canonical board', () => {
  const app = mount('42');
  const read = () => app.render().find(n => n.type === 'ActiveShifts');
  const original = read();
  assert.equal(original.props.title, 'Candidate Responses');
  assert.equal(original.props.shiftId, 42);
  assert.equal(original.key, 'owner:all:4:101:shift:42');
  app.scope.scopeKey = 'owner:all:9:101';
  assert.equal(read().key, 'owner:all:9:101:shift:42');
  assert.deepEqual(app.visits, []);
});

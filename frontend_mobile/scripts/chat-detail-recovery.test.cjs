// Native production route; only synthetic auth, transport and host controls.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, load, jsx, deferred } = require('./m4-notification-harness.cjs');
const tags = names => Object.fromEntries(names.split(' ').map(name => [name, name]));
const paper = {
  ...tags('Text IconButton Surface Divider Snackbar Icon Button Portal'),
  Dialog: Object.assign('Dialog', { Title: 'Dialog.Title', Content: 'Dialog.Content', Actions: 'Dialog.Actions' }),
  Menu: Object.assign('Menu', { Item: 'Menu.Item' }),
  TextInput: Object.assign('TextInput', { Icon: 'TextInput.Icon' }),
  Avatar: { Image: 'Avatar.Image', Text: 'Avatar.Text' },
};

function mount(overrides = {}) {
  const hooks = createHookScheduler();
  const scope = { route: '71', user: { id: 4, role: 'PHARMACIST' }, session: 1, pathname: '/admin/messages/71', loading: false, ...overrides };
  const calls = [], routes = [];
  let activeRoom = null;
  let serverDetail = async room => ({ id: room, type: 'DM', can_write: true });
  let serverMessages = async () => ({ results: [] });
  let serverSend = async () => { throw new Error('Synthetic send response lost'); };
  const record = (name, handler) => async (...args) => { calls.push([name, ...args]); return handler?.(...args); };
  const debounce = fn => Object.assign(fn, { cancel() {} });
  const platform = { Platform: { OS: 'android' } };
  const Component = load('roles/shared/messages/[id].tsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { ...tags('View FlatList KeyboardAvoidingView TouchableOpacity'), ...platform, StyleSheet: { create: style => style } },
    'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog },
    'expo-file-system': { File: class {}, Paths: { cache: '' } }, 'expo-sharing': {}, 'expo-document-picker': {},
    'expo-router': {
      useFocusEffect: hooks.useFocusEffect, useLocalSearchParams: () => ({ id: scope.route, name: 'Untrusted route title' }),
      usePathname: () => scope.pathname, useRouter: () => ({ replace: path => routes.push(path), back() {} }),
      Stack: { Screen: 'Stack.Screen' },
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@chemisttasker/shared-core': {
      getRoomMessages: record('messages', room => serverMessages(room)),
      getRoomDetail: record('detail', room => serverDetail(room)),
      markRoomAsRead: record('seen'), sendRoomMessageService: record('send', (...args) => serverSend(...args)),
      fetchChatParticipants: record('participants', () => []), fetchShiftContacts: record('contacts', () => []), chatDomain: {},
    },
    '../../../context/AuthContext': { useAuth: () => ({ user: scope.user, access: 'synthetic', isLoading: scope.loading }) },
    '@/utils/authSession': { getSessionGeneration: () => scope.session },
    './useLiveMessages': { useLiveMessages: room => {
      hooks.react.useEffect(() => { if (room) calls.push(['live', room]); }, [room]);
      return hooks.react.useRef(null);
    } },
    '@/components/ui/ContentState': { ContentState: 'ContentState' },
    '@/constants/tokens': load('constants/tokens.ts', { 'react-native': platform }),
    '@/roles/shared/shifts/shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
    'lodash.debounce': debounce, '@/utils/pushNotifications': { triggerUnreadBump() {} },
    '../chat/activeRoomState': { getActiveRoomId: () => activeRoom, setActiveRoomId: value => { activeRoom = value; } },
    '../chat/displayName': { displayNameFromUser: () => 'User' },
    '../chat/ChatMuteControl': { default: 'ChatMuteControl', __esModule: true },
    '../chat/ChatReportDialog': { default: 'ChatReportDialog', __esModule: true },
    '../chat/ChatPrivacyControls': { BlockContactDialog: 'BlockContactDialog' },
    '@/features/parity/nativeFileBytes': { nativeFileBytes() {} },
    './messageHistory': load('roles/shared/messages/messageHistory.ts', {}),
  });
  return {
    scope, calls, routes, activeRoom: () => activeRoom, unmount: hooks.unmount, focus: hooks.focus,
    settle: () => hooks.settle(Component.default),
    detail: fn => { serverDetail = fn; }, messages: fn => { serverMessages = fn; }, send: fn => { serverSend = fn; },
  };
}
const state = nodes => nodes.find(node => node.type === 'ContentState')?.props;
const textInput = nodes => nodes.find(node => String(node.type) === 'TextInput' && node.props.placeholder === 'Type a message...');

for (const route of ['71suffix', ['71'], ['71', '72'], '0', '071', '9007199254740993']) {
  test('malformed Expo conversation route neither reads nor activates a room: ' + JSON.stringify(route), async t => {
    const h = mount({ route }); t.after(h.unmount);
    let nodes = await h.settle(); h.focus(); nodes = await h.settle();
    assert.equal(state(nodes).title, 'This conversation link is invalid');
    assert.equal(state(nodes).actionLabel, 'Back to messages');
    assert.equal(textInput(nodes), undefined);
    assert.equal(nodes.some(node => node.type === 'FlatList'), false);
    assert.equal(h.activeRoom(), null);
    assert.deepEqual(h.calls, []);
    state(nodes).onAction();
    assert.deepEqual(h.routes, ['/admin/chat']);
  });
}

for (const status of [401, 403, 404]) {
  test('Expo conversation denied by server has no retry/disclosure and returns to authorized navigation shell: ' + status, async t => {
    const h = mount(); t.after(h.unmount);
    h.detail(async () => { throw Object.assign(new Error('PRIVATE RAW BODY'), { status }); });
    let nodes = await h.settle(); h.focus(); nodes = await h.settle();
    assert.equal(state(nodes).kind, 'forbidden');
    assert.equal(state(nodes).title, 'Conversation unavailable');
    assert.equal(state(nodes).actionLabel, 'Back to messages');
    assert.doesNotMatch(JSON.stringify(nodes), /PRIVATE RAW BODY|Untrusted route title|You can still view its history/);
    assert.equal(h.activeRoom(), null);
    assert.ok(h.calls.every(call => ['detail', 'messages'].includes(call[0])));
    state(nodes).onAction();
    assert.deepEqual(h.routes, ['/admin/chat']);
  });
}

test('an exact room read waits for both responses, rejects mismatched detail, and never marks it read or connects', async t => {
  const h = mount(); t.after(h.unmount);
  const hold = deferred(); h.detail(() => hold.promise);
  let nodes = await h.settle(); h.focus(); nodes = await h.settle();
  assert.equal(state(nodes).title, 'Opening conversation…');
  assert.equal(h.activeRoom(), null);
  hold.resolve({ id: 72, can_write: true });
  nodes = await h.settle();
  assert.equal(state(nodes).title, 'Conversation unavailable');
  assert.equal(textInput(nodes), undefined);
  assert.ok(h.calls.every(call => ['detail', 'messages'].includes(call[0])));
});

test('a transient read failure retries only the exact room; verified read-only can view but never compose', async t => {
  const h = mount(); t.after(h.unmount);
  h.detail(async () => { throw new Error('Synthetic disconnect'); });
  let nodes = await h.settle(); h.focus(); nodes = await h.settle();
  assert.equal(state(nodes).actionLabel, 'Try again');
  assert.equal(state(nodes).secondaryAction.label, 'Back to messages');
  h.detail(async id => ({ id, can_write: false, type: 'DM' }));
  await state(nodes).onAction(); nodes = await h.settle();
  assert.equal(state(nodes), undefined);
  assert.ok(nodes.some(node => node.type === 'Text' && /is read-only/.test(node.props.children)));
  assert.equal(textInput(nodes), undefined);
  assert.equal(h.activeRoom(), 71);
  assert.deepEqual(h.calls.filter(call => call[0] === 'detail'), [['detail', 71], ['detail', 71]]);
  assert.ok(h.calls.some(call => call[0] === 'seen' && call[1] === 71));
  assert.ok(h.calls.some(call => call[0] === 'live' && call[1] === 71));
});

test('same-room send failure retains the draft; held Send cannot cross a renewed session or room', async t => {
  const h = mount(); t.after(h.unmount);
  let nodes = await h.settle(); h.focus(); nodes = await h.settle();
  textInput(nodes).props.onChangeText('Synthetic unsent draft');
  nodes = await h.settle();
  const send = textInput(nodes).props.left.props.onPress;
  await send(); nodes = await h.settle();
  assert.equal(textInput(nodes).props.value, 'Synthetic unsent draft');
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.filter(call => call[0] === 'send'))),
    [['send', 71, { body: 'Synthetic unsent draft', content: 'Synthetic unsent draft' }]]);
  h.scope.session++;
  await send();
  nodes = await h.settle();
  assert.equal(textInput(nodes).props.value, '');
  h.scope.route = '72'; h.scope.pathname = '/admin/messages/72';
  nodes = await h.settle();
  await send();
  assert.equal(textInput(nodes).props.value, '');
  assert.equal(h.calls.filter(call => call[0] === 'send').length, 1);
});


test('a late room read cannot mark chat as seen or activate live messages after account or room changed', async t => {
  const h = mount(); t.after(h.unmount);
  const oldRead = deferred();
  h.detail(room => room === 71 ? oldRead.promise : Promise.resolve({ id: room, can_write: false, type: 'DM' }));
  await h.settle(); h.focus();
  h.scope.route = '72';
  h.scope.user = { id: 8, role: 'PHARMACIST' };
  h.scope.session++;
  h.scope.pathname = '/admin/messages/72';
  let nodes = await h.settle();
  assert.equal(h.activeRoom(), 72);
  oldRead.resolve({ id: 71, can_write: true, type: 'DM' });
  nodes = await h.settle();
  assert.equal(h.activeRoom(), 72);
  assert.equal(textInput(nodes), undefined);
  assert.ok(h.calls.some(call => call[0] === 'seen' && call[1] === 72));
  assert.ok(!h.calls.some(call => (call[0] === 'seen' || call[0] === 'live') && call[1] === 71));
});

test('Expo waits for auth before reading a valid room and offers sign-in if the user is signed out', async t => {
  const h = mount({ user: null, loading: true }); t.after(h.unmount);
  let nodes = await h.settle(); h.focus(); nodes = await h.settle();
  assert.equal(state(nodes).title, 'Opening conversation…');
  assert.deepEqual(h.calls, []);
  h.scope.loading = false;
  nodes = await h.settle();
  assert.equal(state(nodes).title, 'Sign in to view messages');
  state(nodes).onAction();
  assert.deepEqual(h.routes, ['/login']);
  assert.deepEqual(h.calls, []);
});

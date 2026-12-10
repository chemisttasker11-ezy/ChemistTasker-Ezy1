// Actual mobile inbox and read hook; synthetic local state and transport only.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {load, jsx, createHookScheduler} = require('./m4-notification-harness.cjs');

function mount(replies) {
  const scheduler = createHookScheduler();
  const requests = [];
  class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  const core = {
    ApiError,
    getRooms: async () => {
      requests.push('rooms');
      assert.ok(replies.length, 'Unexpected extra inbox read');
      const next = replies.shift();
      if (next instanceof Error) throw next;
      if (next?.status) throw new ApiError(next.status, next.message);
      return next;
    },
    fetchShiftContacts: async () => [],
    fetchMyMemberships: async () => [],
  };
  const react = {...scheduler.react, Fragment: 'Fragment'};
  const modules = {
    react, 'react/jsx-runtime': {jsx, jsxs: jsx},
    '@chemisttasker/shared-core': core,
    '@/constants/tokens': require('./tokens-fixture.cjs'),
    '@/context/AuthContext': {useAuth: () => ({user:{id:7, role:'PHARMACIST'}})},
  };
  const Component = load('roles/shared/chat/ChatPage.tsx', {
    ...modules,
    'react-native': {View:'View', StyleSheet:{create: value => value}},
    'react-native-safe-area-context': {SafeAreaView:'SafeAreaView'},
    'react-native-paper': {
      ...Object.fromEntries(['Button','FAB','Modal','Portal','Snackbar','Text','TextInput'].map(name => [name, name])),
      Menu: {Item:'Menu.Item'}, useTheme: () => ({colors:{}}),
    },
    '@/components/ui/BrandActivityIndicator': {BrandActivityIndicator:'ActivityIndicator'},
    'expo-router': {usePathname:() => '/pharmacist/chat', useRouter:() => ({}), useFocusEffect:scheduler.useFocusEffect},
    './ChatSidebar': 'ChatSidebar', './ChatMuteControl':'ChatMuteControl',
    './NewChatModal':'NewChatModal', './NewGroupModal':'NewGroupModal', './GroupManageModal':'GroupManageModal',
    './hooks':load('roles/shared/chat/hooks.ts', modules),
    './pharmacyChats': {pharmacyChatsFromMemberships: rows => rows},
    '@/utils/pushNotifications':Object.fromEntries(['subscribeChatNavigation','subscribeUnreadBump','subscribeUnreadCount'].map(name => [name, () => ({remove(){}})])),
    '@/utils/unread':{}, '@react-native-async-storage/async-storage':{},
    './activeRoomState':{setActiveRoomId(){}}, './displayName':{}, '@/utils/chatRoutes':{},
  }).default;
  return {scheduler, requests, settle:()=>scheduler.settle(Component)};
}

const notice = nodes => nodes.find(node => node.type === 'Text' && node.props.accessibilityRole === 'alert')?.props.children;
const retry = nodes => nodes.find(node => node.type === 'Button' && node.props.children === 'Try again');
const sidebar = nodes => nodes.find(node => node.type === 'ChatSidebar');
const room = id => ({id, type:'GROUP', title:'Synthetic team'});
const apiError = (status, message) => ({status, message});

test('a failed inbox read never looks like an empty inbox, then retries the same local read', async () => {
  const f = mount([new Error('Synthetic service diagnostic'), []]);
  let nodes = await f.settle();
  assert.equal(notice(nodes), 'We couldn’t load your conversations.');
  assert.equal(sidebar(nodes), undefined);
  retry(nodes).props.onPress();
  nodes = await f.settle();
  assert.equal(sidebar(nodes).props.rooms.length, 0);
  assert.equal(notice(nodes), undefined);
  assert.deepEqual(f.requests, ['rooms','rooms']);
  f.scheduler.unmount();
});

test('an ordinary failed refresh identifies retained rows as possibly out of date', async () => {
  const f = mount([[room(1)], new Error('Synthetic service diagnostic'), [room(2)]]);
  let nodes = await f.settle();
  await sidebar(nodes).props.onRefresh();
  nodes = await f.settle();
  assert.equal(sidebar(nodes).props.rooms[0].id, 1);
  assert.equal(notice(nodes), 'We couldn’t refresh your conversations. This list may be out of date.');
  retry(nodes).props.onPress();
  nodes = await f.settle();
  assert.equal(sidebar(nodes).props.rooms[0].id, 2);
  assert.equal(notice(nodes), undefined);
  assert.deepEqual(f.requests, ['rooms','rooms','rooms']);
  f.scheduler.unmount();
});


test('a definite access response retires the earlier list and is not described as empty or stale', async () => {
  const f = mount([[room(1)], apiError(403, 'Synthetic response text')]);
  let nodes = await f.settle();
  await sidebar(nodes).props.onRefresh();
  nodes = await f.settle();
  assert.equal(sidebar(nodes), undefined);
  assert.equal(notice(nodes), 'Conversations aren’t available to this account.');
  assert.ok(retry(nodes));
  f.scheduler.unmount();
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler } = require('./m4-notification-harness.cjs');

test('the Expo sidebar offers local actions to clear search and return to all conversations', async () => {
  const scheduler = createHookScheduler();
  const native = Object.fromEntries(['View','FlatList','ScrollView'].map(name => [name, name]));
  const paper = Object.fromEntries(['Searchbar','Button','Text','Divider','IconButton'].map(name => [name, name]));
  const Sidebar = load('roles/shared/chat/ChatSidebar.tsx', {
    react: { __esModule: true, default: scheduler.react, ...scheduler.react },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { ...native, StyleSheet: { create: value => value } },
    'react-native-paper': { ...paper, useTheme: () => ({ colors: {} }), Menu: { Item: 'MenuItem' } },
    'lucide-react-native': { Users: 'Users' },
    '@/components/ui/Pill': { Pill: 'Pill' },
    './ChatListItem': { __esModule: true, default: 'ChatListItem' },
    './displayName': { displayNameFromUser() {} },
    '@chemisttasker/shared-core': {},
  }).default;
  const room = { id: 11, title: 'Team One', type: 'GROUP' };
  let search = 'missing';
  const visits = [];
  const root = () => jsx(Sidebar, { rooms: [room], search, onSearchChange: value => { search = value; visits.push(value); },
    onNewChat: () => assert.fail('no chat should be created'), onRefresh: () => assert.fail('no refresh should run') });
  const button = (nodes, type, label) => nodes.find(node => node.type === type && node.props.children === label);
  let nodes = await scheduler.settle(root);
  button(nodes, 'Button', 'Clear search').props.onPress();
  nodes = await scheduler.settle(root);
  assert.deepEqual(visits, ['']);
  assert.ok(nodes.some(node => node.type === 'ChatListItem' && node.props.room.id === 11));
  nodes.find(node => node.type === 'Pill' && node.props.label === 'Direct').props.onPress();
  nodes = await scheduler.settle(root);
  assert.ok(!nodes.some(node => node.type === 'ChatListItem'));
  button(nodes, 'Button', 'Show all conversations').props.onPress();
  nodes = await scheduler.settle(root);
  assert.ok(nodes.some(node => node.type === 'ChatListItem' && node.props.room.id === 11));
  assert.deepEqual(visits, ['']);
  scheduler.unmount();
});

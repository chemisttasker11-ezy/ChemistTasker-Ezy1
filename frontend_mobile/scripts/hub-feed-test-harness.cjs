const assert = require('node:assert/strict');
const { createHookScheduler, jsx, load } = require('./m4-notification-harness.cjs');

function mount(firstPosts, firstPolls, initialScope = { type: 'orgGroup', id: 42 }) {
  const hooks = createHookScheduler();
  hooks.react.useLayoutEffect = hooks.react.useEffect;
  const responses = { posts: [firstPosts], polls: [firstPolls], comments: [] };
  let user = { id: 9 };
  let session = 1;
  const reads = [];
  let scope = initialScope;
  function read(key, exactScope, options) {
    reads.push([key, exactScope.type, exactScope.id, options?.cursor]);
    assert.ok(responses[key].length, 'Unexpected ' + key + ' read');
    const value = responses[key].shift();
    return value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
  }
  const paper = Object.fromEntries(['Button', 'Text', 'IconButton', 'Modal', 'Portal', 'HelperText', 'Divider', 'Chip'].map(name => [name, name]));
  paper.Menu = { Item: 'Menu.Item' };
  paper.TextInput = { Icon: 'TextInput.Icon' };
  paper.Avatar = { Text: 'Avatar.Text' };
  class AnimatedValue { interpolate() { return 0; } }
  const List = props => jsx('FlatList', { ...props,
    ListEmptyComponent: props.data.length ? null : props.ListEmptyComponent,
    ListFooterComponent: props.ListFooterComponent?.(),
    children: props.data.map(item => props.renderItem({ item })),
  });
  const { HubFeed } = load('roles/shared/hub/HubFeed.tsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': {
      Animated: { Value: AnimatedValue, View: 'AnimatedView', FlatList: List, event() {} },
      View: 'View', FlatList: 'FlatList', Image: 'Image', ScrollView: 'ScrollView',
      useWindowDimensions: () => ({fontScale: 1}),
      StyleSheet: { create: styles => styles, absoluteFillObject: {} },
      TouchableOpacity: 'TouchableOpacity', RefreshControl: 'RefreshControl', Alert: {},
    },
    'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    '@/constants/tokens': { themed: light => light, colors: { brandNavy: '#06214A' }, font: { outfit: { semiBold: 'Outfit' } },
      gradient: { brand: { colors: ['#061B54', '#361E82', '#60146D'], locations: [0, 0.67, 1] } },
      radius: { pill: 999 }, touch: { min: 44 } },
    'react-native-paper': paper, '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    '@/context/AuthContext': { useAuth: () => ({ user }) },
    '@/utils/authSession': { getSessionGeneration: () => session },
    './api': {
      fetchHubComments: id => read('comments', { type: 'post', id }),
      fetchHubPosts: (scope, options) => read('posts', scope, options),
      fetchHubPolls: scope => read('polls', scope),
    },
    './PostCard': { PostCard: 'PostCard' }, './PostComposer': { PostComposer: 'PostComposer' },
    './PollComposer': { PollComposer: 'PollComposer' }, './hubUtils': {
      formatHubDate: () => 'Synthetic date', formatMemberLabel: name => name, getHubAuthorName: () => 'Test author', reactionEmojis: {},
    },
  });
  const screen = () => jsx(HubFeed, { scope });
  return { reads, responses, settle: () => hooks.settle(screen),
    newEqualScope: () => { scope = { ...scope }; },
    newScope: () => { scope = { type: 'orgGroup', id: 43 }; },
    renew: () => { session++; },
    changeAccount: () => { user = { id: user.id + 1 }; },
  };
}
module.exports = { mount };

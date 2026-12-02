const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHookScheduler, deferred, jsx, load } = require('./m4-notification-harness.cjs');

const text = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? text(node.props?.children) : '';
const post = id => ({ id, createdAt: '2026-12-02T05:00:00Z' });
const postsError = 'Could not load posts.';
const pollsError = 'Could not load polls.';
const retryLabel = 'Retry loading feed';
const poll = id => ({ id, question: 'Synthetic poll ' + id, options: [], createdAt: '2026-12-02T05:00:00Z' });
const rejectWith = status => Object.assign(new Error('synthetic private error detail'), { status });

function mount(firstPosts, firstPolls) {
  const hooks = createHookScheduler();
  hooks.react.useLayoutEffect = hooks.react.useEffect;
  const responses = { posts: [firstPosts], polls: [firstPolls], comments: [] };
  let user = { id: 9 };
  let session = 1;
  const reads = [];
  let scope = { type: 'orgGroup', id: 42 };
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
      StyleSheet: { create: styles => styles, absoluteFillObject: {} },
      TouchableOpacity: 'TouchableOpacity', RefreshControl: 'RefreshControl', Alert: {},
    },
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
const rendered = rows => rows.filter(row => row.type === 'Text' || row.type === 'HelperText').map(text).join('\n');
const button = (rows, label) => {
  const result = rows.find(row => row.type === 'Button' && text(row) === label);
  assert.ok(result, 'Missing visible button: ' + label);
  return result.props;
};
const postIds = rows => rows.filter(row => row.type === 'PostCard').map(row => row.props.post.id);
const refresh = rows => rows.find(row => row.type === 'RefreshControl').props.onRefresh();

test('a slow empty feed is loading, never fake empty, then shows a genuine empty feed', async () => {
  const pending = deferred();
  const h = mount(pending.promise, []);
  const loading = await h.settle();
  assert.ok(loading.some(row => row.type === 'ActivityIndicator'));
  assert.doesNotMatch(rendered(loading), /No posts yet/);
  pending.resolve({ posts: [], next: null });
  assert.match(rendered(await h.settle()), /No posts yet/);
});

test('offline post feed is not empty, does not expose error detail and recovers via visible Retry', async () => {
  const h = mount(new Error('synthetic private detail'), []);
  const failed = await h.settle();
  assert.ok(rendered(failed).includes(postsError));
  assert.doesNotMatch(rendered(failed), /No posts yet|synthetic private detail/);
  h.responses.posts.push({ posts: [post(91)], next: null });
  h.responses.polls.push([]);
  await button(failed, retryLabel).onPress();
  const recovered = await h.settle();
  assert.deepEqual(postIds(recovered), [91]);
  assert.doesNotMatch(rendered(recovered), /Could not load posts/);
});

test('partially populated feed retains posts and clears the poll error after a successful retry', async () => {
  const initial = { posts: [post(91)], next: null };
  const h = mount(initial, new Error('synthetic non-public poll detail'));
  const failed = await h.settle();
  assert.deepEqual(postIds(failed), [91]);
  assert.ok(rendered(failed).includes(pollsError));
  assert.doesNotMatch(rendered(failed), /synthetic non-public poll detail/);
  h.responses.posts.push(initial);
  h.responses.polls.push([]);
  await button(failed, retryLabel).onPress();
  const recovered = await h.settle();
  assert.deepEqual(postIds(recovered), [91]);
  assert.doesNotMatch(rendered(recovered), /Could not load polls/);
});

test('failed pagination retains the visible page and retries the same cursor once', async () => {
  const h = mount({ posts: [post(91)], next: '/page/2' }, []);
  const page = await h.settle();
  h.responses.posts.push(new Error('synthetic error'));
  await button(page, 'Load more').onPress();
  const failed = await h.settle();
  assert.deepEqual(postIds(failed), [91]);
  assert.match(rendered(failed), /Could not load more posts/);
  h.responses.posts.push({ posts: [post(92)], next: null });
  await button(failed, 'Load more').onPress();
  assert.deepEqual(postIds(await h.settle()).sort(), [91, 92]);
  assert.deepEqual(h.reads.filter(row => row[0] === 'posts').map(row => row[3]), [undefined, '/page/2', '/page/2']);
});

test('equivalent parent render keeps the same organization-group feed and no refetch', async () => {
  const h = mount({ posts: [post(91)], next: null }, []);
  await h.settle();
  h.newEqualScope();
  assert.deepEqual(postIds(await h.settle()), [91]);
  assert.deepEqual(h.reads, [['posts', 'group', 42, undefined], ['polls', 'group', 42, undefined]]);
});

test('refresh keeps content on transport failure but removes a feed after authoritative access loss', async () => {
  const h = mount({ posts: [post(91)], next: '/page/2' }, []);
  const initial = await h.settle();
  h.responses.posts.push(new Error('synthetic offline'));
  h.responses.polls.push([]);
  await refresh(initial);
  const offline = await h.settle();
  assert.deepEqual(postIds(offline), [91]);
  assert.ok(rendered(offline).includes(postsError));
  h.responses.posts.push(Object.assign(new Error('synthetic private denial detail'), { status: 403 }));
  h.responses.polls.push([]);
  await refresh(offline);
  const denied = await h.settle();
  assert.deepEqual(postIds(denied), []);
  assert.match(rendered(denied), /You no longer have access to this Hub feed/);
  assert.doesNotMatch(rendered(denied), /No posts yet|synthetic private denial detail/);
});

function pollShown(rows, id) { return rendered(rows).includes('Synthetic poll ' + id); }
function privateOverlay(rows) {
  return rows.some(row => ['PostComposer', 'PollComposer', 'Modal'].includes(row.type) && row.props.visible);
}

test('a denied feed invalidates both sources, private overlays and a late sibling response; retry is fresh', async () => {
  for (const [source, status] of [['posts', 401], ['polls', 403], ['posts', 404], ['polls', 404]]) {
    const h = mount({ posts: [post(91)], next: '/page/2' }, [poll(71)]);
    const initial = await h.settle();
    assert.ok(pollShown(initial, 71));
    const deferredComments = deferred();
    h.responses.comments.push(deferredComments.promise);
    initial.find(row => row.type === 'PostCard').props.onComment();
    button(initial, source === 'posts' ? 'New post' : 'New poll').onPress();
    const open = await h.settle();
    assert.ok(open.some(row => row.type === 'Modal' && row.props.visible));
    assert.ok(open.some(row => row.type === (source === 'posts' ? 'PostComposer' : 'PollComposer') && row.props.visible));
    const sibling = source === 'posts' ? 'polls' : 'posts';
    const deferredSibling = deferred();
    h.responses[source].push(rejectWith(status));
    h.responses[sibling].push(deferredSibling.promise);
    const refreshing = refresh(await h.settle());
    const blocked = await h.settle();
    assert.deepEqual(postIds(blocked), []);
    assert.equal(pollShown(blocked, 71), false);
    assert.equal(privateOverlay(blocked), false);
    assert.doesNotMatch(rendered(blocked), /synthetic private error detail|No posts yet/);
    h.responses.posts.push({ posts: [post(92)], next: null });
    h.responses.polls.push([poll(72)]);
    await button(blocked, retryLabel).onPress();
    await h.settle();
    deferredSibling.resolve(sibling === 'polls' ? [poll(79)] : { posts: [post(99)], next: null });
    deferredComments.resolve([{ id: 3, body: 'An older private comment' }]);
    await refreshing;
    const recovered = await h.settle();
    assert.deepEqual(postIds(recovered), [92]);
    assert.ok(pollShown(recovered, 72));
    assert.equal(pollShown(recovered, 79), false);
    assert.equal(privateOverlay(recovered), false);
    assert.doesNotMatch(rendered(recovered), /An older private comment/);
  }
});

test('a removed pagination cursor is a recoverable page failure, not loss of scope', async () => {
  const h = mount({ posts: [post(91)], next: '/page/2' }, [poll(71)]);
  h.responses.posts.push(rejectWith(404));
  await button(await h.settle(), 'Load more').onPress();
  const page = await h.settle();
  assert.deepEqual(postIds(page), [91]);
  assert.ok(pollShown(page, 71));
  assert.match(rendered(page), /Could not load more posts/);
});

test('user, same-account session and scope changes mount fresh feeds and never reuse delayed data', async () => {
  for (const change of ['changeAccount', 'renew', 'newScope']) {
    const old = deferred();
    const h = mount(old.promise, [poll(71)]);
    await h.settle();
    h.responses.posts.push({ posts: [post(92)], next: null });
    h.responses.polls.push([poll(72)]);
    h[change]();
    await h.settle();
    old.resolve({ posts: [post(91)], next: null });
    const current = await h.settle();
    assert.deepEqual(postIds(current), [92], change);
    assert.ok(pollShown(current, 72), change);
    assert.equal(pollShown(current, 71), false, change);
  }
});

test('a held retry after same-account session renewal cannot launch stale scope requests', async () => {
  const h = mount(rejectWith(403), []);
  const oldRetry = button(await h.settle(), retryLabel).onPress;
  const before = h.reads.length;
  h.renew();
  await oldRetry();
  assert.equal(h.reads.length, before);
});

test('latest refresh owns the result; an old page action cannot displace its scope denial', async () => {
  const slowRefresh = deferred();
  const h = mount({ posts: [post(91)], next: '/page/2' }, [poll(71)]);
  const initial = await h.settle();
  const staleMore = button(initial, 'Load more').onPress;
  h.responses.posts.push(slowRefresh.promise);
  h.responses.polls.push([poll(72)]);
  const currentRefresh = refresh(initial);
  await staleMore();
  assert.deepEqual(h.reads.filter(row => row[0] === 'posts').map(row => row[3]), [undefined, undefined]);
  slowRefresh.reject(rejectWith(403));
  await currentRefresh;
  const current = await h.settle();
  assert.deepEqual(postIds(current), []);
  assert.equal(pollShown(current, 72), false);
  assert.ok(button(current, retryLabel));
});

test('a slower post comments response never replaces a newly selected post or a dismissed modal', async () => {
  for (const dismiss of [false, true]) {
    const first = deferred(), second = deferred();
    const h = mount({ posts: [post(91), post(92)], next: null }, []);
    h.responses.comments.push(first.promise, second.promise);
    const posts = (await h.settle()).filter(row => row.type === 'PostCard');
    posts[0].props.onComment();
    posts[1].props.onComment();
    const opened = await h.settle();
    if (dismiss) opened.find(row => row.type === 'Modal' && row.props.visible).props.onDismiss();
    second.resolve([{ id: 2, body: 'Newer post comment' }]);
    first.resolve([{ id: 1, body: 'Old post comment' }]);
    const final = await h.settle();
    assert.equal(privateOverlay(final), !dismiss);
    assert.equal(rendered(final).includes('Newer post comment'), !dismiss);
    assert.doesNotMatch(rendered(final), /Old post comment/);
  }
});

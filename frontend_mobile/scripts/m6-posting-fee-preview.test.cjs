const test = require('node:test');
const assert = require('node:assert/strict');
const { load, createHookScheduler, deferred, jsx } = require('./m4-notification-harness.cjs');

for (const [client, file] of [
  ['Vite shared form', '../frontend_web/shared/postShift/PostShiftFeePreview.tsx'],
  ['Expo', 'roles/shared/shifts/PostShiftFeePreview.tsx'],
]) {
  function fixture(respond) {
    const engine = createHookScheduler(), requests = [];
    const Component = load(file, {
      react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
      '@mui/material': Object.fromEntries(['Alert', 'Button', 'Stack', 'Typography'].map(name => [name, name])),
      'react-native': { View: 'View' }, 'react-native-paper': { Button: 'Button', Text: 'Text' },
      '@/constants/tokens': { space: { sm: 8 } },
      '@chemisttasker/shared-core': { previewShiftPostingFee: (...args) => { requests.push(args); return respond(...args); } },
    }).default;
    const state = { props: { pharmacyId: 7, employmentType: 'LOCUM', dates: ['2026-12-02', '2026-12-01', '2026-12-01'], scopeKey: 'owner:1' } };
    const Host = () => jsx(Component, state.props);
    const text = nodes => nodes.filter(node => ['Text', 'Typography'].includes(node.type))
      .map(node => node.props.children).filter(value => typeof value === 'string').join('\n');
    return { state, requests, engine, Host, text };
  }

  test(`${client}: renders the server's pre-post fee and exact pharmacy/date selection`, async () => {
    const h = fixture(async () => ({ lines: ['One worker across all 2 selected days: AUD $50.00.', 'Final costs depend on accepted work.'] }));
    const nodes = await h.engine.settle(h.Host);
    assert.equal(h.requests.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0])), [7, { employmentType: 'LOCUM', dates: ['2026-12-01', '2026-12-02'] }]);
    assert.match(h.text(nodes), /AUD \$50\.00/);
    assert.match(h.text(nodes), /Final costs depend on accepted work/);
    h.engine.unmount();
  });

  test(`${client}: account, pharmacy and date changes discard stale estimates`, async () => {
    const first = deferred(), second = deferred();
    const h = fixture((_pharmacy, request) => request.dates.length === 2 ? first.promise : second.promise);
    await h.engine.settle(h.Host);
    h.state.props = { ...h.state.props, pharmacyId: 8, scopeKey: 'owner:2', dates: ['2026-12-03'] };
    await h.engine.settle(h.Host);
    first.resolve({ lines: ['Private old pharmacy price'] });
    let nodes = await h.engine.settle(h.Host);
    assert.doesNotMatch(h.text(nodes), /Private old pharmacy/);
    second.resolve({ lines: ['Current account fee: AUD $30.00.'] });
    nodes = await h.engine.settle(h.Host);
    assert.match(h.text(nodes), /Current account fee/);
    assert.equal(h.requests.length, 2);
    h.engine.unmount();
  });

  test(`${client}: a refused estimate shows retry and never invents a price`, async () => {
    let failing = true;
    const h = fixture(async () => {
      if (failing) throw new Error('Unable to review this pharmacy fee.');
      return { lines: ['Verified retry: AUD $30.00.'] };
    });
    let nodes = await h.engine.settle(h.Host);
    const web = client === 'Vite shared form';
    if (web) {
      assert.match(h.text(nodes), /We couldn’t load the fee estimate/);
      assert.doesNotMatch(h.text(nodes), /Unable to review this pharmacy fee/);
    } else {
      assert.match(h.text(nodes), /Unable to review/);
    }
    assert.doesNotMatch(h.text(nodes), /AUD \$/);
    failing = false;
    const retry = nodes.find(node => node.type === 'Button');
    const focused = [];
    if (web) {
      const heading = nodes.find(node => node.type === 'Typography' && node.props.children === 'Platform fee estimate');
      assert.equal(heading.props.tabIndex, -1);
      heading.props.ref.current = { focus: options => focused.push(options) };
    }
    (retry.props.onClick || retry.props.onPress)();
    if (web) assert.deepEqual(JSON.parse(JSON.stringify(focused)), [{ preventScroll: true }]);
    nodes = await h.engine.settle(h.Host);
    assert.match(h.text(nodes), /Verified retry/);
    assert.deepEqual(h.requests[1], h.requests[0], 'Retries the same pharmacy and exact normalized dates');
    assert.equal(h.requests.length, 2);
    h.engine.unmount();
  });
}

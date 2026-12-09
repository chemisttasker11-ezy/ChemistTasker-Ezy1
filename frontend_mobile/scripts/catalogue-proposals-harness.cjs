// Execute each complete production screen; only transport, platform and lifecycle ports are substituted.
const {createScheduler, createLoader, deferred} = require('./m4-marketplace-harness.cjs');
const jsx = (type, props, key) => ({type, props: props || {}, key});
const text = value => typeof value === 'string' ? value : Array.isArray(value) ? value.map(text).join(' ') : value?.props ? text(value.props.children) : '';
const category = {id: 7, slug: 'books', name: 'Books', permitted_modes: ['SELL'], maximum_buyer_roles: ['PHARMACIST']};

function app(kind, ts) {
  const scheduler = createScheduler(), load = createLoader(ts), calls = [], writes = [], reads = [];
  const env = {user: {id: 10, role: 'PHARMACIST'}, status: 'authenticated', generation: 1, focused: true,
    online: true, rows: [], next: null, options: {can_trade_personally: true, can_trade_for_pharmacy: false,
      personal_categories: [category], pharmacy_categories: [], eligible_pharmacies: [], blockers: []}};
  const take = async (queue, fallback) => {const item = queue.shift(); if (item instanceof Error) throw item; return item?.promise ?? item ?? fallback;};
  const api = {
    getListingOptions: async () => env.options,
    listCatalogueProposals: async page => {calls.push(['read', env.user?.id, page]); return take(reads, {results: env.rows, next: env.next});},
    proposeCatalogueProduct: async body => {calls.push(['write', env.user?.id, JSON.parse(JSON.stringify(body))]); return take(writes, {id: 99, status: 'PENDING'});},
  };
  const modules = {
    react: {...scheduler.react, useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot()}, 'react/jsx-runtime': {jsx, jsxs: jsx, Fragment: 'Fragment'},
    'next/link': {__esModule: true, default: 'Link'},
    '@/shared/session-provider': {useSession: () => env},
    '@/shared/browser-session': {getSessionGeneration: () => env.generation, loginHref: path => '/login?returnTo=' + path},
    './api': {marketplaceApi: api},
    'react-native-paper': {Button: 'Button', Text: 'Text', Checkbox: {Item: 'CheckboxItem'}},
    '@react-native-community/netinfo': {__esModule: true, default: {fetch: async () => ({isConnected: env.online, isInternetReachable: env.online})}},
    'expo-router': {useRouter: () => ({push: route => calls.push(['navigate', route]), replace: route => calls.push(['navigate', route])}),
      useFocusEffect: callback => scheduler.react.useEffect(() => env.focused ? callback() : undefined, [callback, env.focused])},
    '@/context/AuthContext': {useAuth: () => ({user: env.user, identityGeneration: env.generation, isLoading: false})},
    '@/config/api': {chemistTaskerApi: {marketplace: api}},
    '@/utils/authSession': {getSessionGeneration: () => env.generation, watchSessionGeneration: () => () => {}},
    '@/components/ui/ContentState': {ContentState: 'ContentState'},
    '@/features/parity/ParityUI': Object.fromEntries(['ActionButtons', 'ChoiceChips', 'Field', 'InfoNote', 'ParityPage', 'Section'].map(name => [name, name])),
    '@/features/parity/utils': {idempotencyKey: () => '11111111-1111-4111-8111-111111111111'},
  };
  const module = load(kind === 'web' ? 'frontend_web/landing_next/features/marketplace/catalogue-proposals.tsx' : 'frontend_mobile/app/marketplace/catalogue.tsx', modules,
    {navigator: {get onLine() {return env.online;}}, crypto: {randomUUID: () => '11111111-1111-4111-8111-111111111111'}});
  const render = () => scheduler.settled(module.default, {}), nodes = () => scheduler.render(module.default, {});
  const button = label => nodes().find(node => node.type === (kind === 'web' ? 'button' : 'Button') && text(node) === label);
  const tap = label => {const node = button(label); if (!node) throw Error('Missing button ' + label); return kind === 'web' ? node.props.onClick?.() : node.props.onPress?.();};
  const input = label => {
    if (kind === 'native') return nodes().find(node => node.type === 'Field' && node.props.label === label);
    const parent = nodes().find(node => node.type === 'label' && text(node.props.children?.[0]) === label);
    return Array.isArray(parent?.props.children) ? parent.props.children.find(node => ['input', 'select', 'textarea'].includes(node?.type)) : undefined;
  };
  const fill = (label, value) => {const node = input(label); if (!node) throw Error('Missing field ' + label); kind === 'web' ? node.props.onChange({target: {value}}) : node.props.onChangeText(value);};
  const prepare = () => {
    fill('Product name', 'Private proposed book'); fill('Source of product information', 'Own product packaging');
    if (kind === 'web') {
      fill('Category', '7'); nodes().find(node => node.type === 'input' && node.props.type === 'checkbox').props.onChange({target: {checked: true}});
    } else {
      nodes().filter(node => node.type === 'ChoiceChips').at(-1).props.onChange('7');
      nodes().find(node => node.type === 'CheckboxItem').props.onPress();
    }
  };
  const submit = () => kind === 'web' ? nodes().find(node => node.type === 'form').props.onSubmit({preventDefault() {}}) : tap(button('Retry same suggestion') ? 'Retry same suggestion' : 'Submit for review');
  return {scheduler, env, calls, writes, reads, render, nodes, button, tap, input, fill, prepare, submit};
}

function register(test, assert, kind, ts) {
  test(`${kind}: actual catalogue form enforces rights and sends one pending suggestion`, async () => {
    const h = app(kind, ts); await h.render();
    assert.equal(Boolean(h.button('Submit for review').props.disabled), true);
    h.prepare(); await h.render();
    assert.equal(Boolean(h.button('Submit for review').props.disabled), false);
    const held = deferred(); h.writes.push(held);
    h.submit(); h.submit(); await h.scheduler.flush();
    const body = h.calls.find(row => row[0] === 'write')[2];
    assert.equal(h.calls.filter(row => row[0] === 'write').length, 1);
    assert.equal(body.rights_attested, true); assert.equal(body.category, 7); assert.equal(body.seller_context, 'PERSONAL');
    held.resolve({id: 99, status: 'PENDING'}); await h.scheduler.flush(); await h.render();
    assert.equal(h.input('Product name').props.value, '');
    assert.match(text(h.nodes()), /submitted for platform review/);
    h.scheduler.unmount();
  });
  test(`${kind}: uncertain submission retains exact payload and retry key`, async () => {
    const h = app(kind, ts); await h.render(); h.prepare(); await h.render();
    h.writes.push(Error('PRIVATE_DATABASE_TRACE')); await h.submit(); await h.render();
    assert.ok(h.button('Retry same suggestion'));
    assert.equal(text(h.nodes()).includes('PRIVATE_DATABASE_TRACE'), false);
    assert.equal(h.input('Product name').props.value, 'Private proposed book');
    await h.submit(); await h.render();
    const sent = h.calls.filter(row => row[0] === 'write'); assert.equal(sent.length, 2); assert.deepEqual(sent[0][2], sent[1][2]);
    h.scheduler.unmount();
  });
  test(`${kind}: offline form keeps input without posting`, async () => {
    const h = app(kind, ts); await h.render(); h.prepare(); await h.render(); h.env.online = false;
    await h.submit(); await h.render();
    assert.equal(h.calls.some(row => row[0] === 'write'), false); assert.equal(h.input('Product name').props.value, 'Private proposed book');
    h.scheduler.unmount();
  });
  test(`${kind}: late private results and mutation completion cannot enter a new account`, async () => {
    const h = app(kind, ts); await h.render(); h.prepare(); await h.render();
    const held = deferred(); h.writes.push(held); h.submit(); await h.scheduler.flush();
    h.env.user = {id: 20, role: 'PHARMACIST'}; h.env.generation++; await h.render();
    const reads = h.calls.filter(row => row[0] === 'read').length;
    held.resolve({id: 99, status: 'PENDING'}); await h.scheduler.flush(); await h.render();
    assert.equal(h.calls.filter(row => row[0] === 'read').length, reads);
    assert.equal(h.input('Product name').props.value, ''); assert.equal(text(h.nodes()).includes('submitted for platform review'), false);
    const privateRead = deferred(); h.reads.push(privateRead); h.tap('Refresh suggestions'); await h.scheduler.flush();
    h.env.user = {id: 30, role: 'PHARMACIST'}; h.env.generation++; await h.render();
    privateRead.resolve({results: [{id: 1, name: 'OTHER_ACCOUNT_PRODUCT', status: 'PENDING'}], next: null}); await h.scheduler.flush(); await h.render();
    assert.equal(JSON.stringify(h.nodes()).includes('OTHER_ACCOUNT_PRODUCT'), false);
    h.scheduler.unmount();
  });
  test(`${kind}: paginated private history shows approved and pending status distinctly`, async () => {
    const h = app(kind, ts); h.env.next = '?page=2'; h.env.rows = [
      {id: 1, name: 'Pending book', status: 'PENDING', barcode: '123'}, {id: 2, name: 'Approved book', status: 'APPROVED', barcode: '456', review_note: 'Verified ordinary product'},
    ]; await h.render();
    assert.match(text(h.nodes()), /Awaiting platform review/); assert.match(text(h.nodes()), /Approved for catalogue use/);
    const useLinks = h.nodes().filter(node => (kind === 'web' ? node.type === 'Link' : node.type === 'Button') && text(node).startsWith('Create a listing'));
    assert.equal(useLinks.length, 1);
    h.tap('Next'); await h.render(); assert.equal(h.calls.filter(row => row[0] === 'read').at(-1)[2], 2);
    h.scheduler.unmount();
  });
  if (kind === 'native') test('native: blur suppresses completion and retry recovers the exact suggestion after focus', async () => {
    const h = app(kind, ts); await h.render(); h.prepare(); await h.render();
    const held = deferred(); h.writes.push(held); h.submit(); await h.scheduler.flush();
    h.env.focused = false; await h.render(); held.resolve({id: 99, status: 'PENDING'}); await h.scheduler.flush();
    h.env.focused = true; await h.render();
    assert.equal(Boolean(h.button('Retry same suggestion').props.disabled), false);
    await h.submit(); await h.render();
    const sent = h.calls.filter(row => row[0] === 'write'); assert.equal(sent.length, 2); assert.deepEqual(sent[0][2], sent[1][2]);
    h.scheduler.unmount();
  });
}
module.exports = {app, register};

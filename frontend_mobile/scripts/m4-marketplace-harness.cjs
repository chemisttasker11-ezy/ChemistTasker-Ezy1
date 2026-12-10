// M4-04: production marketplace wrapper, ReviewStep and durable draft module
// are transpiled in FULL. Network, AsyncStorage, image reads and router are boundaries.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const jsx = (type, props, key) => ({ type, props: props || {}, key });
// Each client supplies its installed compiler when it reuses this lifecycle
// runner. A Next-only checkout must not need the native dependency tree.
function createLoader(ts) {
  return function load(relative, modules, globals = {}) {
    const file = path.join(root, relative);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      fileName: file, compilerOptions: {
        target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
    const module = { exports: {} };
    vm.runInNewContext(code, {
      module, exports: module.exports, console, Date, URL, Intl, FormData, Blob,
      Promise, setTimeout, clearTimeout, ...globals,
      require(name) {
        if (!Object.prototype.hasOwnProperty.call(modules, name))
          throw Error('Unmocked Marketplace import ' + name + ' in ' + relative);
        return modules[name];
      },
    }, { filename: file });
    return module.exports;
  };
}
let mobileLoader;
function load(...args) {
  mobileLoader ??= createLoader(require('typescript'));
  return mobileLoader(...args);
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function createScheduler() {
  const fibers = new Map();
  const effects = [];
  let active = null, index = 0, visited = new Set();
  const equal = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
  const react = {
    useState(initial) {
      const id = index++, s = active.slots;
      if (!(id in s)) s[id] = { value: typeof initial === 'function' ? initial() : initial };
      return [s[id].value, value => {
        s[id].value = typeof value === 'function' ? value(s[id].value) : value;
      }];
    },
    useRef(initial) {
      const id = index++, s = active.slots;
      if (!(id in s)) s[id] = { current: initial };
      return s[id];
    },
    useMemo(fn, deps) {
      const id = index++, s = active.slots;
      if (!(id in s) || !equal(s[id].deps, deps)) s[id] = { deps, value: fn() };
      return s[id].value;
    },
    useCallback(fn, deps) {
      const id = index++, s = active.slots;
      if (!(id in s) || !equal(s[id].deps, deps)) s[id] = { deps, value: fn };
      return s[id].value;
    },
    useEffect(fn, deps) {
      const id = index++, fiber = active, old = fiber.effects.get(id);
      if (!old || !equal(old.deps, deps)) effects.push(() => {
        old?.cleanup?.();
        fiber.effects.set(id, { deps, cleanup: fn() });
      });
    },
  };
  react.default = react;
  const hosts = [];
  function walk(node, location) {
    if (Array.isArray(node)) {
      node.forEach((child, i) => walk(child, location + '.' + i));
      return;
    }
    if (!node || typeof node !== 'object') return;
    if (typeof node.type === 'function') {
      const key = location + '/' + (node.type.displayName || node.type.name) + ':' + String(node.key ?? '');
      if (!fibers.has(key)) fibers.set(key, { slots: [], effects: new Map() });
      const fiber = fibers.get(key), previous = active, previousIndex = index;
      visited.add(key);
      active = fiber; index = 0;
      const child = node.type(node.props);
      active = previous; index = previousIndex;
      walk(child, key);
    } else {
      hosts.push(node);
      walk(node.props?.children, location + '.children');
    }
  }
  function render(Component, props) {
    visited = new Set();
    hosts.length = 0;
    walk(jsx(Component, props), 'root');
    // Commit-phase unmount: an old keyed ReviewStep must run its cleanup,
    // even though its in-flight async closure still holds the old account.
    for (const [key, fiber] of fibers) if (!visited.has(key)) {
      for (const effect of fiber.effects.values()) effect.cleanup?.();
      fibers.delete(key);
    }
    return hosts.slice();
  }
  async function flush() {
    while (effects.length) effects.shift()();
    // Microtask budget per flush: every mutation now waits for its durable intent (lock, write, read-back) first.
    for (let i = 0; i < 40; i++) await Promise.resolve();
  }
  async function settled(Component, props) {
    for (let i = 0; i < 6; i++) { render(Component, props); await flush(); }
    return render(Component, props);
  }
  function unmount() {
    for (const f of fibers.values()) for (const e of f.effects.values()) e.cleanup?.();
    fibers.clear(); effects.length = 0;
  }
  return { react, render, settled, flush, unmount };
}

// REPLAY-t1: `shared` lets a test restart the app (fresh modules) on the same
// durable AsyncStorage and app files; `files` backs the expo-file-system mock.
function createMarketplace(shared = {}) {
  const scheduler = createScheduler();
  const env = { user: { id: 1001, role: 'OWNER' }, params: {}, screen: 'review' };
  const storage = shared.storage ?? new Map(), files = shared.files ?? new Map(), purged = shared.purged ?? new Set();
  // Listings the mock server committed (successful responses only); the default dashboard read returns them.
  const server = shared.server ?? new Map(), failingReads = shared.failingReads ?? new Set();
  const calls = [], nav = [], fetchQueue = new Map(), responses = new Map();
  const serverImages = new Set();
  const writeBarriers = [], readBarriers = [], photoQueue = [];
  const store = {
    async getItem(key) {
      if ([...failingReads].some(part => key.includes(part))) throw Error('EIO: storage read failed');
      const value = storage.get(key) ?? null; const gate = readBarriers.shift(); if (gate) await gate.promise; return value;
    },
    async setItem(key, value) { const gate = writeBarriers.shift(); if (gate) await gate.promise; storage.set(key, value); },
    async removeItem(key) { storage.delete(key); },
  };
  const utils = load('frontend_mobile/features/parity/utils.ts', {});
  const policy = load('shared-core/src/policy/marketplacePolicy.ts', {});
  const pendingIntent = load('shared-core/src/domains/talent/pendingPitch.ts', { './api': {} }, { crypto: globalThis.crypto });
  const { NEW_LISTINGS_CLOSED } = load('shared-core/src/transport/errors.ts', { '../domains/onboarding/ahpra': { reportAhpraError: () => null } });
  const agreement = load('shared-core/src/marketplaceAgreement.ts', {});
  const sharedCore = { ...agreement, ...policy, ...pendingIntent, NEW_LISTINGS_CLOSED, getApiConfig: () => ({ baseURL: env.baseURL ?? 'https://api.test/api/v1' }) };
  const draftModule = load('frontend_mobile/features/parity/marketplaceDraft.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: store },
    '@chemisttasker/shared-core': sharedCore,
    './utils': utils,
  });
  const model = load('frontend_mobile/features/parity/marketplaceBrowseModel.ts', {});
  // Snapshot of durable state when a request leaves the app (persist-before-send checks).
  const persisted = () => ({ storage: new Map(storage), files: new Map(files) });
  const uriOf = parts => parts.map(part => typeof part === 'string' ? part : part.uri).join('/').replace(/([^:/])\/+/g, '$1/'); // keep the three slashes of file:///
  class HarnessFile {
    constructor(...parts) { this.uri = uriOf(parts); }
    get exists() { return files.has(this.uri) || (!this.uri.startsWith('file:///document/') && !purged.has(this.uri)); }
    get name() { return this.uri.split('/').pop(); }
    get size() { return (files.get(this.uri) ?? 'real-bytes').length; }
    read() { if (files.has(this.uri)) return files.get(this.uri); if (!this.exists) throw Error('Missing file ' + this.uri); return 'real-bytes'; }
    create() { files.set(this.uri, files.get(this.uri) ?? ''); }
    write(content) { files.set(this.uri, typeof content === 'string' ? content : Buffer.from(content).toString()); }
    copy(destination) { files.set(destination.uri, this.read()); }
    move(destination) { this.copy(destination); files.delete(this.uri); this.uri = destination.uri; }
    delete() { files.delete(this.uri); }
    async bytes() { return new Uint8Array(Buffer.from(this.read())); }
    bytesSync() { return new Uint8Array(Buffer.from(this.read())); }
    async text() { return this.read(); }
    textSync() { return this.read(); }
    async base64() { return Buffer.from(this.read()).toString('base64'); }
  }
  class HarnessDirectory {
    constructor(...parts) { this.uri = uriOf(parts).replace(/\/?$/, '/'); }
    get exists() { return true; }
    create() {}
    delete() { for (const uri of [...files.keys()]) if (uri.startsWith(this.uri)) files.delete(uri); }
    list() { return [...files.keys()].filter(uri => uri.startsWith(this.uri)).map(uri => new HarnessFile(uri)); }
  }
  const fileSystem = { File: HarnessFile, Directory: HarnessDirectory,
    Paths: { document: new HarnessDirectory('file:///document/'), cache: new HarnessDirectory('file:///cache/') } };
  // RN FormData accepts {uri,name,type} parts as well as Blobs; record both.
  class HarnessFormData {
    constructor() { this.parts = []; }
    append(name, value, filename) { this.parts.push({ name, value, filename }); }
    get(name) { return this.parts.find(part => part.name === name)?.value ?? null; }
  }
  async function bytesOf(value) {
    if (value && typeof value.text === 'function' && !(value instanceof HarnessFile)) return value.text();
    const uri = value?.uri;
    if (!uri) return null;
    if (files.has(uri)) return files.get(uri);
    return uri.startsWith('file:///document/') || purged.has(uri) ? null : 'real-bytes';
  }
  function queue(method, next) {
    if (!responses.has(method)) responses.set(method, []);
    responses.get(method).push(next);
  }
  async function take(method, defaultValue) {
    const pending = responses.get(method);
    if (!pending?.length) return defaultValue;
    const value = pending.shift();
    if (value && value.promise) return value.promise;
    if (value instanceof Error) throw value;
    return value;
  }
  const api = {
    listListings: async query => { calls.push({ step: 'listings', owner: env.user?.id, query }); return take('listings', { results: [], count: 0, next: null }); },
    listCategories: async () => take('categories', []),
    lookupCatalogue: async query => { calls.push({ step: 'lookup', owner: env.user?.id, query }); return take('lookup', { results: [] }); },
    getListingOptions: async () => ({
      can_trade_personally: true, can_trade_for_pharmacy: true, blockers: [],
      eligible_pharmacies: [{ id: 11, label: 'Tom A' }],
      role_code: env.user?.role || '', personal_categories: [], pharmacy_categories: [],
      role_guidance: [], seller_policy_version: 'v1',
    }),
    createListing: async body => {
      calls.push({ step: 'create', owner: env.user?.id, body, persisted: persisted() });
      return commit(await take('create', { id: 'a1111111-1111-4111-8111-111111111111', version: 1 }));
    },
    updateListing: async (id, body, key) => {
      calls.push({ step: 'update', owner: env.user?.id, id, body, key, persisted: persisted() });
      return commit(await take('update', { id, version: body.expected_version + 1 }), id);
    },
    updateAudience: async (id, body, key) => {
      calls.push({ step: 'audience', owner: env.user?.id, id, body, key, persisted: persisted() });
      return commit(await take('audience', { version: body.expected_version + 1 }), id);
    },
    uploadImage: async (id, body, key) => {
      calls.push({ step: 'upload', owner: env.user?.id, id, form: body, key, persisted: persisted(), bytes: bytesOf(body?.get?.('image')) }); // promise: keeps the original await timing
      const image = await take('upload', { id: 17, moderation_status: 'PENDING' });
      serverImages.add(image.id);
      return image;
    },
    // Non-mutating read of the seller's listings (a pending submit is read back before any resend).
    // Default: the committed listings of this account (queue 'dashboard' rows, or edit `server`, to override).
    getDashboard: async () => {
      calls.push({ step: 'dashboard', owner: env.user?.id });
      return take('dashboard', [...server.values()].filter(row => row.owner === env.user?.id).map(({ owner, ...row }) => row));
    },
    deleteImage: async id => { calls.push({ step: 'delete', id }); const result = await take('delete', undefined); serverImages.delete(id); return result; },
    actOnListing: async (id, action, version, key) => {
      calls.push({ step: 'submit', owner: env.user?.id, id, action, version, key, persisted: persisted(), images: [...serverImages] });
      return commit(await take('submit', { publication_status: 'PUBLISHED', version: version + 1 }), id);
    },
  };
  function commit(result, id = result?.id) {
    if (id == null || !result) return result;
    const row = server.get(String(id)) ?? { id: String(id), owner: env.user?.id, publication_status: 'DRAFT' };
    server.set(String(id), { ...row, ...(result.version != null ? { version: result.version } : {}),
      ...(result.publication_status ? { publication_status: result.publication_status } : {}) });
    return result;
  }
  const widgets = Object.fromEntries(
    ['ActionButtons', 'ChoiceChips', 'DataRow', 'EmptyState', 'Field', 'InfoNote',
      'MetricGrid', 'ParityPage', 'Section'].map(name => [name, name]));
  widgets.palette = { muted: '#444' };
  const router = {
    replace: destination => nav.push(['replace', destination, env.user?.id]),
    push: destination => nav.push(['push', destination, env.user?.id]),
  };
  const mockedFetch = async uri => {
    calls.push({ step: 'local-fetch', owner: env.user?.id, uri });
    if (files.has(uri)) { const value = files.get(uri); return { blob: async () => new Blob([value], { type: 'image/jpeg' }) }; }
    if (purged.has(uri) || String(uri).startsWith('file:///document/')) throw Error('File no longer available: ' + uri);
    const queue = fetchQueue.get(uri) || [];
    if (!queue.length) return { blob: async () => new Blob(['real-bytes'], { type: 'image/jpeg' }) };
    const response = queue.shift();
    if (response && response.promise) return response.promise;
    if (response instanceof Error) throw response;
    return response;
  };
  function queueLocal(uri, response) {
    if (!fetchQueue.has(uri)) fetchQueue.set(uri, []);
    fetchQueue.get(uri).push(response);
  }
  const module = load('frontend_mobile/features/parity/marketplace.tsx', {
    react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Image: 'Image', View: 'View' },
    'react-native-paper': { Button: 'Button',
      Card: { Content: 'CardContent', Actions: 'CardActions' },
      Chip: 'Chip', IconButton: 'IconButton', Searchbar: 'Searchbar', Text: 'Text' },
    '@/components/security/GuardedModal': {
      GuardedDatePickerInput: 'DatePicker', GuardedTimePickerModal: 'TimePicker',
    },
    'expo-router': { useLocalSearchParams: () => env.params, useRouter: () => router },
    'expo-image-picker': { launchImageLibraryAsync: async () => {
      calls.push({ step: 'photo-picker', owner: env.user?.id });
      const pending = photoQueue.shift();
      return pending?.promise ? pending.promise : pending || { canceled: true };
    } },
    '@/config/api': { chemistTaskerApi: { marketplace: api } },
    '@/context/AuthContext': { useAuth: () => ({ user: env.user }) },
    '@/constants/tokens': require('./tokens-fixture.cjs'),
    '@/utils/authSession': { getSessionGeneration: () => env.generation || 0 },
    '@chemisttasker/shared-core': sharedCore,
    'expo-file-system': fileSystem,
    './ParityUI': widgets,
    '@/components/ui/ContentState': { ContentState: 'ContentState' },
    './utils': utils,
    './marketplaceDraft': draftModule,
    './marketplaceBrowseModel': model,
    './MarketplaceAccessResolution': { MarketplaceAccessResolution: 'MarketplaceAccessResolution' },
  }, { fetch: mockedFetch, FormData: HarnessFormData, crypto: globalThis.crypto });
  const mineRoute = load('frontend_mobile/app/marketplace/mine/index.tsx', {
    react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/features/parity/marketplace': module,
  }).default;
  const exchangeRoute = load('frontend_mobile/app/marketplace/exchanges/[id].tsx', {
    react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/features/parity/marketplace': module,
  }).default;
  // Native stack screens remain mounted after another route is pushed.
  function Stack() { return env.stack.map(screen => jsx(module.MarketplaceParityScreen, { screen }, screen)); }
  const component = () => env.stack ? Stack : env.screen === 'mine' ? mineRoute : env.screen === 'exchange-detail' ? exchangeRoute : module.MarketplaceParityScreen;
  async function render() { return scheduler.settled(component(), { screen: env.screen }); }
  const currentNodes = () => scheduler.render(component(), { screen: env.screen });
  function button(label) {
    const nodes = currentNodes();
    const match = nodes.find(node => node.type === 'Button' &&
      String(node.props.children ?? '').trim() === label);
    assert.ok(match, 'Missing real ReviewStep action ' + label);
    assert.notEqual(match.props.disabled, true, 'disabled action: ' + label);
    return match;
  }
  function click(label) { button(label).props.onPress(); }
  function clickSameRender(label, count = 2) {
    const action = button(label).props.onPress;
    for (let i = 0; i < count; i++) action();
  }
  async function setDraft(scope, patch) {
    const value = { ...draftModule.emptyMarketplaceDraft(),
      seller_context: 'PERSONAL', pharmacy: null, category: 7,
      category_name: 'Books', mode: 'SELL', title: 'Used textbook',
      description: 'Clean condition book', condition: 'GOOD', quantity: 1,
      unit: 'item', amount: '45.00', desired_swap: '', suburb: 'Brisbane', state: 'QLD',
      postcode: '4000', allowed_buyer_roles: ['PHARMACIST'],
      image_uris: ['file:///photo-1'], uploaded_image_uris: [], ...patch,
    };
    await draftModule.saveMarketplaceDraft(String(scope), value);
    return value;
  }
  async function getDraft(scope) { return draftModule.loadMarketplaceDraft(String(scope)); }
  const callsOf = step => calls.filter(call => call.step === step);
  const pauseNextWrite = () => { const gate = deferred(); writeBarriers.push(gate); return gate; };
  const pauseNextRead = () => { const gate = deferred(); readBarriers.push(gate); return gate; };
  const queuePhoto = next => photoQueue.push(next);
  // The OS cleared the picker's temporary file: only a durable app copy remains readable.
  const purgeLocal = uri => purged.add(uri);
  const restart = () => { scheduler.unmount(); return createMarketplace({ storage, files, purged, server, failingReads }); };
  // Storage reads of any key containing `part` throw until `failingReads.delete(part)`.
  const failReads = part => failingReads.add(part);
  return { scheduler, env, storage, calls, nav, queue, queueLocal, pauseNextWrite, api, server, failReads, failingReads,
    render, currentNodes, button, click, clickSameRender, setDraft, getDraft, callsOf, deferred, queuePhoto,
    pauseNextRead, draftModule, files, purgeLocal, restart, bytesOf,
    unmount: scheduler.unmount, flush: scheduler.flush };
}
module.exports = { createMarketplace, deferred, createScheduler, createLoader, load };

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
export const tick = () => new Promise(resolve => setImmediate(resolve));
const source = relative => new URL(relative, import.meta.url);
export const textOf = value => value == null || typeof value === 'boolean' ? '' : typeof value !== 'object' ? String(value)
  : Array.isArray(value) ? value.map(textOf).join(' ') : textOf(value.props?.children);
const flatten = value => value == null || typeof value !== 'object' ? [] : Array.isArray(value) ? value.flatMap(flatten)
  : [value, ...flatten(value.props?.children), ...flatten(value.props?.control)];

// Shipped TSX and the real shared controller execute; only browser rendering,
// network, session authority, timers and peripheral route components are replaced.
export function page(file, { name = 'default', props = {}, ...overrides } = {}) {
  const state = [], cleanup = [], effects = [], requests = [], listeners = new Map(), timers = new Map();
  let cursor = 0, tree, dirty = false, mounted = true, lateWrites = 0, nextTimer = 0, nextUuid = 0;
  const env = {
    generation: 1,
    auth: { user: { id: 11, role: 'PHARMACIST', is_mobile_verified: true }, adminAssignments: [], activeAdminAssignmentId: null,
      isLoading: false, isAdminUser: false, hasCapability: () => false },
    params: new URLSearchParams(), routeParams: {},
    location: { pathname: '/dashboard/booking-cancellations', search: '', hash: '' },
    ahpra: { loading: false, summary: { state: 'ok', frozen: false }, refusal: null, clearRefusal() {} },
    navigator: { onLine: true, clipboard: { async writeText(value) { env.copied.push(value); } } },
    copied: [], navigations: [], ...overrides,
  };
  const hooks = {
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot(); },
    useState(initial) {
      const i = cursor++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], value => {
        if (!mounted) { lateWrites++; return; }
        const next = typeof value === 'function' ? value(state[i]) : value;
        if (!Object.is(state[i], next)) { state[i] = next; dirty = true; }
      }];
    },
    useId() { return 'fixture-id-' + cursor++; },
    useRef(initial) { const i = cursor++; return state[i] ??= { current: initial }; },
    useEffect(effect, deps = []) {
      const i = cursor++, previous = state[i];
      if (!previous || deps.some((value, index) => !Object.is(value, previous[index]))) {
        state[i] = deps; effects.push(() => { cleanup[i]?.(); cleanup[i] = effect(); });
      }
    },
    useMemo(make, deps) {
      const i = cursor++, previous = state[i];
      if (!previous || deps.some((value, index) => !Object.is(value, previous.deps[index]))) state[i] = { value: make(), deps };
      return state[i].value;
    },
    useCallback(fn, deps) { return hooks.useMemo(() => fn, deps); },
  };
  const runtime = { jsx: (type, props, key) => ({ type, props, key }), jsxs: (type, props, key) => ({ type, props, key }), Fragment: 'Fragment' };
  const window = { location: { origin: 'https://synthetic.example.test', replace: value => env.navigations.push(value) },
    addEventListener(name, callback) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(callback); },
    removeEventListener(name, callback) { listeners.get(name)?.delete(callback); } };
  const schedule = callback => { const id = ++nextTimer; timers.set(id, callback); return id; };
  const clear = id => timers.delete(id);
  const transport = (path, options = {}) => new Promise((resolve, reject) => requests.push({ path, options,
    body: options.body ? JSON.parse(options.body) : undefined, resolve, reject }));
  const cache = new Map();
  let shared;
  const imports = {
    react: hooks, 'react/jsx-runtime': runtime,
    '@mui/material': new Proxy({}, { get: (_target, key) => String(key) }),
    'react-router-dom': { Link: 'Link', Navigate: 'Navigate', useParams: () => env.routeParams,
      useSearchParams: () => [env.params, value => { env.params = value; }], useLocation: () => env.location,
      useNavigate: () => value => env.navigations.push(value) },
  };
  const load = url => {
    const key = String(url);
    if (cache.has(key)) return cache.get(key);
    const output = ts.transpileModule(readFileSync(url, 'utf8'), {
      fileName: fileURLToPath(url),
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
    const exports = {};
    cache.set(key, exports);
    const resolve = id => {
      if (id in imports) return imports[id];
      if (id === '@chemisttasker/shared-core') return { ...shared, hasOrganizationAccess: () => false, ...env.shared };
      if (id.endsWith('/transport/application')) return { fetchApi: transport };
      if (id.endsWith('/contexts/AuthContext')) return { useAuth: () => env.auth };
      if (id.endsWith('/contexts/AhpraContext')) return { useAhpra: () => env.ahpra };
      if (id.endsWith('/components/RouteAccessDenied')) return { default: 'RouteAccessDenied', __esModule: true };
      if (id.endsWith('/shared/browser-session')) {
        const browser = load(source('../../../landing_next/shared/browser-session.ts'));
        return { ...browser, getSessionGeneration: () => env.generation };
      }
      if (id.endsWith('/FinanceWorkspace')) return { default: 'FinanceWorkspace', __esModule: true };
      if (id.endsWith('/FinanceTheme')) return { default: 'FinanceTheme', __esModule: true };
      if (id.endsWith('/components/PublicRouteBridge')) return { publicSiteHomeUrl: () => 'https://public.synthetic.example.test/' };
      if (id.startsWith('@mui/material/')) return { default: id.split('/').slice(-1)[0], __esModule: true };
      if (id === 'lucide-react') return new Proxy({}, { get: (_target, key) => String(key) });
      if (id === './MemberWorkReview' || id === './AhpraStatus' || id === './RouteAccessDenied') return { default: id.slice(2), __esModule: true };
      if (id.startsWith('.')) {
        const base = new URL(id, url);
        for (const suffix of ['', '.ts', '.tsx']) { const path = new URL(base.href + suffix); if (existsSync(path) && /\.[cm]?[jt]sx?$/.test(path.pathname)) return load(path); }
      }
      return require(id);
    };
    const expose = key === String(source(file)) && name !== 'default' && /^[A-Za-z_$][\w$]*$/.test(name)
      ? `\nexports[${JSON.stringify(name)}] = ${name};` : '';
    new Function('require', 'exports', 'window', 'navigator', 'crypto', 'setTimeout', 'clearTimeout', output + expose)(
      resolve, exports, window, env.navigator, { randomUUID: () => `11111111-1111-4111-8111-${String(++nextUuid).padStart(12, '0')}` }, schedule, clear);
    return exports;
  };
  shared = load(source('../../../../shared-core/src/domains/shifts/cancellations.ts'));
  Object.assign(shared, load(source('../../../../shared-core/src/domains/shifts/remainingWork.ts')));
  Object.assign(shared, load(source('../../../../shared-core/src/domains/shifts/postingWindow.ts')));
  Object.assign(shared, load(source('../../../../shared-core/src/utils/asyncScope.ts')));
  Object.assign(shared, load(source('../../../../shared-core/src/constants/capabilities.ts')));
  Object.assign(shared, load(source('../../../../shared-core/src/transport/errors.ts')));
  const component = load(source(file))[name];
  const render = () => {
    for (let i = 0; i < 12; i++) {
      dirty = false; cursor = 0; tree = component(props);
      while (effects.length) effects.shift()();
      if (!dirty) return tree;
    }
    throw new Error('Component did not settle');
  };
  const nodes = type => flatten(tree).filter(node => (typeof node.type === 'function' ? node.type.name : node.type) === type).map(node => node.props);
  const button = label => { const result = nodes('Button').find(node => textOf(node.children).replace(/\s+/g, ' ').trim() === label); assert.ok(result, `Missing button ${label}; ${textOf(tree)}`); return result; };
  const api = {
    env, requests, render, nodes, button, get shared() { return shared; }, get tree() { return tree; }, get text() { return textOf(tree); }, get lateWrites() { return lateWrites; },
    change(label, value) { const field = nodes('TextField').find(node => node.label === label); assert.ok(field, label); field.onChange({ target: { value } }); render(); },
    press(label) { const item = button(label); assert.equal(Boolean(item.disabled), false, `${label} is disabled`); item.onClick?.(); render(); },
    check(label, checked = true) { const field = nodes('FormControlLabel').find(node => node.label === label); assert.ok(field, label); field.control.props.onChange({}, checked); render(); },
    async resolve(index, data) { requests[index].resolve(data); await tick(); render(); },
    async reject(index, error) { requests[index].reject(error); await tick(); render(); },
    event(name) { for (const fn of listeners.get(name) ?? []) fn(); render(); },
    slow() { for (const fn of [...timers.values()]) fn(); render(); },
    unmount() { mounted = false; for (const fn of cleanup) fn?.(); },
    load,
  };
  render();
  return api;
}

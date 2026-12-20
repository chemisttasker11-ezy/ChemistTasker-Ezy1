import * as slotDisplay from '../../utils/slotDisplay';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { createAsyncScope } from '../../utils/asyncScope';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const nodes = (tree: any, type: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];
const existing = { id: 9, date: '2027-01-12', start_time: '22:00', end_time: '02:00', is_all_day: false };

function screen(platform: string, api: any, online = true) {
  const state: any[] = [], effects: Array<() => void> = [], cleanups: Array<() => void> = [];
  let index = 0;
  const react = {
    useState(initial: any) { const id = index++; if (!(id in state)) state[id] = initial; return [state[id], (value: any) => { state[id] = typeof value === 'function' ? value(state[id]) : value; }]; },
    useRef(initial: any) { return state[index++] ??= { current: initial }; },
    useEffect(fn: () => any, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanups[id]?.(); cleanups[id] = fn(); }); state[id] = deps; },
  };
  const file = platform === 'web' ? '../../../../frontend_web/src/features/workforce/PharmacyUnavailability.tsx' : '../../../../frontend_mobile/features/workforce/PharmacyUnavailability.tsx';
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020,
  } }).outputText;
  const ui = new Proxy({}, { get: (_target, key) => key });
  const exports: any = {};
  new Function('exports', 'require', 'navigator', code)(exports, (name: string) => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (['@mui/material', 'react-native', 'react-native-paper', '@/features/parity/ParityUI'].includes(name)) return ui;
    if (name === '@react-native-community/netinfo') return { default: { fetch: async () => ({ isConnected: online }) } };
    if (name === '@chemisttasker/shared-core') return { ...slotDisplay, createAsyncScope, pharmacyUnavailability: api };
    throw new Error(`Unmocked component import: ${name}`);
  }, { onLine: online });
  const render = () => { index = 0; const tree = (exports.default || exports.PharmacyUnavailability)({ pharmacyId: 7 }); while (effects.length) effects.shift()!(); return tree; };
  const button = (label: string) => { const node = nodes(render(), 'Button').find(row => row.children === label); if (!node) throw new Error(label); return node; };
  return { render, button, unmount() { cleanups.forEach(fn => fn?.()); },
    press(label: string) { const row = button(label); if (!row.disabled) (row.onClick || row.onPress)(); },
    date(value: string) { const row = nodes(render(), platform === 'web' ? 'TextField' : 'Field')[0]; if (row.onChange) row.onChange({ target: { value } }); else row.onChangeText(value); },
  };
}

const api = (overrides = {}) => ({ teams: async () => [{ id: 7, name: 'Own team', timezone: 'Australia/Brisbane' }],
  list: async () => [existing], create: async () => ({}), remove: async () => ({}), ...overrides });

describe('real pharmacy unavailable times controls', () => {
  it.each(['web', 'mobile'])('%s confirms the selected deletion and never removes on first click', async platform => {
    const deleted: number[] = [];
    const page = screen(platform, api({ remove: async (id: number) => { deleted.push(id); } }));
    page.render(); await tick(); page.press('My unavailable times'); page.press('Remove unavailable time');
    expect(deleted).toEqual([]); page.press('Keep time'); expect(deleted).toEqual([]);
    page.press('Remove unavailable time'); page.press('Confirm removal'); await tick();
    expect(deleted).toEqual([9]);
  });
  it.each(['web', 'mobile'])('%s keeps a failed entry and limits rapid saves to one current write', async platform => {
    let reject: (error: Error) => void = () => {};
    const calls: unknown[] = [];
    const page = screen(platform, api({ create: (body: unknown) => { calls.push(body); return new Promise((_resolve, fail) => { reject = fail; }); } }));
    page.render(); await tick(); page.press('My unavailable times'); page.date('2027-01-13');
    const save = page.button('Save unavailable time'); (save.onClick || save.onPress)(); (save.onClick || save.onPress)(); await tick();
    expect(calls).toEqual([{ pharmacy: 7, date: '2027-01-13', start_time: '00:00', end_time: '00:00', is_all_day: true }]);
    reject(new Error('Try again')); await tick();
    expect(JSON.stringify(page.render())).toContain('2027-01-13');
    expect(page.button('Save unavailable time').disabled).toBe(false);
  });
  it.each(['web', 'mobile'])('%s refuses offline writes and late controls after account/pharmacy unmount', async platform => {
    const writes: unknown[] = [];
    const calls = api({ create: async (body: unknown) => { writes.push(body); } });
    const offline = screen(platform, calls, false); offline.render(); await tick(); offline.press('My unavailable times'); offline.date('2027-01-13'); offline.press('Save unavailable time'); await tick();
    expect(writes).toEqual([]); expect(JSON.stringify(offline.render())).toContain('Reconnect');
    const page = screen(platform, calls); page.render(); await tick(); page.press('My unavailable times'); page.date('2027-01-13');
    const stale = page.button('Save unavailable time'); page.unmount(); (stale.onClick || stale.onPress)(); await tick();
    expect(writes).toEqual([]);
  });
  it.each(['web', 'mobile'])('%s never exposes the panel to a non-team worker', async platform => {
    let listed = false;
    const page = screen(platform, api({ teams: async () => [], list: async () => { listed = true; return [existing]; } }));
    page.render(); await tick(); expect(page.render()).toBeNull(); expect(listed).toBe(false);
  });
});

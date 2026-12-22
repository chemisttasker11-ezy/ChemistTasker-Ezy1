import * as slotDisplay from '../../utils/slotDisplay';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { availabilityDateOffValues, availabilityToday, isSavedDateOff } from './availabilityDatesOff';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const off = { id: 8, date: '2030-01-02', isUnavailable: true, updatedAt: '2026-11-30T10:00:00Z' };
const regular = { id: 1, date: '2030-01-01', isUnavailable: false, updatedAt: off.updatedAt };
const nodes = (tree: any, type: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];

function screen(platform: string, api: any) {
  const state: any[] = [], effects: Array<() => void> = [], cleanups: Array<() => void> = [];
  let index = 0, session = 1, identity = 7, changes = 0, uuid = 0, focus: (() => any) | null = null;
  const react: any = {
    useState(initial: any) { const id = index++; if (!(id in state)) state[id] = typeof initial === 'function' ? initial() : initial; return [state[id], (value: any) => { state[id] = typeof value === 'function' ? value(state[id]) : value; }]; },
    useRef(initial: any) { return state[index++] ??= { current: initial }; },
    useCallback(fn: any, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((value, i) => value !== old.deps[i])) state[id] = { fn, deps }; return state[id].fn; },
    useEffect(fn: () => any, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanups[id]?.(); cleanups[id] = fn(); }); state[id] = deps; },
  };
  react.useLayoutEffect = react.useEffect;
  const file = platform === 'web' ? '../../../../frontend_web/src/features/talent/AvailabilityDatesOffPanel.tsx'
    : '../../../../frontend_mobile/roles/shared/availability/AvailabilityDatesOffPanel.tsx';
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
  } }).outputText;
  const ui = new Proxy({}, { get: (_target, key) => key });
  const exports: any = {};
  const crypto = { randomUUID: () => `d0bd89bc-9cc6-4c1a-9429-${String(++uuid).padStart(12, '0')}` };
  new Function('exports', 'require', 'window', 'crypto', code)(exports, (name: string) => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (['@mui/material', 'react-native', 'react-native-paper'].includes(name)) return ui;
    if (name === 'expo-router') return { useFocusEffect: (fn: any) => { focus = fn; react.useEffect(fn, [fn]); } };
    if (name === '@/features/parity/utils') return { idempotencyKey: crypto.randomUUID };
    if (name.includes('AuthContext')) return { useAuth: () => ({ user: { id: identity } }) };
    if (name.includes('browser-session') || name.includes('authSession')) return { getSessionGeneration: () => session };
    if (name === '@chemisttasker/shared-core') return { ...slotDisplay, availabilityDateOffValues, availabilityToday, isSavedDateOff, ...api };
    throw new Error(`Unmocked component import: ${name}`);
  }, { addEventListener(_event: any, fn: any) { focus = fn; }, removeEventListener() {} }, crypto);
  let readStatus = 'reading', readRevision = 0, writing = false, active = true, entries: any[] | null = null;
  const read = async () => {
    readStatus = 'reading';
    try {
      entries = await api.fetchUserAvailabilityService();
      readRevision++;
      readStatus = 'ready';
    } catch (failure: any) {
      if ([401, 403].includes(failure?.status)) { entries = null; readStatus = 'denied'; }
      else readStatus = 'failed';
    }
  };
  let webStarted = false;
  const render = () => {
    index = 0;
    let tree;
    if (platform === 'web') {
      if (!webStarted) { webStarted = true; focus = read; void read(); }
      tree = exports.default({ entries, readStatus, readRevision, writing,
        beginWrite() {
          if (!active || readStatus !== 'ready' || writing) return null;
          writing = true;
          return () => { writing = false; };
        },
        onRefresh: async () => { changes++; await read(); },
        onManualRefresh: read,
        onAccessDenied: () => { entries = null; readStatus = 'denied'; },
      });
    } else {
      const parent = exports.default({ onChanged: () => { changes++; } });
      tree = parent.type(parent.props);
    }
    while (effects.length) effects.shift()!();
    return tree;
  };
  const button = (label: string) => { const node = nodes(render(), 'Button').find(row => row.children === label); if (!node) throw new Error(`Missing ${label}`); return node; };
  const press = (node: any) => (node.onClick || node.onPress)();
  return { render, button, press, get changes() { return changes; },
    date(value: string) { const input = nodes(render(), platform === 'web' ? 'TextField' : 'TextInput')[0]; input.onChange ? input.onChange({ target: { value } }) : input.onChangeText(value); },
    focus() { focus?.(); }, logout() { identity = 8; session++; },
    unmount() { active = false; cleanups.forEach(fn => fn?.()); },
  };
}

describe('actual dates-off controls', () => {
  it.each(['web', 'mobile'])('%s saves one canonical whole date through the durable existing endpoint', async platform => {
    const writes: any[] = [];
    const ui = screen(platform, { fetchUserAvailabilityService: async () => [regular],
      submitOfflineAvailabilityChange: async (body: any) => { writes.push(body); return { request_id: body.request_id, operation: body.operation, id: 9 }; } });
    ui.render(); await tick(); ui.date('2030-01-03');
    const add = ui.button('Add date off'); ui.press(add); ui.press(add); await tick();
    expect(writes).toHaveLength(1); expect(writes[0].operation).toBe('create');
    expect(writes[0].values).toEqual(availabilityDateOffValues('2030-01-03'));
    expect(writes[0].observed_at).toMatch(/Z$/); expect(ui.changes).toBe(1);
    expect(JSON.stringify(ui.render())).not.toContain('2030-01-01');
  });
  it.each(['web', 'mobile'])('%s preserves an uncertain operation across focus refresh and retries the identical request', async platform => {
    const writes: any[] = [];
    const ui = screen(platform, { fetchUserAvailabilityService: async () => [],
      submitOfflineAvailabilityChange: async (body: any) => { writes.push(body); throw { status: 503 }; } });
    ui.render(); await tick(); ui.date('2030-01-03'); ui.press(ui.button('Add date off')); await tick();
    ui.focus(); await tick();
    expect(ui.button('Add date off').disabled).toBe(true);
    ui.press(ui.button('Retry saved change')); await tick();
    expect(writes).toHaveLength(2); expect(writes[1]).toEqual(writes[0]); expect(ui.changes).toBe(0);
    const retained = ui.button('Retry saved change'); ui.logout(); ui.press(retained); expect(writes).toHaveLength(2);
  });
  it.each(['web', 'mobile'])('%s requires confirmation and the current row version before removing a date off', async platform => {
    const writes: any[] = [];
    const ui = screen(platform, { fetchUserAvailabilityService: async () => [regular, off],
      submitOfflineAvailabilityChange: async (body: any) => { writes.push(body); return { ...body }; } });
    ui.render(); await tick(); ui.press(ui.button('Remove')); expect(writes).toEqual([]);
    ui.press(ui.button('Confirm remove date off')); await tick();
    expect(writes).toHaveLength(1); expect(writes[0]).toMatchObject({ operation: 'delete', id: off.id, expected_updated_at: off.updatedAt });
    expect(writes[0]).not.toHaveProperty('values'); expect(ui.changes).toBe(1);
  });
  it.each(['web', 'mobile'])('%s reauthorizes on focus, clears denied private data and rejects old retained controls', async platform => {
    let reads = 0, writes = 0;
    const ui = screen(platform, { fetchUserAvailabilityService: async () => { if (reads++) throw { status: 403 }; return [off]; },
      submitOfflineAvailabilityChange: async () => { writes++; } });
    ui.render(); await tick(); ui.press(ui.button('Remove')); const retained = ui.button('Confirm remove date off');
    ui.focus(); await tick(); expect(JSON.stringify(ui.render())).not.toContain(off.date);
    ui.press(retained); expect(writes).toBe(0); expect(ui.button('Add date off').disabled).toBe(true);
  });
  it.each(['web', 'mobile'])('%s discards stale confirmation after a refreshed version and after unmount', async platform => {
    let writes = 0;
    const ui = screen(platform, { fetchUserAvailabilityService: async () => [off], submitOfflineAvailabilityChange: async () => { writes++; } });
    ui.render(); await tick(); ui.press(ui.button('Remove')); const old = ui.button('Confirm remove date off');
    ui.focus(); await tick(); ui.render(); ui.press(old); expect(writes).toBe(0);
    ui.press(ui.button('Remove')); const current = ui.button('Confirm remove date off'); ui.unmount(); ui.press(current);
    expect(writes).toBe(0);
  });
  it.each(['web', 'mobile'])('%s rejects malformed dates and requires refresh after a server version conflict', async platform => {
    const writes: any[] = [];
    const ui = screen(platform, { fetchUserAvailabilityService: async () => [],
      submitOfflineAvailabilityChange: async (body: any) => { writes.push(body); throw { status: 409 }; } });
    ui.render(); await tick(); ui.date('2030-02-30'); ui.press(ui.button('Add date off')); expect(writes).toEqual([]);
    ui.date('2030-01-03'); ui.press(ui.button('Add date off')); await tick();
    expect(writes).toHaveLength(1); expect(ui.button('Add date off').disabled).toBe(true);
    expect(nodes(ui.render(), 'Button').some(row => row.children === 'Retry saved change')).toBe(false);
    expect(JSON.stringify(ui.render())).toContain(platform === 'web' ? 'Refresh saved availability' : 'Refresh your saved dates');
  });
});

import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { createAsyncScope } from '../../utils/asyncScope';
import { correctionContextLines, correctionMoment } from './correctionRequests';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const nodes = (tree: any, type: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];
const words = (value: any): string => Array.isArray(value) ? value.map(words).join('') : value?.props ? words(value.props.children) : String(value ?? '');
const context = { date: '2026-11-17', pharmacy_name: 'Historical pharmacy', pharmacy_id: 7, worker_id: 9,
  worker_name: 'Worker', timezone: 'Australia/Perth', revision_number: 3, assignment_id: 71, session_id: 81,
  actual_start: '2026-11-17T00:00:00Z', actual_end: '2026-11-17T08:00:00Z',
  rostered_start: '2026-11-17T00:00:00Z', rostered_end: '2026-11-17T08:00:00Z', shift_id: 11, slot_id: 12 };
const event = { event_id: 901, event_type: 'CLOCK_OUT', original_timestamp: '2026-11-17T08:00:00Z', effective_timestamp: '2026-11-17T08:00:00Z', correction_id: null };
const request = { id: 17, request_key: '00000000-0000-4000-8000-000000000001', revision_number: 3,
  context: { ...context, event }, body: 'My finish was later.', status: 'OPEN', manager_response: '', kind: 'GENERAL' };
const workspace = () => ({ timesheet_id: 31, worker_id: 9, revision_number: 3, can_request: true,
  can_decide: false, unavailable_reason: '', contexts: [{ key: 'a'.repeat(64), context, events: [event] }], requests: [] as any[] });

function screen(platform: string, options: any = {}) {
  const state: any[] = [], effects: Array<() => void> = [], cleanups: Array<() => void> = [];
  let index = 0;
  const env = { user: { id: 9 }, session: 0, online: true, sheet: 31, revision: 3, manager: false, ...options.env };
  let data = options.data || workspace();
  const calls: any[] = [], decisions: any[] = [];
  const api = {
    getCorrectionRequests: options.get || (async () => data),
    requestTimesheetCorrection: async (id: number, payload: any) => {
      calls.push([id, payload]);
      if (options.write) return options.write(id, payload);
      data = { ...data, requests: [{ ...request, request_key: payload.request_key, body: payload.body }] };
      return data.requests[0];
    },
    decideTimesheetCorrection: async (...args: any[]) => { decisions.push(args); if (options.decide) return options.decide(...args); return request; },
  };
  const react = {
    useState(initial: any) { const id = index++; if (!(id in state)) state[id] = initial; return [state[id], (value: any) => { state[id] = typeof value === 'function' ? value(state[id]) : value; }]; },
    useRef(initial: any) { return state[index++] ??= { current: initial }; },
    useEffect(fn: () => any, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanups[id]?.(); cleanups[id] = fn(); }); state[id] = deps; },
  };
  const file = platform === 'web' ? '../../../../frontend_web/src/features/workforce/TimesheetCorrectionRequests.tsx'
    : '../../../../frontend_mobile/roles/shared/timesheets/TimesheetCorrectionRequests.tsx';
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020,
  } }).outputText;
  const ui = new Proxy({}, { get: (_target, key) => key });
  const exports: any = {};
  new Function('exports', 'require', 'navigator', 'crypto', code)(exports, (name: string) => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (['@mui/material', 'react-native', 'react-native-paper'].includes(name)) return ui;
    if (name === '@react-native-community/netinfo') return { default: { fetch: options.connection || (async () => ({ isConnected: env.online })) } };
    if (name.endsWith('/AuthContext')) return { useAuth: () => ({ user: env.user }) };
    if (name === '@/features/parity/utils') return { idempotencyKey: () => request.request_key };
    if (name === '@/constants/tokens') return { colors: {}, themed: (light: string) => light };
    if (name === '@chemisttasker/shared-core') return { createAsyncScope, workforce: api, correctionContextLines, correctionMoment,
      getApiConfig: () => ({ getSessionGeneration: () => env.session }) };
    throw new Error(`Unmocked component import: ${name}`);
  }, { get onLine() { return env.online; } }, { randomUUID: () => request.request_key });
  const render = () => { index = 0; const tree = exports.default({ timesheetId: env.sheet, revisionNumber: env.revision, managerMode: env.manager }); while (effects.length) effects.shift()!(); return tree; };
  const button = (label: string) => { const node = nodes(render(), 'Button').find(row => words(row.children) === label); if (!node) throw new Error(label); return node; };
  const field = (label: string, value?: string) => {
    const row = nodes(render(), platform === 'web' ? 'TextField' : 'TextInput').find(row => row.label === label);
    if (!row) throw new Error(`Missing field: ${label}`);
    if (value !== undefined) { if (row.onChange) row.onChange({ target: { value } }); else row.onChangeText(value); }
    return row;
  };
  return { env, calls, decisions, api, render, button, field,
    unmount() { cleanups.forEach(fn => fn?.()); },
    async press(label: string) { const row = button(label); if (!row.disabled) (row.onClick || row.onPress)(); await tick(); },
    choose() {
      if (platform === 'web') { field('Shift or attendance entry', 'a'.repeat(64)); field('Related attendance event', '901'); }
      else { nodes(render(), 'Chip').find(row => words(row.children).startsWith('2026-11-17'))!.onPress(); nodes(render(), 'Chip').find(row => words(row.children).startsWith('CLOCK OUT'))!.onPress(); }
      field('What needs correcting?', 'My finish was later.');
    },
  };
}

describe('real correction request controls', () => {
  it.each(['web', 'mobile'])('%s sends the chosen revision/shift/event and displays frozen historical context', async platform => {
    const page = screen(platform); page.render(); await tick(); page.choose(); await page.press('Send correction request');
    expect(page.calls).toEqual([[31, { request_key: request.request_key, revision_number: 3, context_key: 'a'.repeat(64), event_id: 901, kind: 'GENERAL', body: request.body }]]);
    expect(JSON.stringify(page.render())).toContain('Historical pharmacy');
    expect(JSON.stringify(page.render())).toContain('Australia/Perth');
    expect(JSON.stringify(page.render())).toContain('My finish was later.');
    expect(page.field('What needs correcting?').value).toBe('');
  });

  it.each(['web', 'mobile'])('%s preserves an uncertain request key and retries its exact payload once', async platform => {
    let reject: (error: any) => void = () => {};
    const page = screen(platform, { write: () => new Promise((_resolve, fail) => { reject = fail; }) });
    page.render(); await tick(); page.choose();
    const save = page.button('Send correction request'); (save.onClick || save.onPress)(); (save.onClick || save.onPress)(); await tick();
    expect(page.calls).toHaveLength(1); reject(new Error('Network response lost')); await tick();
    expect(page.field('What needs correcting?').value).toBe(request.body);
    expect(page.field('What needs correcting?').disabled).toBe(true);
    page.press('Retry same request'); await tick();
    expect(page.calls).toHaveLength(2); expect(page.calls[1]).toEqual(page.calls[0]);
    reject({ status: 409, payload: { detail: 'Refresh the changed timesheet.' } }); await tick();
    expect(page.field('What needs correcting?').disabled).toBe(false);
  });

  it.each(['web', 'mobile'])('%s refresh resolves an accepted request whose response was lost without creating another', async platform => {
    let recorded = false;
    const page = screen(platform, { get: async () => ({ ...workspace(), requests: recorded ? [request] : [] }),
      write: async () => { recorded = true; throw new Error('Reply lost'); } });
    page.render(); await tick(); page.choose(); await page.press('Send correction request');
    await page.press('Refresh requests');
    expect(page.calls).toHaveLength(1); expect(page.field('What needs correcting?').value).toBe('');
    expect(JSON.stringify(page.render())).toContain('Your request is recorded below.');
  });

  it.each(['web', 'mobile'])('%s refuses offline writes while retaining the note', async platform => {
    const page = screen(platform, { env: { online: false } }); page.render(); await tick(); page.choose(); await page.press('Send correction request');
    expect(page.calls).toEqual([]); expect(page.field('What needs correcting?').value).toBe(request.body);
    expect(JSON.stringify(page.render())).toContain('Reconnect');
  });

  it.each(['web', 'mobile'])('%s ignores captured controls after unmount, account/session and sheet switches', async platform => {
    for (const change of ['unmount', 'account', 'session', 'sheet']) {
      const page = screen(platform); page.render(); await tick(); page.choose();
      const stale = page.button('Send correction request');
      if (change === 'unmount') page.unmount();
      if (change === 'account') { page.env.user = { id: 77 }; page.render(); }
      if (change === 'session') page.env.session++;
      if (change === 'sheet') { page.env.sheet = 32; page.render(); }
      await (stale.onClick || stale.onPress)(); await tick(); expect(page.calls).toEqual([]);
    }
  });

  it.each(['web', 'mobile'])('%s clears private form data after a definitive permission denial', async platform => {
    const page = screen(platform, { write: async () => { throw { status: 403, payload: { detail: 'Access ended.' } }; } });
    page.render(); await tick(); page.choose(); await page.press('Send correction request');
    const tree = JSON.stringify(page.render()); expect(page.calls).toHaveLength(1);
    expect(tree).not.toContain(request.body); expect(tree).not.toContain('Historical pharmacy'); expect(tree).toContain('Access ended.');
  });

  it.each(['web', 'mobile'])('%s manager replies to the exact request and workers cannot see decision controls', async platform => {
    const data = { ...workspace(), can_request: false, can_decide: true, contexts: [], requests: [request] };
    const page = screen(platform, { data, env: { manager: true } }); page.render(); await tick();
    expect(page.button('Record as resolved').disabled).toBe(true); page.field('Response to request 17', 'Original clock-out reviewed.');
    await page.press('Record as resolved');
    expect(page.decisions).toEqual([[31, 17, { status: 'RESOLVED', manager_response: 'Original clock-out reviewed.' }]]);
    const own = screen(platform, { data: { ...data, can_decide: false } }); own.render(); await tick();
    expect(nodes(own.render(), 'Button').some(row => words(row.children) === 'Record as resolved')).toBe(false);
    expect(JSON.stringify(own.render())).toContain(request.body);
  });

  it.each(['web', 'mobile'])('%s late reads cannot expose the previous account or timesheet', async platform => {
    const replies: Array<(value: any) => void> = [];
    const page = screen(platform, { get: () => new Promise(resolve => replies.push(resolve)) });
    page.render(); page.env.user = { id: 77 }; page.env.sheet = 32; page.render();
    replies[0]({ ...workspace(), requests: [request] }); await tick();
    expect(JSON.stringify(page.render())).not.toContain(request.body);
    replies[1]({ ...workspace(), timesheet_id: 32, can_request: false, contexts: [] }); await tick();
    expect(JSON.stringify(page.render())).not.toContain('Historical pharmacy');
  });
});

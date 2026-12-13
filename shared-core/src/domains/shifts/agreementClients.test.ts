import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { agreementEmailStatus } from './agreements';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const nodes = (tree: any, name: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, name))
  : [...(tree.type === name ? [tree.props] : []), ...nodes(tree.props?.children, name)];
const agreement = { id: '11111111-1111-4111-8111-111111111111', offer_id: 12, version: 'accepted-version-123', worker_name: 'Private Worker', created_at: '2026-11-30T00:00:00Z', current: true, email_status: 'sent' };

function app(platform: string, api: any) {
  const state: any[] = [], effects: Array<() => void> = [], cleanups: Array<(() => void) | undefined> = [];
  let index = 0, account = 1, session = 1, downloads = 0, deletes = 0, writes = 0;
  const react = {
    useState(initial: any) { const id = index++; if (!(id in state)) state[id] = initial; return [state[id], (value: any) => { state[id] = value; }]; },
    useRef(initial: any) { return state[index++] ??= { current: initial }; },
    useEffect(fn: () => any, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanups[id]?.(); cleanups[id] = fn(); }); state[id] = deps; },
  };
  const path = platform === 'web' ? '../../../../frontend_web/src/pages/dashboard/shiftCenter/BookingAgreements.tsx' : '../../../../frontend_mobile/roles/shared/shifts/BookingAgreements.tsx';
  const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const ui = new Proxy({}, { get: (_target, key) => key === 'Dialog' ? Object.assign(() => {}, { Title: 'Title', ScrollArea: 'ScrollArea', Actions: 'Actions' }) : key });
  const exports: any = {};
  new Function('exports', 'require', 'URL', 'document', 'window', compiled)(exports, (name: string) => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (name === '@mui/material' || name === 'react-native-paper' || name === '@/components/ui/Dialog' || name === 'react-native') return ui;
    if (name === '@chemisttasker/shared-core') return { bookingAgreements: api, agreementEmailStatus, getApiConfig: () => ({ getSessionGeneration: () => session }) };
    if (name.endsWith('AuthContext')) return { useAuth: () => ({ user: { id: account } }) };
    if (name.endsWith('authSession')) return { getSessionGeneration: () => session };
    if (name.endsWith('nativeFileBytes')) return { nativeFileBytes: async (blob: Blob) => new Uint8Array(await blob.arrayBuffer()) };
    if (name === 'expo-file-system') return { Paths: { cache: 'cache' }, File: class { uri = 'private-file'; create() {} async write() { writes++; } delete() { deletes++; } } };
    if (name === 'expo-sharing') return { isAvailableAsync: async () => true, shareAsync: async () => { downloads++; } };
    throw new Error(name);
  }, { createObjectURL: () => 'blob:agreement', revokeObjectURL() {} }, { createElement: () => ({ click: () => { downloads++; } }) }, { setTimeout: (fn: () => void) => fn() });
  const render = () => { index = 0; const result = exports.BookingAgreements({ shiftId: 4 }); while (effects.length) effects.shift()!(); return result; };
  return { render, counts: () => ({ downloads, deletes, writes }), changeAccount() { account++; session++; render(); }, unmount: () => cleanups.forEach(fn => fn?.()),
    press(prefix: string) { const node = nodes(render(), 'Button').find(row => [row.children].flat().join('').startsWith(prefix)); if (!node) throw new Error(prefix); (node.onClick || node.onPress)(); },
  };
}

describe('agreement download controls', () => {
  it.each(['web', 'mobile'])('%s downloads the selected version and removes native temporary bytes', async platform => {
    const selected: string[] = [];
    const screen = app(platform, { list: async () => [agreement], pdf: async (id: string) => { selected.push(id); return new Blob(['%PDF-content'], { type: 'application/pdf' }); } });
    screen.press('Agreed terms PDF'); await tick(); screen.press('Download PDF'); await tick(); await tick();
    expect(selected).toEqual([agreement.id]);
    expect(screen.counts().downloads).toBe(1);
    expect(screen.counts().deletes).toBe(platform === 'mobile' ? 1 : 0);
  });
  it.each(['web', 'mobile'])('%s hides a previous account list and rejects late PDF responses', async platform => {
    let complete: (value: Blob) => void = () => {};
    const screen = app(platform, { list: async () => [agreement], pdf: () => new Promise(resolve => { complete = resolve; }) });
    screen.press('Agreed terms PDF'); await tick(); screen.press('Download PDF'); await tick();
    screen.changeAccount();
    expect(JSON.stringify(screen.render())).not.toContain('Private Worker');
    complete(new Blob(['%PDF-content'])); await tick(); await tick();
    expect(screen.counts()).toEqual({ downloads: 0, deletes: 0, writes: 0 });
  });
  it.each(['web', 'mobile'])('%s removes revoked document list and does not download', async platform => {
    const screen = app(platform, { list: async () => [agreement], pdf: async () => { throw Object.assign(new Error('Access revoked'), { status: 404 }); } });
    screen.press('Agreed terms PDF'); await tick(); screen.press('Download PDF'); await tick(); await tick();
    expect(JSON.stringify(screen.render())).not.toContain('Private Worker');
    expect(screen.counts().downloads).toBe(0);
  });
});

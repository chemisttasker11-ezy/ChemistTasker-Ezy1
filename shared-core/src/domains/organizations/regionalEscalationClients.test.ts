import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { regionalEscalationChoices, pharmacistAdvertisingMessage } from './regionalEscalation';

const tick = async () => { await Promise.resolve(); await Promise.resolve(); };
const nodes = (tree: any, type: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];
function harness() {
  const state: any[] = [], effects: any[] = [], cleanup: any[] = []; let cursor = 0;
  const react = {
    useRef(value: any) { return state[cursor++] ??= { current: value }; },
    useState(value: any) { const index = cursor++; if (!(index in state)) state[index] = typeof value === 'function' ? value() : value;
      return [state[index], (next: any) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }]; },
    useEffect(fn: any, deps: any[]) { const index = cursor++; if (!state[index] || deps.some((value, i) => value !== state[index][i])) effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); }); state[index] = deps; },
  };
  return { react, render(component: any, props: any) { cursor = 0; const tree = component(props); while (effects.length) effects.shift()(); return tree; }, unmount() { cleanup.forEach(fn => fn?.()); } };
}
function mount(platform: string) {
  const hooks = harness(), writes: any[] = [];
  let generation = 1, organizationId = 7, focused = true, appState = 'active', online = true;
  let resolveWrite: (value: any) => void = () => {}, rejectWrite: (reason: any) => void = () => {};
  const file = platform === 'web' ? '../../../../frontend_web/src/features/pharmacies/RegionalEscalationPolicy.tsx'
    : '../../../../frontend_mobile/roles/shared/pharmacies/RegionalEscalationPolicy.tsx';
  const output = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const exports: any = {};
  const dependencies: Record<string, any> = {
    react: hooks.react, '@mui/material': new Proxy({}, { get: (_, key) => key }),
    'react-native': { View: 'View', AppState: { get currentState() { return appState; }, addEventListener: () => ({ remove() {} }) } },
    'react-native-paper': new Proxy({}, { get: (_, key) => key }),
    '@react-navigation/native': { useIsFocused: () => focused },
    '@react-native-community/netinfo': { useNetInfo: () => ({ isConnected: online, isInternetReachable: online }) },
    '@chemisttasker/shared-core': {
      organizationPolicySessionIsCurrent() { const current = generation; return () => current === generation; },
      getRegionalEscalationPolicy(id: number) { return Promise.resolve({ organization_id: id, enabled: false, revision: 4, regions: ['north'] }); },
      setRegionalEscalationPolicy(...args: any[]) { writes.push(args); return new Promise((resolve, reject) => { resolveWrite = resolve; rejectWrite = reject; }); },
    },
  };
  new Function('exports', 'require', 'navigator', output)(exports, (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (name in dependencies) return dependencies[name]; throw new Error(name);
  }, { get onLine() { return online; } });
  const render = () => hooks.render(exports.default, { organizationId });
  const callback = (tree: any, label: string) => { const node = nodes(tree, 'Button').find(row => row.children === label); expect(node, label).toBeDefined(); return node.onClick || node.onPress; };
  return { render, callback, writes, unmount: hooks.unmount, resolve: (value: any) => resolveWrite(value), reject: (value: any) => rejectWrite(value),
    organization(id: number) { organizationId = id; }, session() { generation++; }, offline() { online = false; },
    blur() { focused = false; }, background() { appState = 'background'; } };
}

describe.each(['web', 'mobile'])('%s regional policy decisions', platform => {
  it('starts from recorded off state, submits exact revision, and fences duplicate clicks', async () => {
    const app = mount(platform); app.render(); await tick(); const tree = app.render();
    expect(JSON.stringify(tree)).toContain('Off');
    const click = app.callback(tree, 'Enable regional escalation'); click(); click();
    expect(app.writes).toEqual([[7, true, 4]]);
    app.resolve({ organization_id: 7, enabled: true, revision: 5, regions: ['north'] }); await tick();
    expect(JSON.stringify(app.render())).toContain('Disable regional escalation'); app.unmount();
  });
  it('requires a recorded refresh after uncertain outcome, keeping the old callback inert', async () => {
    const app = mount(platform); app.render(); await tick(); const click = app.callback(app.render(), 'Enable regional escalation');
    click(); app.reject(new Error('Connection interrupted')); await tick(); const tree = app.render();
    expect(JSON.stringify(tree)).toContain('Refresh the recorded policy');
    click(); expect(app.writes).toHaveLength(1);
    expect(nodes(tree, 'Button').some(row => row.children === 'Enable regional escalation')).toBe(false);
    app.callback(tree, 'Refresh regional policy')(); await tick();
    expect(JSON.stringify(app.render())).toContain('Enable regional escalation'); app.unmount();
  });
  it('rejects retained callbacks after org, session, unmount or offline changes', async () => {
    for (const change of ['organization', 'session', 'unmount', 'offline'] as const) {
      const app = mount(platform); app.render(); await tick(); const click = app.callback(app.render(), 'Enable regional escalation');
      if (change === 'organization') { app.organization(8); app.render(); } else app[change]();
      if (change === 'offline') app.render(); // Observed NetInfo hook update; invoke the retained old callback.
      click(); expect(app.writes, change).toHaveLength(0); app.unmount();
    }
  });
  it('ignores an old account or organization response', async () => {
    const app = mount(platform); app.render(); await tick(); app.callback(app.render(), 'Enable regional escalation')();
    app.organization(8); app.render(); await tick(); app.render();
    app.resolve({ organization_id: 7, enabled: true, revision: 5, regions: ['OLD_PRIVATE_REGION'] }); await tick();
    expect(JSON.stringify(app.render())).not.toContain('OLD_PRIVATE_REGION'); app.unmount();
  });
});
it('native policy callbacks do not mutate after blur or background', async () => {
  for (const state of ['blur', 'background'] as const) {
    const app = mount('mobile'); app.render(); await tick(); const click = app.callback(app.render(), 'Enable regional escalation');
    app[state](); if (state === 'blur') app.render(); click(); expect(app.writes).toHaveLength(0); app.unmount();
  }
});
it('region choices require explicit server enablement and public pharmacist status is role/audience specific', () => {
  expect(regionalEscalationChoices({ regionalEscalation: { enabled: false, regions: ['north'] } })).toEqual([]);
  expect(regionalEscalationChoices({ regional_escalation: { enabled: true, regions: ['north', 'north', 'south'] } })).toEqual(['north', 'south']);
  expect(pharmacistAdvertisingMessage(null, 'ASSISTANT', 'PLATFORM')).toBeNull();
  expect(pharmacistAdvertisingMessage(null, 'PHARMACIST', 'FULL_PART_TIME')).toBeNull();
  expect(pharmacistAdvertisingMessage(null, 'PHARMACIST', 'PLATFORM')).toContain('private draft');
  expect(pharmacistAdvertisingMessage({ publicPharmacistAdvertising: { ready: true } }, 'PHARMACIST', 'PLATFORM')).toBeNull();
});

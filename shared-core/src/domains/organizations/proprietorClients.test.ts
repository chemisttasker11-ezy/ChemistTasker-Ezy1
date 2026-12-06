import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

function hookHarness() {
  const state: any[] = [], cleanup: any[] = [], effects: any[] = []; let cursor = 0;
  const react = {
    useState(initial: any) { const index = cursor++; if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], (next: any) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }]; },
    useRef(initial: any) { return state[cursor++] ??= { current: initial }; },
    useEffect(fn: any, deps: any[]) { const index = cursor++; if (!state[index] || deps.some((value, i) => value !== state[index][i])) effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); }); state[index] = deps; },
  };
  return { react, render(component: any, props: any) { cursor = 0; const tree = component(props); while (effects.length) effects.shift()(); return tree; }, unmount() { cleanup.forEach(fn => fn?.()); } };
}
const nodes = (tree: any, type: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };
const record = { id: 91, first_name: 'Ada', last_name: 'Private', mobile_number: '61412345678', ahpra_number: 'PHA0001234567',
  verified: false, confirmed_at: null, ahpra_status: 'pending', ahpra_note: '', sms_status: 'sent', retry_after_seconds: 0, locked_until: null };

function mount(platform: string, initial?: any) {
  const hooks = hookHarness(), calls: any[] = [], loads: any[] = [];
  let generation = 1, online = true, resolveWrite: (value: any) => void = () => {}, rejectWrite: (error: any) => void = () => {};
  const file = platform === 'web' ? '../../../../frontend_web/src/features/pharmacies/ProprietorVerification.tsx'
    : '../../../../frontend_mobile/roles/shared/pharmacies/ProprietorVerification.tsx';
  const output = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const exports: any = {};
  const dependencies: Record<string, any> = {
    react: hooks.react, '@mui/material': new Proxy({}, { get: (_, key) => key }),
    'expo-router': { useIsFocused: () => true },
    'react-native': { View: 'View', Platform: { OS: 'ios' }, StyleSheet: { create: (value: any) => value }, AppState: { addEventListener: () => ({ remove() {} }) } },
    'react-native-paper': { Text: 'Text', Button: 'Button', TextInput: 'TextInput', ActivityIndicator: 'ActivityIndicator', HelperText: 'HelperText', Checkbox: { Item: 'CheckboxItem' } },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 77 } }) },
    '@react-native-community/netinfo': { useNetInfo: () => ({ isConnected: online, isInternetReachable: online }) },
    '@/components/ui': { Button: 'TaskButton' },
    '@/constants/tokens': { colors: { border: '#aaa', surfaceBg: '#fff', status: { red: { fg: '#a00' } } }, radius: { card: 12 }, space: { lg: 16, md: 12 }, touch: { min: 44 } },
    '@chemisttasker/shared-core': {
      proprietorRequestIsCurrent() { const value = generation; return () => value === generation; },
      getPharmacyById(id: number) { loads.push(id); return Promise.resolve(initial ?? { id, can_edit: true, proprietor: { ...record } }); },
      confirmPharmacyProprietor(...args: any[]) { calls.push(args); return new Promise((resolve, reject) => { resolveWrite = resolve; rejectWrite = reject; }); },
    },
  };
  new Function('exports', 'require', 'navigator', 'document', output)(exports, (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (name in dependencies) return dependencies[name];
    throw new Error('Unexpected dependency ' + name);
  }, { get onLine() { return online; } }, { activeElement: null });
  const component = platform === 'web' ? exports.ProprietorVerification : exports.ProprietorVerification({ pharmacyId: 3 }).type;
  let pharmacyId = 3;
  const render = () => hooks.render(component, { pharmacyId });
  const press = (tree: any, label: string) => { const button = nodes(tree, 'Button').find(row => row.children === label); expect(button, label).toBeDefined(); return (button.onClick || button.onPress)({ currentTarget: {} }); };
  return { render, press, calls, loads, unmount: hooks.unmount, changePharmacy(id: number) { pharmacyId = id; },
    resolve(value: any) { resolveWrite(value); }, reject(error: any) { rejectWrite(error); },
    sessionChanged() { generation++; }, offline() { online = false; } };
}

describe.each(['web', 'mobile'])('%s proprietor confirmation', platform => {
  it('clears private details and write controls when current authority is lost', async () => {
    const app = mount(platform); app.render(); await tick(); let tree = app.render();
    expect(JSON.stringify(tree)).toContain('61412345678');
    app.press(tree, 'Send confirmation SMS');
    app.reject({ status: 403, message: 'You no longer have access to this pharmacy.' }); await tick(); tree = app.render();
    expect(JSON.stringify(tree)).not.toContain('61412345678');
    expect(JSON.stringify(tree)).toContain('You no longer have access');
    expect(nodes(tree, 'Button').find(row => row.children === 'Send confirmation SMS')).toBeUndefined();
    app.unmount();
  });
  it('keeps failed confirmation code for retry and sends only one request per action', async () => {
    const app = mount(platform); app.render(); await tick(); let tree = app.render();
    const input = nodes(tree, platform === 'web' ? 'TextField' : 'TextInput')[0];
    if (platform === 'web') input.onChange({ target: { value: '123456' } }); else input.onChangeText('123456');
    tree = app.render(); app.press(tree, 'Confirm code'); app.press(tree, 'Confirm code');
    expect(app.calls).toEqual([[3, 91, 'confirm_sms', '123456']]);
    app.reject({ status: 400, message: 'The confirmation code is incorrect.' }); await tick(); tree = app.render();
    expect(nodes(tree, platform === 'web' ? 'TextField' : 'TextInput')[0].value).toBe('123456');
    expect(JSON.stringify(tree)).toContain('incorrect');
    app.press(tree, 'Confirm code'); app.resolve({ ...record, confirmed_at: '2026-11-30T00:00:00Z', verified: true, sms_status: 'confirmed' });
    await tick(); tree = app.render(); expect(JSON.stringify(tree)).toContain('check complete');
    expect(nodes(tree, platform === 'web' ? 'TextField' : 'TextInput')).toHaveLength(0); app.unmount();
  });
  it('does not send confirmation writes while offline', async () => {
    const app = mount(platform); app.render(); await tick(); app.offline();
    app.press(app.render(), 'Send confirmation SMS'); await tick();
    expect(app.calls).toHaveLength(0); expect(JSON.stringify(app.render())).toContain('Reconnect'); app.unmount();
  });
  it('ignores stale replies after session or pharmacy changes', async () => {
    const app = mount(platform); app.render(); await tick(); app.press(app.render(), 'Recheck AHPRA');
    app.changePharmacy(4); app.render(); await tick(); app.render();
    app.resolve({ ...record, first_name: 'STALE_SECRET' }); await tick();
    expect(JSON.stringify(app.render())).not.toContain('STALE_SECRET');
    app.press(app.render(), 'Recheck AHPRA'); app.sessionChanged(); app.resolve({ ...record, first_name: 'OLD_ACCOUNT' }); await tick();
    expect(JSON.stringify(app.render())).not.toContain('OLD_ACCOUNT'); app.unmount();
  });
  it('describes a slow request and clears its timer when completed', async () => {
    vi.useFakeTimers();
    try {
      const app = mount(platform); app.render(); await tick(); app.press(app.render(), 'Send confirmation SMS'); app.render();
      await vi.advanceTimersByTimeAsync(8000);
      expect(JSON.stringify(app.render())).toContain('taking longer');
      app.resolve({ ...record, sms_status: 'sent' }); await tick(); app.render();
      expect(JSON.stringify(app.render())).not.toContain('taking longer'); app.unmount();
    } finally { vi.useRealTimers(); }
  });
});

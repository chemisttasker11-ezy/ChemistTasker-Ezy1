import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../../../../frontend_mobile/features/parity/workforce.tsx', import.meta.url), 'utf8');
const sourceFile = ts.createSourceFile('workforce.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function findNativeExportDeclarations(node: ts.Node): string | undefined {
  if (ts.isBlock(node)) {
    const declarations = node.statements.filter((statement): statement is ts.VariableStatement => ts.isVariableStatement(statement));
    const eligibility = declarations.find(statement => statement.declarationList.declarations.some(declaration => declaration.name.getText(sourceFile) === 'canExport'));
    const handler = declarations.find(statement => statement.declarationList.declarations.some(declaration => declaration.name.getText(sourceFile) === 'exportRows'));
    if (eligibility && handler) return [eligibility, handler].map(statement => statement.getText(sourceFile)).join('\n');
  }
  return ts.forEachChild(node, findNativeExportDeclarations);
}

const declarations = findNativeExportDeclarations(sourceFile);
if (!declarations) throw new Error('Expected to find the native payroll export eligibility and handler together');
const code = ts.transpileModule(declarations, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

function nativeExporter({ periods = [{ id: 7, status: 'LOCKED' }], busy = false }: {
  periods?: Array<{ id: number; status: string }>;
  busy?: boolean;
} = {}) {
  let generation = 1, complete: (value: unknown) => void = () => {}, reject: (error: Error) => void = () => {};
  const response = new Promise((resolve, fail) => { complete = resolve; reject = fail; });
  const requests: number[] = [], shares: string[] = [], writes: string[] = [], errors: string[] = [];
  let deletes = 0;
  const scope = {
    selectedPeriodId: 7, periods, busy, setBusy() {}, setError: (value: string) => errors.push(value),
    user: { id: 1 }, shareScope: '1:5', shareScopeRef: { current: '1:5' }, shareGeneration: { current: 1 },
    exportPeriodRef: { current: 7 }, getSessionGeneration: () => generation,
    workforce: {
      downloadPayrollCsv: (periodId: number) => { requests.push(periodId); return response; },
      listTimesheets: () => { throw new Error('Live aggregate must not be exported'); },
    },
    File: class { uri = 'file://private-csv'; create() {} write(value: string) { writes.push(value); } delete() { deletes++; } },
    Paths: { cache: 'cache' }, Sharing: { isAvailableAsync: async () => true, shareAsync: async (uri: string) => { shares.push(uri); } },
    errorMessage: (cause: Error) => cause.message,
  };
  const exportRows: () => Promise<void> = new Function(...Object.keys(scope), code + '\nreturn exportRows;')(...Object.values(scope));
  return {
    exportRows, scope, requests, shares, writes, errors, complete, reject,
    changeAccount: () => { generation++; },
    deletedCount: () => deletes,
  };
}

describe('native payroll CSV receipt and scope', () => {
  it.each(['current', 'account', 'pharmacy', 'period', 'rejected'])('%s response cannot export another scope or bypass server refusal', async change => {
    const fixture = nativeExporter();
    const pending = fixture.exportRows();
    expect(fixture.requests).toEqual([7]);
    if (change === 'account') fixture.changeAccount();
    if (change === 'pharmacy') fixture.scope.shareScopeRef.current = '1:6';
    if (change === 'period') fixture.scope.exportPeriodRef.current = 8;
    if (change === 'rejected') fixture.reject(new Error('Lock the current period first.'));
    else fixture.complete({ filename: 'chemisttasker-payroll-7-abc.csv', csv: 'frozen,server,bytes\r\n' });
    await pending;
    expect(fixture.shares).toHaveLength(change === 'current' ? 1 : 0);
    expect(fixture.writes).toEqual(change === 'current' ? ['frozen,server,bytes\r\n'] : []);
    expect(fixture.deletedCount()).toBe(change === 'current' ? 1 : 0);
    if (change === 'rejected') expect(fixture.errors).toContain('Lock the current period first.');
  });

  it.each([
    { periods: [{ id: 7, status: 'OPEN' }] },
    { periods: [{ id: 8, status: 'LOCKED' }] },
    { busy: true },
  ])('does not request or share when the selected period is ineligible or busy (%j)', async options => {
    const fixture = nativeExporter(options);
    const pending = fixture.exportRows();
    // Settle the stub even on a guard regression, so a test failure is immediate.
    fixture.complete({ filename: 'unexpected.csv', csv: 'unexpected' });
    await pending;
    expect(fixture.requests).toEqual([]);
    expect(fixture.writes).toEqual([]);
    expect(fixture.shares).toEqual([]);
    expect(fixture.deletedCount()).toBe(0);
  });
});

it('web exporter resets on account change and an old completion cannot unlock a newer request', async () => {
  const state: any[] = [], effects: Array<() => void> = [];
  let index = 0, account = 1, session = 1, clicks = 0;
  const react = {
    useState(initial: any) { const id = index++; if (!(id in state)) state[id] = initial; return [state[id], (value: any) => { state[id] = value; }]; },
    useRef(initial: any) { return state[index++] ??= { current: initial }; },
    useEffect(fn: () => void, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(fn); state[id] = deps; },
  };
  const finish: Array<(value: any) => void> = [];
  const componentSource = readFileSync(new URL('../../../../frontend_web/src/features/workforce/PayrollExportButton.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(componentSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports: any = {};
  new Function('exports', 'require', 'URL', 'window', compiled)(exports, (name: string) => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (name === '@mui/material') return { Alert: 'Alert', Button: 'Button', Stack: 'Stack' };
    if (name === 'lucide-react') return { Download: 'Download' };
    if (name === '@chemisttasker/shared-core') return { workforce: { downloadPayrollCsv: () => new Promise(resolve => finish.push(resolve)) } };
    if (name.endsWith('AuthContext')) return { useAuth: () => ({ user: { id: account } }) };
    if (name.endsWith('browser-session')) return { getSessionGeneration: () => session };
    throw new Error(name);
  }, { createObjectURL: () => 'blob:csv', revokeObjectURL() {} }, { document: { createElement: () => ({ click: () => clicks++ }) }, setTimeout: (fn: () => void) => fn() });
  const render = () => { index = 0; const tree = exports.default({ periodId: 7, pharmacyId: 5 }); while (effects.length) effects.shift()!(); return tree.props.children[0].props; };
  render().onClick();
  expect(render().disabled).toBe(true);
  account = 2; session++;
  render();
  expect(render().disabled).toBe(false);
  render().onClick();
  finish[0]({ csv: 'old account', filename: 'old.csv' });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(clicks).toBe(0);
  expect(render().disabled).toBe(true);
  render().onClick();
  expect(finish).toHaveLength(2);
  finish[1]({ csv: 'new account', filename: 'new.csv' });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(clicks).toBe(1);
  expect(render().disabled).toBe(false);
});

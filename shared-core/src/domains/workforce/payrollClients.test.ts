import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../../../../frontend_mobile/features/parity/workforce.tsx', import.meta.url), 'utf8');
const start = source.indexOf('    const exportRows = async () => {');
const end = source.indexOf('    return (', start);
const code = ts.transpileModule(source.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

describe('native payroll CSV receipt and scope', () => {
  it.each(['current', 'account', 'pharmacy', 'period', 'rejected'])('%s response cannot export another scope or bypass server refusal', async change => {
    let generation = 1, complete: (value: any) => void = () => {}, reject: (error: Error) => void = () => {};
    const response = new Promise((resolve, fail) => { complete = resolve; reject = fail; });
    const shares: string[] = [], writes: string[] = [], errors: string[] = [];
    let deletes = 0;
    const scope = {
      selectedPeriodId: 7, busy: false, setBusy() {}, setError: (value: string) => errors.push(value),
      user: { id: 1 }, shareScope: '1:5', shareScopeRef: { current: '1:5' }, shareGeneration: { current: 1 },
      exportPeriodRef: { current: 7 }, getSessionGeneration: () => generation,
      workforce: { downloadPayrollCsv: () => response, listTimesheets: () => { throw new Error('Live aggregate must not be exported'); } },
      File: class { uri = 'file://private-csv'; create() {} write(value: string) { writes.push(value); } delete() { deletes++; } },
      Paths: { cache: 'cache' }, Sharing: { isAvailableAsync: async () => true, shareAsync: async (uri: string) => { shares.push(uri); } },
      errorMessage: (cause: Error) => cause.message,
    };
    const exportRows = new Function(...Object.keys(scope), code + '\nreturn exportRows;')(...Object.values(scope));
    const pending = exportRows();
    if (change === 'account') generation++;
    if (change === 'pharmacy') scope.shareScopeRef.current = '1:6';
    if (change === 'period') scope.exportPeriodRef.current = 8;
    if (change === 'rejected') reject(new Error('Lock the current period first.'));
    else complete({ filename: 'chemisttasker-payroll-7-abc.csv', csv: 'frozen,server,bytes\r\n' });
    await pending;
    expect(shares).toHaveLength(change === 'current' ? 1 : 0);
    expect(writes).toEqual(change === 'current' ? ['frozen,server,bytes\r\n'] : []);
    expect(deletes).toBe(change === 'current' ? 1 : 0);
    if (change === 'rejected') expect(errors).toContain('Lock the current period first.');
  });
});

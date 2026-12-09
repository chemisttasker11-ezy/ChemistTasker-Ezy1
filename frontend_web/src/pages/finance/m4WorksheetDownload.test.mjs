// M4-02: browser-click worksheet export must match the actual shared/native CSV bytes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({ type, props: props || {} });
function load(file, modules, globals = {}) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { fileName: file, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  }}).outputText;
  const module = { exports: {} };
  vm.runInNewContext(js, {
    module, exports: module.exports, URL, Blob, console, Date, URLSearchParams,
    ...globals,
    require(name) {
      if (!(name in modules)) throw Error('Unmocked worksheet import: ' + name);
      const value = modules[name];
      return value && typeof value === 'object' && 'default' in value && !value.__esModule
        ? { __esModule: true, ...value } : value;
    },
  }, { filename: file });
  return module.exports;
}
const csv = load('../../../../shared-core/src/domains/finance/csv.ts', {});
const worksheet = {
  start: '2026-07-01', end: '2026-09-30', basis: 'cash',
  G1: '1000.00', '1A': '100.00', '1B': '20.00',
  estimated_gst_net: '80.00', expenses_needing_evidence: [4],
  excluded_legacy_invoice_count: 3, lodgement_ready: false,
  warnings: ['Missing supporting receipt'],
};
const ui = name => name;
const defaults = names => Object.fromEntries(names.split(' ').map(name =>
  [name, { __esModule: true, default: ui(name) }]));
function nodes(tree, result = []) {
  if (Array.isArray(tree)) tree.forEach(item => nodes(item, result));
  else if (tree && typeof tree === 'object') {
    if (typeof tree.type === 'function' && tree.type.name === 'IssuedInvoicePanel') {
      return nodes(tree.type(tree.props), result);
    }
    if ('type' in tree) result.push(tree);
    nodes(tree.props?.children, result);
    nodes(tree.props?.actions, result);
    nodes(tree.props?.action, result);
  }
  return result;
}
const invoices = [{ number: 'INV-51', kind: 'invoice', status: 'sent', voided: false,
  payload: { customer: { name: 'ACME "Shop"' }, invoice_date: '2026-07-10', due_date: '2026-07-31' },
  calculation: { payable: '110.00', gst: '10.00' }, paid: '30.00', balance: '80.00' }];
const expenses = [{ supplier: '=SUM(1,2)', description: 'Travel "A", room 2', incurred_on: '2026-07-10',
  paid_on: null, amount: '150.00', gst_amount: '13.64', business_use_percent: '75.00',
  gst_credit: '10.23', reference: 'M4', receipts: [] }];
async function worksheetUi(raceField, exportTool) {
  let resolvePending; let calls = 0;
  const pending = new Promise(resolve => { resolvePending = resolve; });
  const created = [], revoked = [], clicks = [], removed = [], timers = [];
  const fakeURL = { createObjectURL(blob) { created.push(blob); return 'blob:worksheet'; },
    revokeObjectURL(url) { revoked.push(url); } };
  const document = {
    createElement(tag) {
      assert.equal(tag, 'a');
      return { click() { clicks.push([this.href, this.download]); },
        remove() { removed.push(true); } };
    },
    body: { appendChild() {} },
  };
  const helpers = load('./helpers.ts', { '@chemisttasker/shared-core': csv }, {
    URL: fakeURL, document, window: { setTimeout(fn, ms) {
      timers.push([fn, ms]); return 1;
    } },
  });
  let cursor = 0;
  const states = [];
  const react = {
    useState(initial) {
      const id = cursor++;
      if (!(id in states)) states[id] = typeof initial === 'function' ? initial() : initial;
      return [states[id], update => {
        states[id] = typeof update === 'function' ? update(states[id]) : update;
      }];
    },
    useRef(initial) {
      const id = cursor++;
      if (!(id in states)) states[id] = { current: initial };
      return states[id];
    },
    useEffect() { cursor++; },
  };
  const mui = Object.fromEntries('Alert Box Button CircularProgress Divider ListItemIcon ListItemText Menu MenuItem Snackbar Stack Tab Table TableBody TableCell TableContainer TableHead TableRow Tabs TextField Tooltip Typography'.split(' ').map(x => [x,x]));
  const placeholders = defaults('DashboardContentState ConfirmDialog MetricStrip PageHeader Pill SectionCard InvoiceComposer InvoiceReviewDialog InvoiceReviewDrawer');
  const parts = Object.fromEntries('Empty InvoiceRow ReceivedInvoiceRow'.split(' ').map(x => [x,x]));
  const modules = {
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    react, '@mui/material': mui,
    'lucide-react': new Proxy({}, { get: (_target, name) => String(name) }),
    '@chemisttasker/shared-core': {
      finance: { worksheet: async () => raceField && ++calls === 1 ? pending : worksheet },
      financeStatus: row => row.status,
      invoiceCsvRows: csv.invoiceCsvRows, expenseCsvRows: csv.expenseCsvRows, worksheetCsvRows: csv.worksheetCsvRows,
    },
    '../../../landing_next/shared/browser-session': { getSessionGeneration: () => 0 },
    'react-router-dom': { useSearchParams: () => [
      new URLSearchParams('tool=' + (exportTool || 'bas')), () => {},
    ] },
    '../../components/dashboard/DashboardContentState': { default: placeholders.DashboardContentState },
    '../../components/ui/ConfirmDialog': { ConfirmDialog: 'ConfirmDialog' },
    '../../components/ui/MetricStrip': { default: placeholders.MetricStrip },
    '../../components/ui/PageHeader': { default: placeholders.PageHeader },
    '../../components/ui/Pill': { Pill: 'Pill' },
    '../../components/ui/SectionCard': { default: placeholders.SectionCard },
    '../dashboard/sidebar/Invoices/invoiceParts': { formatDay: v => v },
    '../dashboard/sidebar/Invoices/invoiceStats': {
      buildInvoiceStats: () => ({}), filterInvoicesByTimeframe: rows => rows,
      INVOICE_TIMEFRAME_OPTIONS: [],
    },
    './Editors': { CustomerEditor: 'CustomerEditor', ExpenseEditor: 'ExpenseEditor',
      ItemEditor: 'ItemEditor', PaymentEditor: 'PaymentEditor' },
    './helpers': { ...helpers, today: () => worksheet.end },
    './GstWorksheet': { default: 'GstWorksheet' },
    './InvoiceComposer': { default: placeholders.InvoiceComposer },
    './invoiceFilters': {
      receivedKey: () => 'all', receivedOrder: {}, receivedTabs: [],
      statusKey: () => 'all', statusTabs: [],
    },
    './InvoiceReviewDialog': { default: placeholders.InvoiceReviewDialog },
    './InvoiceReminderDialog': { default: 'InvoiceReminderDialog' },
    './InvoiceReviewDrawer': { default: placeholders.InvoiceReviewDrawer },
    './InvoiceRows': { ...parts, rowTitle: {}, rowMeta: {}, amountSx: {} },
    './useFinanceData': { useFinanceData: () => ({
      customers: [], items: [], invoices, receivedInvoices: [], expenses,
      loading: false, loadFailed: null, reload: async () => {}, retry: () => {},
    }) },
  };
  if (exportTool) {
    modules['./InvoiceListPanels'] = load('./InvoiceListPanels.tsx', modules);
    modules['./InvoiceReadFeedback'] = { InvoiceReadFeedback: 'InvoiceReadFeedback' };
  }
  const actual = load(exportTool ? './FinanceWorkspace.tsx' : './GstWorksheet.tsx', modules);
  const render = () => { cursor = 0; return nodes(actual.default({})); };
  const control = (label) => render().find(node => node.type === 'Button'
    && nodes(node.props.children).length === 0
    && String(node.props.children) === label);
  if (exportTool) {
    const exportButton = control('Export CSV');
    assert.ok(exportButton, 'real export button must be rendered');
    assert.notEqual(exportButton.props.disabled, true);
    exportButton.props.onClick();
    assert.equal(created.length, 1);
    assert.deepEqual(clicks, [['blob:worksheet', `workspace-${exportTool}.csv`]]);
    assert.equal(removed.length, 1);
    const bytes = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await created[0].arrayBuffer());
    const rows = exportTool === 'invoices' ? csv.invoiceCsvRows(invoices) : csv.expenseCsvRows(expenses);
    assert.equal(bytes, csv.renderFinanceCsv(rows));
    assert.equal(timers.length, 1);
    assert.equal(timers[0][1], 1000);
    timers[0][0]();
    assert.deepEqual(revoked, ['blob:worksheet']);
    return;
  }
  const submit = () => render().find(node => node.props.component === 'form')
    .props.onSubmit({ preventDefault() {} });
  if (raceField) {
    void submit();
    const labels = { start: 'Period start', end: 'Period end', basis: 'GST basis' };
    const field = () => render().find(n => n.type === 'TextField' && n.props.label === labels[raceField]);
    field().props.onChange({ target: { value: raceField === 'basis' ? 'accrual' : '2026-08-01' } });
    resolvePending(worksheet);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    assert.equal(!!control('Download worksheet (CSV)'), false, raceField);
    field().props.onChange({ target: { value: worksheet[raceField] } });
  }
  const calculate = control('Calculate');
  assert.ok(calculate, 'real Calculate button must be rendered');
  await submit();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  const download = control('Download worksheet (CSV)');
  assert.ok(download, 'real draft worksheet download button must be rendered');
  download.props.onClick();
  assert.equal(created.length, 1);
  assert.deepEqual(clicks, [['blob:worksheet', 'gst-worksheet-DRAFT.csv']]);
  assert.equal(removed.length, 1);
  const bytes = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await created[0].arrayBuffer());
  assert.equal(bytes, csv.renderFinanceCsv(csv.worksheetCsvRows(worksheet)),
    'web download and native share must use identical cross-platform worksheet rows');
  assert.equal(timers.length, 1);
  assert.equal(timers[0][1], 1000);
  timers[0][0]();
  assert.deepEqual(revoked, ['blob:worksheet']);
}
test('C: actual web worksheet download matches shared CSV and revokes its URL', async () => worksheetUi());
for (const field of ['start', 'end', 'basis']) {
  test(`R: web rejects worksheet after ${field} changes and recalculates`, async () => worksheetUi(field));
}

for (const tool of ['invoices', 'expenses']) {
  test(`C: actual web ${tool} CSV export matches shared rows and revokes its URL`, async () => worksheetUi(undefined, tool));
}

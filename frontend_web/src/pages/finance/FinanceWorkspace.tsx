import { ApiError, finance, financeStatus, invoiceCsvRows, expenseCsvRows, type FinanceCustomer, type FinanceExpense, type FinanceInvoice, type FinanceItem } from '@chemisttasker/shared-core';
import {
  Alert, Box, Button, CircularProgress,
  Divider,
  ListItemIcon, ListItemText, Menu, MenuItem, Snackbar, Stack, Tab,
  Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow,
  Tabs,
  TextField, Tooltip, Typography
} from '@mui/material';
import {
  AlertTriangle, CheckCircle2, CircleDollarSign,
  Copy, Download, FileText, History, Mail,
  PiggyBank, Plus, RefreshCw, Send, Wallet, X
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';
import DashboardContentState from '../../components/dashboard/DashboardContentState';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import MetricStrip from '../../components/ui/MetricStrip';
import PageHeader from '../../components/ui/PageHeader';
import { Pill } from '../../components/ui/Pill';
import SectionCard from '../../components/ui/SectionCard';
import { formatDay } from '../dashboard/sidebar/Invoices/invoiceParts';
import { buildInvoiceStats, filterInvoicesByTimeframe, INVOICE_TIMEFRAME_OPTIONS, type InvoiceTimeframe } from '../dashboard/sidebar/Invoices/invoiceStats';
import { CustomerEditor, ExpenseEditor, ItemEditor, PaymentEditor } from './Editors';
import { dollars, download, downloadCsv, errorMessage } from './helpers';
import InvoiceComposer from './InvoiceComposer';

import { receivedKey, receivedOrder, receivedTabs, statusKey, statusTabs, type ReceivedKey, type StatusKey } from './invoiceFilters';
import InvoiceReviewDialog from './InvoiceReviewDialog';
import InvoiceReminderDialog from './InvoiceReminderDialog';
import InvoiceReviewDrawer, { type ReviewAction } from './InvoiceReviewDrawer';
import { Empty, InvoiceRow, ReceivedInvoiceRow, rowTitle, rowMeta, amountSx } from './InvoiceRows';
import { useFinanceData } from './useFinanceData';
import GstWorksheet from './GstWorksheet';

type Editor = { kind: 'customer'; value?: FinanceCustomer } | { kind: 'item'; value?: FinanceItem }
  | { kind: 'invoice'; linkKey: string; value?: FinanceInvoice; prefillShiftId?: number } | { kind: 'expense'; value?: FinanceExpense }
  | { kind: 'payment'; value: FinanceInvoice; markPaid?: boolean };
type IssuedLinkFeedback = { key: string; kind: 'invalid' | 'unavailable' | 'retry' | 'checking' };
type Confirmation = { title: string; body: string; confirmLabel: string; busyLabel: string; action: () => Promise<unknown> };
const workerTools = ['invoices', 'customers', 'items', 'expenses', 'bas'] as const;
const ownerTools = ['received'] as const;
const labels: Record<string, string> = { invoices: 'Invoices', received: 'Received invoices', customers: 'Customers', items: 'Saved items', expenses: 'Expenses', bas: 'GST worksheet' };
const matchesLinkInvoice = (invoice: FinanceInvoice, id: string) => String(invoice.id) === id || String(invoice.invoice_id) === id;
const timeframeLabel = (value: InvoiceTimeframe) => ({ '30d': 'Last 30 days', '90d': 'Last 90 days', this_year: 'This year', all: 'All time' }[value]);

export default function FinanceWorkspace({ receivedMode = false, linkedInvoiceExit }: {
  receivedMode?: boolean;
  linkedInvoiceExit?: { label: string; onExit: () => void; navigation: ReactNode };
}) {
  const [params, setParams] = useSearchParams();
  const availableTools = receivedMode ? ownerTools : workerTools;
  const requested = params.get('tool');
  const tool = availableTools.find(value => value === requested) || (receivedMode ? 'received' : 'invoices');
  const linkInvoice = params.get('invoice');
  const linkShift = params.get('shift') ?? params.get('shiftId');
  const linkNew = params.get('new');
  // Explicit invoice deep links still take precedence. A plain worksheet does not need finance lists.
  const worksheetSelected = tool === 'bas' && !linkInvoice && !linkShift && !linkNew;
  const { customers, items, invoices, receivedInvoices, receivedFailure, expenses, loading, loadFailed, reload, retry } = useFinanceData(receivedMode, !worksheetSelected);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const receivedFeedback = useRef<HTMLElement>(null);
  const receivedPanel = useRef<HTMLDivElement>(null);
  const reloadOrigin = useRef<HTMLElement | null>(null);
  const receivedBlocked = Boolean(receivedMode && receivedFailure);
  const cancellationInvoiceUnavailable = Boolean(linkedInvoiceExit && receivedMode && linkInvoice
    && !loading && !loadFailed && !receivedBlocked
    && !receivedInvoices.some(invoice => matchesLinkInvoice(invoice, linkInvoice)));
  const [invoiceStatus, setInvoiceStatus] = useState<StatusKey>('all');
  const receivedSearch = useRef<HTMLInputElement>(null);
  const [receivedFilter, setReceivedFilter] = useState<ReceivedKey>('all');
  const [snapshotTimeframe, setSnapshotTimeframe] = useState<InvoiceTimeframe>('this_year');
  const [customerFilter, setCustomerFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; invoice: FinanceInvoice } | null>(null);
  const [historyInvoice, setHistoryInvoice] = useState<FinanceInvoice | null>(null);
  const [reminderInvoice, setReminderInvoice] = useState<FinanceInvoice | null>(null);
  const [historyDocument, setHistoryDocument] = useState<FinanceInvoice | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [reviewAction, setReviewAction] = useState<ReviewAction | null>(null);
  useEffect(() => {
    if (!receivedBlocked) return;
    // A fresh read can reopen the linked invoice, never the former consent or revision.
    setReviewAction(null);
    setHistoryInvoice(null);
    setHistoryDocument(null);
  }, [receivedBlocked]);
  useEffect(() => {
    if (receivedMode) setHistoryInvoice(current => current ? receivedInvoices.find(invoice => invoice.id === current.id) ?? null : null);
  }, [receivedMode, receivedInvoices]);
  const run = async (action: () => Promise<unknown>, success = '') => {
    if (running.current) return; running.current = true; setBusy(true); setError(''); setNotice('');
    try { await action(); if (success) setNotice(success); } catch (failure) { setError(errorMessage(failure)); } finally { running.current = false; setBusy(false); }
  };
  const reloadReceived = (trigger: HTMLElement) => {
    if (running.current || loading || receivedFailure === 'denied') return;
    reloadOrigin.current = document.activeElement === trigger ? trigger : null;
    void run(async () => {
      try { await reload(); setNotice('Received invoices are up to date.'); }
      catch { /* The received read state owns feedback, including cached and denied states. */ }
    });
  };
  useEffect(() => {
    if (busy || loading) return;
    const trigger = reloadOrigin.current;
    reloadOrigin.current = null;
    if (!trigger || (document.activeElement !== trigger && (trigger.isConnected || document.activeElement !== document.body))) return;
    if (receivedBlocked) receivedFeedback.current?.focus();
    else if (!trigger.isConnected) receivedPanel.current?.focus();
  }, [busy, loading, receivedBlocked]);
  const refreshAfterMutation = async (success = 'Saved.') => {
    setNotice(success);
    try { await reload(); } catch (failure) { if (!receivedMode) setError(`The change was saved, but the list didn't refresh. Use Refresh. ${errorMessage(failure)}`); }
  };
  const refreshAfterSave = () => refreshAfterMutation();
  const copy = (label: string, value: string) => {
    navigator.clipboard.writeText(value).then(() => setToast(`${label} copied`), () => setToast(`Couldn't copy the ${label.toLowerCase()}`));
  };
  // The URL owns which invoice is open: ?invoice=<id> (composer for the issuer, review for the recipient),
  // ?shift=<id> (or ?shiftId=) a new invoice prefilled from that accepted shift, ?new=1 a blank one. Links work on
  // first load and while the page is open; a link that arrives during a failed load opens after Try again.
  const linkKey = `${linkInvoice ?? ''}|${linkShift ?? ''}|${linkNew ?? ''}`;
  const linkRequest = useRef(0);
  const [linkAttempt, setLinkAttempt] = useState(0);
  const [issuedLinkFeedback, setIssuedLinkFeedback] = useState<IssuedLinkFeedback | null>(null);
  const issuedFeedback = !receivedMode && issuedLinkFeedback?.key === linkKey ? issuedLinkFeedback : null;
  const historyKey = `${receivedMode ? linkKey : 'issued'}:${historyInvoice?.id ?? ''}:${receivedBlocked}`;
  const historyScope = useRef({ key: historyKey });
  if (historyScope.current.key !== historyKey) historyScope.current = { key: historyKey };
  useEffect(() => () => {
    linkRequest.current += 1;
    historyScope.current = { key: '' };
  }, []);
  const setLink = (link: { invoice?: string | number; shift?: string | number; new?: boolean } | null) => {
    const opening = Boolean(link);
    setParams(current => {
      const next = new URLSearchParams(current);
      ['invoice', 'shift', 'shiftId', 'new'].forEach(key => next.delete(key));
      if (link && !receivedMode) next.delete('tool'); // the composer belongs to the Invoices tool
      if (link?.invoice != null) next.set('invoice', String(link.invoice));
      else if (link?.shift != null) next.set('shift', String(link.shift));
      else if (link?.new) next.set('new', '1');
      return next;
    }, { replace: !opening });
  };
  // The dedicated case link requires an invoice ID: closing it must leave the route.
  const closeInvoiceLink = () => linkedInvoiceExit ? linkedInvoiceExit.onExit() : setLink(null);
  useEffect(() => {
    const request = ++linkRequest.current;
    const session = getSessionGeneration();
    const current = () => request === linkRequest.current && session === getSessionGeneration();
    if (!linkInvoice && !linkShift && !linkNew) {
      setEditor(current => current?.kind === 'invoice' ? null : current);
      setIssuedLinkFeedback(null);
      if (receivedMode) { setHistoryInvoice(null); setHistoryDocument(null); }
      return;
    }
    if (loading || loadFailed || receivedBlocked) return; // Kept in the URL; handled once the list has loaded.
    const matches = (invoice: FinanceInvoice) => linkInvoice != null && matchesLinkInvoice(invoice, linkInvoice);
    if (receivedMode) {
      if (!linkInvoice) return;
      const found = receivedInvoices.find(matches);
      if (found) { setHistoryInvoice(found); setHistoryDocument(null); }
      else if (linkedInvoiceExit) { setHistoryInvoice(null); setHistoryDocument(null); }
      else { setError(`Invoice ${linkInvoice} isn't in your received invoices. It may have been replaced by a newer revision.`); setLink(null); }
      return;
    }
    if (linkInvoice) {
      if (!/^[1-9]\d*$/.test(linkInvoice) || !Number.isSafeInteger(Number(linkInvoice))) {
        setIssuedLinkFeedback({ key: linkKey, kind: 'invalid' });
        return;
      }
      const openIssued = (value: FinanceInvoice) => {
        setIssuedLinkFeedback(null);
        setEditor({ kind: 'invoice', linkKey, value });
      };
      const found = invoices.find(matches);
      if (found) { openIssued(found); return; }
      finance.invoice(linkInvoice)
        .then(value => {
          if (!current()) return;
          if (value && matches(value)) openIssued(value);
          else setIssuedLinkFeedback({ key: linkKey, kind: 'retry' });
        })
        .catch((failure: unknown) => {
          if (!current()) return;
          const status = failure instanceof ApiError ? failure.status : undefined;
          const unavailable = status === 401 || status === 403 || status === 404;
          setIssuedLinkFeedback({ key: linkKey, kind: unavailable ? 'unavailable' : 'retry' });
        });
      return;
    }
    setIssuedLinkFeedback(null);
    setEditor({ kind: 'invoice', linkKey, prefillShiftId: linkShift ? Number(linkShift) : undefined });
    // Re-runs when the link or the loaded lists change; the editor and review state follow the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkKey, loading, loadFailed, invoices, receivedInvoices, receivedBlocked, linkAttempt]);
  const changeTool = (value: string) => { const next = new URLSearchParams(params); next.set('tool', value); setParams(next); setSearch(''); };
  const ask = (confirm: Confirmation) => { setError(''); setMenu(null); setConfirmation(confirm); };
  // Pharmacy side: the review panel follows ?invoice= like the issuer's composer. The issuer's history panel is local.
  const openHistory = (invoice: FinanceInvoice) => { setMenu(null); if (receivedMode) setLink({ invoice: invoice.id }); else { setHistoryInvoice(invoice); setHistoryDocument(null); } };
  const closeHistory = () => { if (busy) return; if (receivedMode) closeInvoiceLink(); else { setHistoryInvoice(null); setHistoryDocument(null); } };
  const openRevision = (invoice: FinanceInvoice, version: number) => {
    const scope = historyScope.current;
    if (historyInvoice?.id !== invoice.id) return;
    void run(async () => {
      try {
        const document = receivedMode
          ? await finance.receivedRevision(invoice.id, version)
          : await finance.invoiceRevision(invoice.id, version);
        if (historyScope.current !== scope) return;
        if (document.id !== invoice.id || document.version !== version) {
          throw new Error("This invoice revision couldn't be verified.");
        }
        setHistoryDocument(document);
      } catch (failure) {
        if (historyScope.current === scope) throw failure;
      }
    });
  };
  const downloadRevision = (invoice: FinanceInvoice, version: number) => {
    const scope = historyScope.current;
    if (historyInvoice?.id !== invoice.id) return;
    void run(async () => {
      try {
        const blob = receivedMode
          ? await finance.receivedRevisionPdf(invoice.id, version)
          : await finance.invoiceRevisionPdf(invoice.id, version);
        if (historyScope.current === scope) download(blob, `${invoice.number}-v${version}.pdf`);
      } catch (failure) {
        if (historyScope.current === scope) throw failure;
      }
    });
  };
  const matches = (...values: (string | undefined)[]) => values.join(' ').toLowerCase().includes(search.toLowerCase());
  const serviceInvoices = invoices.filter(invoice => invoice.kind === 'invoice' && !invoice.voided);
  const snapshotInvoices = filterInvoicesByTimeframe(serviceInvoices.map(invoice => ({
    status: invoice.status,
    total: invoice.calculation.payable,
    balance: invoice.balance,
    paid: invoice.paid,
    overdue: financeStatus(invoice) === 'Overdue',
    invoice_date: invoice.payload.invoice_date,
  })), snapshotTimeframe);
  const stats = buildInvoiceStats(snapshotInvoices);
  const countOf = (predicate: (item: (typeof snapshotInvoices)[number]) => boolean) => snapshotInvoices.filter(predicate).length;
  const viewInvoice = (invoice: FinanceInvoice) => setLink({ invoice: invoice.id });
  const filtersActive = invoiceStatus !== 'all' || customerFilter !== 'all' || Boolean(fromDate || toDate || search);
  const resetFilters = () => { setInvoiceStatus('all'); setCustomerFilter('all'); setFromDate(''); setToDate(''); setSearch(''); };
  const otherFilters = (invoice: FinanceInvoice) => (customerFilter === 'all' || String(invoice.payload.customer_id) === customerFilter)
    && (!fromDate || invoice.payload.invoice_date >= fromDate) && (!toDate || invoice.payload.invoice_date <= toDate)
    && matches(invoice.number, invoice.payload.customer?.name, invoice.payload.reference, invoice.status, invoice.review_status);
  const visibleInvoices = invoices.filter(invoice => (invoiceStatus === 'all' || statusKey(invoice) === invoiceStatus) && otherFilters(invoice));
  const statusCount = (key: StatusKey) => invoices.filter(invoice => (key === 'all' || statusKey(invoice) === key) && otherFilters(invoice)).length;
  const searchedReceived = receivedInvoices.filter(invoice =>
    matches(invoice.number, invoice.payload.issuer_name, invoice.payload.reference, invoice.status, invoice.review_status));
  const visibleReceived = searchedReceived
    .filter(invoice => receivedFilter === 'all' || receivedKey(invoice) === receivedFilter)
    .sort((a, b) => receivedOrder[receivedKey(a)] - receivedOrder[receivedKey(b)] || b.payload.invoice_date.localeCompare(a.payload.invoice_date));
  const toReview = receivedInvoices.filter(invoice => receivedKey(invoice) === 'review').length;
  const needsChanges = invoices.filter(invoice => statusKey(invoice) === 'revision').length;
  const overdueCount = invoices.filter(invoice => statusKey(invoice) === 'overdue').length;
  const invoiceCsv = () => downloadCsv('workspace-invoices.csv', invoiceCsvRows(visibleInvoices));
  const expenseCsv = () => downloadCsv('workspace-expenses.csv', expenseCsvRows(expenses));

  if (editor?.kind === 'invoice' && editor.linkKey === linkKey && !issuedFeedback) return <Box data-ct-tokens="" sx={{ maxWidth: 1600, mx: 'auto' }}><InvoiceComposer key={linkKey} initial={editor.value} prefillShiftId={editor.prefillShiftId} previous={serviceInvoices[0]} customers={customers} items={items} onClose={closeInvoiceLink} closeLabel={linkedInvoiceExit?.label} onSaved={refreshAfterSave} /></Box>;

  if (cancellationInvoiceUnavailable) return <Box data-ct-tokens="" sx={{ maxWidth: 1600, mx: 'auto' }}>
    <PageHeader title="Cancellation invoice" />
    <Box component="section" aria-label="Cancellation invoice link" sx={{ mt: 2, maxWidth: 680 }}>
      <Alert severity="warning" sx={{ alignItems: 'flex-start', '& .MuiAlert-message': { minWidth: 0 } }}>
        <Stack spacing={1} alignItems="flex-start">
          <Typography component="h2" sx={{ fontSize: 16, fontWeight: 700 }}>Cancellation invoice isn’t available</Typography>
          <Typography variant="body2">This invoice isn’t in your current received list. Check the case for the latest invoice link.</Typography>
          <Button variant="outlined" sx={{ minHeight: 44 }} onClick={closeInvoiceLink}>{linkedInvoiceExit?.label}</Button>
        </Stack>
      </Alert>
    </Box>
  </Box>;

  const headerPills = receivedMode
    ? (!receivedBlocked && toReview ? <Pill tone="amber" label={`${toReview} to review`} title="Invoices waiting for you to approve or ask for changes" /> : null)
    : <>{overdueCount ? <Pill tone="red" label={`${overdueCount} overdue`} title="Past their due date and not paid" /> : null}{needsChanges ? <Pill tone="amber" label={`${needsChanges} need changes`} title="The pharmacy asked for a corrected invoice" /> : null}</>;

  return <>
    {!issuedFeedback && linkedInvoiceExit?.navigation}
    <Box data-ct-tokens="" sx={{ maxWidth: 1600, mx: 'auto' }}>
    <PageHeader
      title={worksheetSelected ? "GST worksheet" : "Invoices"}
      subtitle={worksheetSelected ? "Estimate GST from your recorded sales and expenses." : receivedMode
        ? 'Review and track the invoices you’ve received from locums and contractors.'
        : 'Create, send and track invoices for your shifts. Your customers, expenses and GST worksheet are here too.'}
      actions={worksheetSelected ? undefined : <>
        {headerPills}
        {(!receivedMode || (!loading && !receivedBlocked)) && <Button variant="outlined" disabled={!receivedMode && (busy || loading)} aria-disabled={receivedMode && busy ? true : undefined} startIcon={busy ? <CircularProgress size={15} color="inherit" /> : <RefreshCw size={15} />} onClick={event => receivedMode ? reloadReceived(event.currentTarget) : void run(reload, 'Up to date.')} sx={{ minHeight: 44 }}>Refresh</Button>}
        {!receivedMode && <Button variant="contained" disabled={loading || busy} startIcon={<Plus size={16} />} onClick={() => setLink({ new: true })} sx={{ minHeight: 44 }}>New invoice</Button>}
      </>}
    >
      {availableTools.length > 1 ? <Tabs value={tool} variant="scrollable" scrollButtons={false} onChange={(_, value: string) => changeTool(value)} aria-label="Finance tools" sx={{ borderBottom: '1px solid var(--ct-border-color)' }}>
        {availableTools.map(value => <Tab key={value} value={value} label={labels[value]} id={`finance-tab-${value}`} aria-controls={`finance-panel-${value}`} />)}
      </Tabs> : null}
    </PageHeader>

    <Stack spacing={2} role="tabpanel" id={`finance-panel-${tool}`} aria-labelledby={availableTools.length > 1 ? `finance-tab-${tool}` : undefined}
      ref={receivedMode ? receivedPanel : undefined} tabIndex={receivedMode ? -1 : undefined} aria-label={receivedMode ? "Received invoice workspace" : undefined}>
      {!worksheetSelected && error && <Alert severity="error" onClose={() => setError('')} role="alert">{error}</Alert>}
      {!worksheetSelected && notice && <Alert severity="success" onClose={() => setNotice('')} role="status">{notice}</Alert>}

      {issuedFeedback && !loading && !loadFailed && <Box component="section" aria-label="Invoice link">
        <Alert severity={issuedFeedback.kind === 'checking' ? 'info' : 'warning'}
          sx={{ alignItems: 'flex-start', '& .MuiAlert-icon': { mt: '3px' }, '& .MuiAlert-message': { width: '100%', minWidth: 0 } }}>
          <Stack spacing={1} alignItems="flex-start">
            <Typography component="h2" sx={{ fontSize: 16, fontWeight: 700, overflowWrap: 'anywhere' }}>
              {issuedFeedback.kind === 'invalid' ? 'This invoice link isn’t valid'
                : issuedFeedback.kind === 'unavailable' ? 'Invoice unavailable'
                : issuedFeedback.kind === 'checking' ? 'Checking your invoice…' : 'This invoice didn’t load'}
            </Typography>
            <Typography variant="body2">
              {issuedFeedback.kind === 'invalid' ? 'Find the invoice in your list.'
                : issuedFeedback.kind === 'unavailable' ? 'This invoice isn’t available in your current account.'
                : 'You can check this invoice again without leaving your workspace.'}
            </Typography>
            <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1}>
              {(issuedFeedback.kind === 'retry' || issuedFeedback.kind === 'checking') &&
                <Button variant="contained" aria-disabled={issuedFeedback.kind === 'checking'} sx={{ minHeight: 44 }}
                  onClick={() => {
                    if (issuedFeedback.kind !== 'retry') return;
                    setIssuedLinkFeedback({ key: linkKey, kind: 'checking' });
                    setLinkAttempt(current => current + 1);
                  }}>
                  Try again
                </Button>}
              <Button variant="outlined" sx={{ minHeight: 44 }} onClick={closeInvoiceLink}>{linkedInvoiceExit?.label ?? 'Back to invoices'}</Button>
            </Stack>
          </Stack>
        </Alert>
      </Box>}

      {receivedBlocked && <Box component="section" ref={receivedFeedback} tabIndex={-1} aria-label="Received invoice update">
        <Alert severity={receivedFailure === 'stale' ? 'warning' : 'error'} sx={{ alignItems: 'flex-start', '& .MuiAlert-icon': { mt: '3px' }, '& .MuiAlert-message': { width: '100%', minWidth: 0 } }}>
          <Stack spacing={1} alignItems="flex-start">
            <Typography component="h2" sx={{ fontSize: 15, fontWeight: 700 }}>
              {receivedFailure === 'stale' ? 'Couldn’t refresh received invoices' : receivedFailure === 'denied' ? 'You can’t access these invoices' : "Received invoices didn't load"}
            </Typography>
            <Typography variant="body2">
              {receivedFailure === 'stale'
                ? 'These are the last invoices we loaded. Reload before reviewing an invoice or downloading a copy.'
                : receivedFailure === 'denied'
                  ? 'Check that you’re signed in to the account with access. If you need access, ask the pharmacy owner or your organisation administrator.'
                  : 'We couldn’t check the current list.'}
            </Typography>
            {receivedFailure !== 'denied' && <Button variant="contained" aria-disabled={busy} onClick={event => reloadReceived(event.currentTarget)} sx={{ minHeight: 44 }}>
              {busy ? 'Reloading received invoices…' : 'Reload received invoices'}
            </Button>}
          </Stack>
        </Alert>
      </Box>}

      {worksheetSelected ? <GstWorksheet /> : loading ? <DashboardContentState kind="loading" title={receivedMode ? 'Loading received invoices' : 'Loading your invoices'} /> : loadFailed ? (
        <DashboardContentState kind="error" title={receivedMode ? "Received invoices didn't load" : "Your invoices didn't load"} description={`Nothing has changed. Check your connection and try again. (${loadFailed})`} actionLabel="Try again" onAction={retry} />
      ) : receivedBlocked && receivedFailure !== 'stale' ? null : <>
        {tool === 'invoices' && <>
          {invoices.length ? <Stack spacing={1.25}>
            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
              <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 13.5 }}>Totals by invoice date</Typography>
              <TextField select size="small" value={snapshotTimeframe} onChange={event => setSnapshotTimeframe(event.target.value as InvoiceTimeframe)} inputProps={{ 'aria-label': 'Time frame for totals' }} sx={{ width: 160 }}>
                {INVOICE_TIMEFRAME_OPTIONS.map(option => <MenuItem key={option.value} value={option.value}>{timeframeLabel(option.value)}</MenuItem>)}
              </TextField>
            </Stack>
            <MetricStrip label="Invoice totals" items={[
              { label: 'Drafts', value: dollars(stats.draftTotal), caption: `${countOf(i => i.status === 'draft')} not sent yet`, icon: <FileText />, tone: 'violet', onClick: () => setInvoiceStatus('saved') },
              { label: 'Awaiting payment', value: dollars(stats.awaitingPayment), caption: 'Sent and still owed', icon: <Send />, tone: 'blue', onClick: () => setInvoiceStatus('sent') },
              { label: 'Overdue', value: dollars(stats.overdueTotal), caption: `${countOf(i => Boolean(i.overdue))} past the due date`, icon: <AlertTriangle />, tone: 'magenta', onClick: () => setInvoiceStatus('overdue') },
              { label: 'Received', value: dollars(stats.paymentsReceived), caption: `${timeframeLabel(snapshotTimeframe)}`, icon: <Wallet />, tone: 'cyan', onClick: () => setInvoiceStatus('paid') },
            ]} />
          </Stack> : null}
          <SectionCard dense title="Your invoices" action={invoices.length ? <Button startIcon={<Download size={15} />} onClick={invoiceCsv} disabled={!visibleInvoices.length}>Export CSV</Button> : undefined}>
            {invoices.length ? <>
              <Tabs value={invoiceStatus} onChange={(_, next: StatusKey) => setInvoiceStatus(next)} variant="scrollable" scrollButtons={false} aria-label="Invoice status" sx={{ mb: 2, minHeight: 40 }}>
                {statusTabs.map(([key, label]) => <Tab key={key} value={key} label={`${label} ${statusCount(key)}`} sx={{ minHeight: 40 }} />)}
              </Tabs>
              <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'minmax(220px, 2fr) minmax(180px, 1.2fr) 170px 170px auto' }, alignItems: 'center', mb: 1 }}>
                <TextField size="small" label="Search" placeholder="Number, customer or reference" value={search} onChange={event => setSearch(event.target.value)} sx={{ gridColumn: { xs: 'auto', sm: '1 / -1', lg: 'auto' } }} />
                <TextField select size="small" label="Customer" value={customerFilter} onChange={event => setCustomerFilter(event.target.value)}>
                  <MenuItem value="all">All customers</MenuItem>{customers.map(customer => <MenuItem key={customer.id} value={String(customer.id)}>{customer.name}</MenuItem>)}
                </TextField>
                <TextField size="small" type="date" label="Issued from" InputLabelProps={{ shrink: true }} value={fromDate} onChange={event => setFromDate(event.target.value)} />
                <TextField size="small" type="date" label="Issued to" InputLabelProps={{ shrink: true }} value={toDate} onChange={event => setToDate(event.target.value)} />
                {filtersActive ? <Button onClick={resetFilters} startIcon={<X size={15} />} sx={{ justifySelf: 'start' }}>Clear filters</Button> : <span />}
              </Box>
              {visibleInvoices.length
                ? <Box component="ul" aria-label="Invoices" aria-busy={busy} sx={{ listStyle: 'none', m: 0, p: 0 }}>{visibleInvoices.map(invoice => <InvoiceRow key={invoice.id} invoice={invoice} busy={busy} viewInvoice={viewInvoice}
                    onPdf={value => void run(async () => download(await finance.pdf(value.id), `${value.number}.pdf`))}
                    onMenu={(anchor, value) => setMenu({ anchor, invoice: value })} />)}</Box>
                : <Empty title="No invoices match" detail="Change the status, customer, dates or search to see more." actionLabel="Clear filters" onAction={resetFilters} />}
            </> : <Empty title="No invoices yet" detail="Create one from a shift you worked, or start a blank invoice. Nothing is emailed until you choose to send it." actionLabel="New invoice" onAction={() => setLink({ new: true })} />}
          </SectionCard>
        </>}

        {tool === 'received' && <SectionCard dense title={receivedBlocked ? 'Last loaded invoices' : 'Received invoices'}>
          {receivedInvoices.length ? <>
            <TextField size="small" label="Search" placeholder="Contractor, number or reference" value={search} inputRef={receivedSearch}
              onChange={event => setSearch(event.target.value)} sx={{ my: 0.75, maxWidth: { md: 420 } }} />
            <Tabs value={receivedFilter} onChange={(_, next: ReceivedKey) => setReceivedFilter(next)} variant="scrollable" scrollButtons={false}
              aria-label="Invoice review status" sx={{
                mb: 1,
                '& .MuiTabs-scrollableX .MuiTabs-flexContainer': { gap: { xs: '5px', sm: 0 } },
                '& .MuiTabs-scrollableX .MuiTab-root': { px: { xs: 1.25, sm: 2 }, minHeight: 44, fontSize: { xs: 13, sm: 14 } },
              }}>
              {receivedTabs.map(([key, label, hint]) => <Tab key={key} value={key} title={hint || undefined} label={`${label} ${key === 'all' ? searchedReceived.length : searchedReceived.filter(invoice => receivedKey(invoice) === key).length}`} />)}
            </Tabs>
            {visibleReceived.length
              ? <Box component="ul" aria-label="Received invoices" aria-busy={busy} sx={{ listStyle: 'none', m: 0, p: 0 }}>{visibleReceived.map(invoice => <ReceivedInvoiceRow key={invoice.id} invoice={invoice} busy={busy || receivedBlocked} openHistory={openHistory}
                  onPdf={value => void run(async () => download(await finance.receivedPdf(value.id), `${value.number}-v${value.version}.pdf`))} />)}</Box>
              : <Empty title={search ? 'No invoices match' : 'No invoices in this group'}
                  detail={search ? 'Try a different contractor, invoice number or reference.' : 'Choose another status to see more invoices.'}
                  actionLabel={search ? 'Clear search' : 'Show all'}
                  onAction={() => {
                    if (search) { setSearch(''); receivedSearch.current?.focus(); }
                    else { setReceivedFilter('all'); }
                  }} />}
          </> : <Empty title="No invoices yet" detail="When a locum or contractor sends an invoice for a shift at your pharmacy, it appears here for you to check and approve." />}
        </SectionCard>}

        {tool === 'customers' && <SectionCard dense title="Customers" action={<Button variant="outlined" startIcon={<Plus size={15} />} onClick={() => setEditor({ kind: 'customer' })}>Add customer</Button>}>
          {customers.length ? <>
            <TextField size="small" label="Search" placeholder="Name or ABN" value={search} onChange={event => setSearch(event.target.value)} sx={{ mb: 1, maxWidth: { md: 420 } }} />
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>{customers.filter(customer => matches(customer.name, customer.abn, customer.legal_name)).map(customer => <Box component="li" key={customer.id} sx={{ py: 2, borderTop: '1px solid var(--ct-border-color)', '&:first-of-type': { borderTop: 'none' } }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="space-between">
                <Box sx={{ minWidth: 0 }}>
                  <Stack direction="row" spacing={1} alignItems="center"><Typography sx={rowTitle}>{customer.name}</Typography>{!customer.active && <Pill label="Archived" />}</Stack>
                  <Typography sx={rowMeta}>{[customer.email || 'No invoice email', `${customer.payment_terms_days}-day terms`, customer.abn ? `ABN ${customer.abn}` : 'No ABN'].join(' · ')}</Typography>
                  {customer.address ? <Typography sx={rowMeta}>{customer.address}</Typography> : null}
                  {customer.abn_checked_at && <Typography sx={{ ...rowMeta, mt: 0.5 }}>ABN check {formatDay(customer.abn_checked_at)}: {String(customer.abn_result?.entity_name || 'name not returned')}, {String(customer.abn_result?.abn_status || 'status not returned')}. This doesn't change your own GST setting.</Typography>}
                </Box>
                <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                  <Button variant="outlined" onClick={() => setEditor({ kind: 'customer', value: customer })}>Edit</Button>
                  <Tooltip title={customer.abn ? 'Look up this ABN on the Australian Business Register' : 'Add an ABN first'}><span><Button disabled={!customer.abn || busy} onClick={() => void run(async () => { await finance.lookupAbn(customer.id); await refreshAfterMutation(); }, 'ABN details fetched. Check the business name matches; a lookup does not prove who owns the ABN.')}>Check ABN</Button></span></Tooltip>
                </Stack>
              </Stack>
            </Box>)}</Box>
          </> : <Empty title="No customers yet" detail="Save each pharmacy or business you bill once: legal name, ABN, invoice email and payment terms." actionLabel="Add customer" onAction={() => setEditor({ kind: 'customer' })} />}
        </SectionCard>}

        {tool === 'items' && <SectionCard dense title="Saved items" action={<Stack direction="row" spacing={1}>{!items.length && <Button disabled={busy} onClick={() => void run(async () => { await finance.seedItems(); await refreshAfterMutation(); }, 'Starter items added. Check the rates and GST before you use them.')}>Add starter items</Button>}<Button variant="outlined" startIcon={<Plus size={15} />} onClick={() => setEditor({ kind: 'item' })}>Add item</Button></Stack>}>
          {items.length ? <TableContainer><Table aria-label="Saved items"><TableHead><TableRow><TableCell>Item</TableCell><TableCell>Category</TableCell><TableCell align="right">Price</TableCell><TableCell>GST and super</TableCell><TableCell /></TableRow></TableHead>
            <TableBody>{items.filter(item => matches(item.code, item.name, item.category)).map(item => <TableRow key={item.id}>
              <TableCell><Typography sx={{ ...rowTitle, fontSize: 14 }}>{item.name}</Typography><Typography sx={{ ...rowMeta, fontSize: 12.5 }}>{item.code}{!item.active ? ' · Archived' : ''}</Typography></TableCell>
              <TableCell>{item.category.replace(/([A-Z])/g, ' $1').trim()}<Typography sx={{ ...rowMeta, fontSize: 12.5 }}>Per {item.unit.toLowerCase()}</Typography></TableCell>
              <TableCell align="right">{dollars(item.unit_price)}</TableCell>
              <TableCell>{item.tax_code === 'GST' ? 'GST 10%' : item.tax_code === 'GST_FREE' ? 'GST-free' : item.tax_code === 'INPUT_TAXED' ? 'Input taxed' : 'No GST'}<Typography sx={{ ...rowMeta, fontSize: 12.5 }}>{item.super_eligible ? 'Counts for super' : 'No super'}</Typography></TableCell>
              <TableCell align="right"><Button onClick={() => setEditor({ kind: 'item', value: item })}>Edit</Button></TableCell>
            </TableRow>)}</TableBody></Table></TableContainer>
            : <Empty title="Save your rates once" detail="Add starter items for hours, travel, accommodation and super, then set your prices and GST." />}
        </SectionCard>}

        {tool === 'expenses' && <SectionCard dense title="Expenses" action={<Stack direction="row" spacing={1}>{expenses.length ? <Button startIcon={<Download size={15} />} onClick={expenseCsv}>Export CSV</Button> : null}<Button variant="outlined" startIcon={<Plus size={15} />} onClick={() => setEditor({ kind: 'expense' })}>Add expense</Button></Stack>}>
          <Typography sx={{ ...rowMeta, mb: 1.5 }}>Receipts are private to you. PDF, PNG or JPEG up to 5 MB each, 50 MB in total. Nothing is read automatically or claimed for you.</Typography>
          {expenses.length ? <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>{expenses.filter(expense => matches(expense.supplier, expense.description, expense.reference)).map(expense => <Box component="li" key={expense.id} sx={{ py: 2, borderTop: '1px solid var(--ct-border-color)', '&:first-of-type': { borderTop: 'none' } }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="space-between">
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={1} alignItems="center"><Typography sx={rowTitle}>{expense.supplier}</Typography><Pill tone={expense.paid_on ? 'green' : 'amber'} label={expense.paid_on ? 'Paid' : 'Unpaid'} /></Stack>
                <Typography sx={rowMeta}>{[expense.description, formatDay(expense.incurred_on), `GST credit estimate ${dollars(expense.gst_credit)}`].filter(Boolean).join(' · ')}</Typography>
                {expense.receipts.length ? <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>{expense.receipts.map(receipt => <Button key={receipt.id} size="small" startIcon={<Download size={14} />} disabled={busy} onClick={() => void run(async () => download(await finance.receipt(receipt.id), receipt.filename))}>{receipt.filename}</Button>)}</Stack> : null}
              </Box>
              <Stack direction="row" spacing={1} alignItems="flex-start" sx={{ flexShrink: 0 }}>
                <Typography sx={{ ...amountSx, fontSize: 17, mr: 1 }}>{dollars(expense.amount)}</Typography>
                <Button variant="outlined" onClick={() => setEditor({ kind: 'expense', value: expense })}>Edit</Button>
                <Button component="label" disabled={busy}>Attach receipt<input type="file" hidden accept="application/pdf,image/png,image/jpeg" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void run(async () => { await finance.uploadReceipt(expense.id, file, file.name); await refreshAfterMutation(); }, 'Receipt attached.'); }} /></Button>
              </Stack>
            </Stack>
          </Box>)}</Box> : <Empty title="No expenses yet" detail="Record travel, accommodation, registration, training and other business costs, with their receipts." actionLabel="Add expense" onAction={() => setEditor({ kind: 'expense' })} />}
        </SectionCard>}


      </>}
    </Stack>

    <Menu anchorEl={menu?.anchor} open={Boolean(menu)} onClose={() => setMenu(null)} slotProps={{ list: { dense: true } }}>
      {menu && (() => {
        const invoice = menu.invoice; const isInvoice = invoice.kind === 'invoice';
        const item = (icon: ReactNode, label: string, onClick: () => void, disabled = false, hint?: string) =>
          <MenuItem disabled={disabled} onClick={onClick} sx={{ minHeight: 44 }}><ListItemIcon sx={{ color: 'var(--ct-text-secondary)' }}>{icon}</ListItemIcon><ListItemText primary={label} secondary={hint} /></MenuItem>;
        return [
          item(<History size={17} />, 'History', () => openHistory(invoice)),
          item(<Mail size={17} />, 'Send payment reminder', () => { setMenu(null); setReminderInvoice(invoice); }, invoice.status !== 'sent' || Number(invoice.balance) <= 0 || invoice.voided),
          item(<Download size={17} />, 'Download PDF', () => { setMenu(null); void run(async () => download(await finance.pdf(invoice.id), `${invoice.number}.pdf`)); }),
          item(<Mail size={17} />, 'Email to customer', () => ask({ title: `Email ${invoice.number} to ${invoice.payload.customer?.name || 'the customer'}?`, body: `The saved PDF (revision ${invoice.version}) goes to ${invoice.payload.customer?.email || 'the customer, but no invoice email is saved for them'}. If you change it later, you can send the new revision.`, confirmLabel: 'Send email', busyLabel: 'Sending…', action: async () => { const result = await finance.send(invoice.id, invoice.version); await refreshAfterMutation(result.detail); } })),
          item(<Copy size={17} />, 'Duplicate', () => { const key = crypto.randomUUID(); ask({ title: `Duplicate ${invoice.number}?`, body: 'Creates a new draft with the same customer and lines. Shift links, payments and email history are not copied.', confirmLabel: 'Duplicate', busyLabel: 'Duplicating…', action: async () => { const result = await finance.duplicate(invoice.id, key); await refreshAfterMutation(); setLink({ invoice: result.id }); } }); }, !isInvoice),
          <Divider key="divider" />,
          item(<CheckCircle2 size={17} />, 'Mark as paid', () => {
            if (invoice.kind === 'super_request') { setMenu(null); setEditor({ kind: 'payment', value: invoice, markPaid: true }); }
            else ask({ title: `Mark ${invoice.number} as paid?`, body: 'Use this when the full amount has arrived. You can still edit the invoice later if something needs correcting.', confirmLabel: 'Mark as paid', busyLabel: 'Saving…', action: async () => { await finance.markPaid(invoice.id, invoice.version); await refreshAfterMutation(); } });
          }, invoice.status === 'paid'),
          item(<CircleDollarSign size={17} />, 'Record a payment', () => { setEditor({ kind: 'payment', value: invoice }); setMenu(null); }, Number(invoice.balance || '0') <= 0, Number(invoice.balance || '0') <= 0 ? 'Nothing owed' : 'Optional, for part payments'),
          item(<PiggyBank size={17} />, 'Create super request', () => ask({ title: 'Create a separate super request?', body: 'Creates a linked request for the super amount, paid to your fund. Your service payment stays separate.', confirmLabel: 'Create request', busyLabel: 'Creating…', action: async () => { await finance.superDocument(invoice.id, invoice.version); await refreshAfterMutation(); } }), !isInvoice || invoice.payload.super_mode !== 'separate' || Boolean(invoice.super_document_id), invoice.super_document_id ? 'Already created' : invoice.payload.super_mode !== 'separate' ? 'Set super to "separate" first' : undefined),
        ];
      })()}
    </Menu>

    <InvoiceReviewDrawer reviewInvoice={receivedBlocked ? null : historyInvoice} historyDocument={historyDocument} receivedMode={receivedMode} busy={busy} error={error} notice={notice}
      onClose={closeHistory} clearError={() => setError('')} clearNotice={() => setNotice('')} clearDocument={() => setHistoryDocument(null)}
      copy={copy} openRevision={openRevision} downloadRevision={downloadRevision} onReview={setReviewAction}
      onReminder={setReminderInvoice}
      onPdf={value => void run(async () => download(await finance.pdf(value.id), `${value.number}.pdf`))}
      onOpenInvoice={value => { closeHistory(); viewInvoice(value); }} />

    {editor?.kind === 'customer' && <CustomerEditor initial={editor.value} onClose={() => setEditor(null)} onSaved={refreshAfterSave} />}
    {reminderInvoice && <InvoiceReminderDialog key={`${reminderInvoice.id}:${reminderInvoice.version}`} invoice={reminderInvoice} onClose={() => setReminderInvoice(null)} onSent={setNotice} />}
    {editor?.kind === 'item' && <ItemEditor initial={editor.value} onClose={() => setEditor(null)} onSaved={refreshAfterSave} />}
    {editor?.kind === 'expense' && <ExpenseEditor initial={editor.value} onClose={() => setEditor(null)} onSaved={refreshAfterSave} />}
    {editor?.kind === 'payment' && <PaymentEditor invoice={editor.value} markPaid={editor.markPaid} onClose={() => setEditor(null)} onSaved={refreshAfterSave} />}

    <InvoiceReviewDialog action={receivedBlocked ? null : reviewAction} busy={busy} error={error} onClose={() => { if (!busy) setReviewAction(null); }}
      onNote={note => setReviewAction(current => current ? { ...current, note } : null)}
      onFundConfirmation={confirmed => setReviewAction(current => current ? { ...current, fundPaymentConfirmed: confirmed } : null)}
      onConfirm={(action, success) => void run(async () => {
        if (receivedBlocked) return;
        const { invoice, kind, note } = action;
        if (kind === 'revise') await finance.requestRevision(invoice.id, invoice.version, note.trim());
        else if (kind === 'paid') await finance.markReceivedPaid(invoice.id, invoice.version, note.trim(), action.fundPaymentConfirmed);
        else await finance.approveForPayment(invoice.id, invoice.version, note.trim());
        setReviewAction(null); await refreshAfterMutation(success);
      }, success)} />

    <ConfirmDialog open={Boolean(confirmation)} title={confirmation?.title ?? ''} destructive={false} busy={busy}
      body={<>{error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}{confirmation?.body}</>}
      confirmLabel={confirmation?.confirmLabel ?? 'Confirm'} busyLabel={confirmation?.busyLabel ?? 'Working…'}
      onClose={() => { if (!busy) setConfirmation(null); }}
      onConfirm={() => void run(async () => { await confirmation?.action(); setConfirmation(null); })} />

    <Snackbar open={Boolean(toast)} autoHideDuration={3000} onClose={() => setToast('')} message={toast} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </Box>
  </>;
}

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import { GuardedModal as Modal } from '@/components/security/GuardedModal';
import { Alert, RefreshControl, ScrollView, View, KeyboardAvoidingView, Platform } from 'react-native';
import { Button, Checkbox, Chip, IconButton, List, Searchbar, Surface, Text, TextInput, useTheme } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { finance, financeStatus, financeToday, renderFinanceCsv, invoiceCsvRows, expenseCsvRows, worksheetCsvRows, type FinanceCustomer, type FinanceCustomerInput, type FinanceItem, type FinanceItemInput, type FinanceInvoice, type FinanceExpense, type FinanceExpenseInput, type FinanceWorksheet } from '@chemisttasker/shared-core';
import FinanceInvoiceEditor from './FinanceInvoiceEditor';
import InvoiceReminderDialog from './InvoiceReminderDialog';
import { receivedInvoiceActions } from './receivedInvoicePolicy';
import { nativeFileBytes } from '@/features/parity/nativeFileBytes';
import { canRecordInvoicePayment } from '@/features/parity/invoicePaymentPolicy';
import { colors, font, radius, space, touch } from '@/constants/tokens';
import { useAuth } from '@/context/AuthContext';
import { SegmentTabs, tabPanelProps } from '@/components/ui/SegmentTabs';
import { ResponsiveSegmentedButtons } from '@/components/ui/ResponsiveSegmentedButtons';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';

const money = (value: string | number) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(Number(value));
// Idempotency identity only; no secrets or authentication use.
const key = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const n = Math.floor(Math.random() * 16); return (c === 'x' ? n : (n & 3) | 8).toString(16); });
const workerTabs = ['Invoices', 'Customers', 'Items', 'Expenses', 'GST / BAS', 'Existing tools'];
const ownerTabs = ['Received', 'Existing tools'];
const noSessionSubscription = () => () => {};
const emptyReceivedInvoices: readonly FinanceInvoice[] = [];
type ReceivedRead = {
  scope: string;
  status: 'loading' | 'ready' | 'stale' | 'unavailable' | 'denied';
  rows: FinanceInvoice[];
};
type Form = { title: string; fields: Record<string, string>; booleans: Record<string, boolean>; save: (fields: Record<string, string>, flags: Record<string, boolean>) => Promise<unknown> };

export default function FinanceWorkspace({ existingTools, receivedMode = false, receivedPersona, issuedAccessReturnTo }: {
  existingTools?: (header: ReactNode) => ReactNode;
  receivedMode?: boolean;
  receivedPersona?: string;
  issuedAccessReturnTo?: Href;
}) {
  const theme = useTheme();
  const router = useRouter();
  const { user, identityGeneration } = useAuth();
  const sessionGeneration = useSyncExternalStore(receivedMode ? watchSessionGeneration : noSessionSubscription, getSessionGeneration, getSessionGeneration);
  const sessionReady = !receivedMode || user == null || identityGeneration === sessionGeneration;
  const ownerScope = `${user?.id ?? 'signed-out'}:${receivedMode ? 'received' : 'issued'}:${sessionGeneration}:${receivedMode ? receivedPersona ?? '' : ''}`;
  const scopeRef = useRef(ownerScope);
  scopeRef.current = ownerScope;
  const loadGen = useRef(0);
  const operationGen = useRef(0);
  const historyGen = useRef(0);
  const worksheetGen = useRef(0);
  const { invoice: invoiceParam } = useLocalSearchParams<{ invoice?: string | string[] }>();
  const linkedId = Array.isArray(invoiceParam) ? invoiceParam[0] : invoiceParam;
  const requestedInvoiceId = typeof linkedId === 'string' && /^[1-9]\d*$/.test(linkedId)
    ? Number(linkedId) : null;
  const handledLink = useRef('');
  const tabs = receivedMode ? ownerTabs : workerTabs;
  const [tab, setTab] = useState(receivedMode ? 'Received' : 'Invoices');
  const [searchEntry, setSearchEntry] = useState({ scope: ownerScope, value: '' });
  const search = searchEntry.scope === ownerScope ? searchEntry.value : '';
  const setSearch = (value: string) => setSearchEntry({ scope: ownerScope, value });
  const [status, setStatus] = useState('All');
  const [customers, setCustomers] = useState<FinanceCustomer[]>([]); const [items, setItems] = useState<FinanceItem[]>([]);
  const [invoices, setInvoices] = useState<FinanceInvoice[]>([]); const [expenses, setExpenses] = useState<FinanceExpense[]>([]);
  const [verifiedIssuedScope, setVerifiedIssuedScope] = useState<string | null>(null);
  const issuedReady = verifiedIssuedScope === ownerScope;
  const [issuedDeniedScope, setIssuedDeniedScope] = useState<string | null>(null);
  const issuedDenied = !receivedMode && issuedDeniedScope === ownerScope && issuedAccessReturnTo != null;
  const [receivedRead, setReceivedRead] = useState<ReceivedRead>({ scope: ownerScope, status: 'loading', rows: [] });
  const receivedReadRef = useRef(receivedRead);
  const publishReceived = useCallback((read: ReceivedRead) => {
    receivedReadRef.current = read;
    setReceivedRead(read);
  }, []);
  const scopedReceived = sessionReady && receivedRead.scope === ownerScope ? receivedRead : null;
  const receivedInvoices = scopedReceived?.rows ?? emptyReceivedInvoices;
  const receivedReady = scopedReceived?.status === 'ready';
  const receivedDenied = scopedReceived?.status === 'denied';
  const receivedLoading = !scopedReceived || scopedReceived.status === 'loading';
  const receivedRefreshing = receivedLoading && receivedInvoices.length > 0;
  const canPullReceived = receivedReady || receivedRefreshing;
  const [receivedRetryScope, setReceivedRetryScope] = useState('');
  const explicitReceivedRetry = receivedRetryScope === ownerScope;
  const retryHadFocus = useRef(false);
  const retryFocusScope = useRef('');
  const receivedHeading = useRef<ComponentRef<typeof View>>(null);
  const denialHeading = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (receivedRetryScope && !explicitReceivedRetry) {
      retryFocusScope.current = '';
      retryHadFocus.current = false;
      setReceivedRetryScope('');
      return;
    }
    if (!explicitReceivedRetry || (!receivedReady && !receivedDenied)) return;
    const returnFocus = retryFocusScope.current === ownerScope && retryHadFocus.current;
    retryFocusScope.current = '';
    retryHadFocus.current = false;
    setReceivedRetryScope('');
    // Avoid moving focus away from an intended deep-linked invoice dialog or a
    // different control the user reached while waiting for the read.
    if (Platform.OS === 'web' && returnFocus && tab === 'Received' && !(receivedReady && requestedInvoiceId != null)
      && typeof document !== 'undefined' && document.activeElement === document.body) {
      (receivedDenied ? denialHeading : receivedHeading).current?.focus();
    }
  }, [explicitReceivedRetry, ownerScope, receivedDenied, receivedReady, receivedRetryScope, requestedInvoiceId, tab]);
  const canReviewReceived = (invoice: FinanceInvoice) => {
    const read = receivedReadRef.current;
    return sessionReady && read.scope === ownerScope && scopeRef.current === ownerScope
      && getSessionGeneration() === sessionGeneration && read.status === 'ready' && read.rows.includes(invoice);
  };
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const running = useRef(false);
  const [errorEntry, setErrorEntry] = useState({ scope: ownerScope, message: '' });
  const error = errorEntry.scope === ownerScope ? errorEntry.message : '';
  const setError = useCallback((message: string) => setErrorEntry({ scope: ownerScope, message }), [ownerScope]);
  const [csvBusy, setCsvBusy] = useState(false); const csvPending = useRef(false); const csvGeneration = useRef(0); const pdfGeneration = useRef(0);
  const [editor, setEditor] = useState<{ invoice?: FinanceInvoice; key: string } | null>(null);
  const [form, setForm] = useState<Form | null>(null); const [formError, setFormError] = useState('');
  const [selected, setSelected] = useState<FinanceInvoice | null>(null);
  const [reminderInvoice, setReminderInvoice] = useState<FinanceInvoice | null>(null);
  const [reminderNotice, setReminderNotice] = useState('');
  const selectedInvoiceRef = useRef<number | null>(null);
  selectedInvoiceRef.current = selected?.id ?? null;
  const [historyDocument, setHistoryDocument] = useState<FinanceInvoice | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  useEffect(() => {
    historyGen.current += 1;
    setHistoryLoading(false);
    setHistoryDocument(null);
    setHistoryError('');
  }, [selected?.id]);
  const [start, setStart] = useState(`${financeToday().slice(0, 4)}-01-01`); const [end, setEnd] = useState(financeToday());
  const [basis, setBasis] = useState<'cash' | 'accrual'>('cash'); const [worksheet, setWorksheet] = useState<FinanceWorksheet | null>(null);
  const load = useCallback(async () => {
    if (!sessionReady || scopeRef.current !== ownerScope || getSessionGeneration() !== sessionGeneration) return;
    const request = ++loadGen.current;
    const scope = ownerScope;
    const current = () => request === loadGen.current && scopeRef.current === scope && getSessionGeneration() === sessionGeneration;
    if (receivedMode) {
      if (!current()) return;
      const previous = receivedReadRef.current;
      const rows = previous.scope === scope ? previous.rows : [];
      publishReceived({ scope, status: 'loading', rows });
      historyGen.current += 1;
      pdfGeneration.current += 1;
      const retireReview = () => {
        selectedInvoiceRef.current = null;
        setSelected(null); setForm(null); setFormError('');
        setHistoryDocument(null); setHistoryLoading(false); setHistoryError('');
      };
      try {
        if (user?.id == null) {
          retireReview();
          publishReceived({ scope, status: 'denied', rows: [] });
          return;
        }
        const nextReceived = await finance.receivedInvoices();
        if (!Array.isArray(nextReceived)) throw new Error('Invalid received invoice list');
        if (!current()) return;
        retireReview();
        publishReceived({ scope, status: 'ready', rows: nextReceived });
      } catch (failure: unknown) {
        if (!current()) return;
        retireReview();
        handledLink.current = '';
        const status = failure && typeof failure === 'object' && 'status' in failure ? failure.status : undefined;
        if (status === 401 || status === 403) {
          publishReceived({ scope, status: 'denied', rows: [] });
        } else {
          publishReceived({ scope, status: rows.length ? 'stale' : 'unavailable', rows });
        }
      } finally {
        if (current()) setLoading(false);
      }
      return;
    }
    try {
      const [c, i, inv, e] = await Promise.all([finance.customers(), finance.items(), finance.invoices(), finance.expenses()]);
      if (!current()) return;
      setCustomers(c); setItems(i); setInvoices(inv); setExpenses(e);
      setVerifiedIssuedScope(scope);
      setIssuedDeniedScope(null);
    } catch (failure: unknown) {
      const status = failure && typeof failure === 'object' && 'status' in failure ? failure.status : undefined;
      const denied = status === 401 || status === 403;
      const message = denied && issuedAccessReturnTo
        ? 'This account can’t open its invoices here.'
        : 'We couldn’t check your finance records. Try again to see the latest invoices.';
      if (current()) {
        if (denied) {
          setVerifiedIssuedScope(null);
          setIssuedDeniedScope(scope);
          selectedInvoiceRef.current = null;
          setSelected(null);
          historyGen.current += 1;
          setHistoryDocument(null);
          setReminderInvoice(null);
        } else {
          setIssuedDeniedScope(null);
        }
        setError(message);
      }
      throw new Error(message);
    } finally {
      if (current()) setLoading(false);
    }
  }, [receivedMode, ownerScope, sessionGeneration, sessionReady, user?.id, issuedAccessReturnTo, publishReceived, setError]);
  const reloadReceived = (explicit = false) => {
    const read = receivedReadRef.current;
    if (!sessionReady || running.current || scopeRef.current !== ownerScope || getSessionGeneration() !== sessionGeneration
      || read.scope !== ownerScope || read.status === 'loading' || read.status === 'denied') return;
    if (explicit) {
      retryFocusScope.current = ownerScope;
      setReceivedRetryScope(ownerScope);
    }
    setError('');
    void load();
  };
  useEffect(() => {
    // Never show a different account's or persona's finance records while
    // refreshing the new authorized scope.
    setInvoices([]); setCustomers([]); setItems([]); setExpenses([]);
    setVerifiedIssuedScope(null); setIssuedDeniedScope(null);
    historyGen.current += 1;
    csvGeneration.current += 1; pdfGeneration.current += 1; csvPending.current = false; setCsvBusy(false);
    handledLink.current = '';
    operationGen.current += 1; running.current = false; setBusy(false);
    setSelected(null); setHistoryDocument(null); setForm(null); setEditor(null);
    setReminderInvoice(null); setReminderNotice('');
    setHistoryLoading(false); setHistoryError(''); setWorksheet(null);
    setError(''); setLoading(true);
    void load().catch(() => {});
    return () => { loadGen.current += 1; historyGen.current += 1; csvGeneration.current += 1; pdfGeneration.current += 1; worksheetGen.current += 1; operationGen.current += 1; };
  }, [load]);
  // Consume ?invoice= only after the authorized finance list has loaded. A
  // re-fetch or screen re-render must not reopen a dismissed review modal.
  useEffect(() => {
    if (requestedInvoiceId == null) { handledLink.current = ''; return; }
    // A failed fetch or an active retry does not prove this invoice is absent.
    // Keep the deep link eligible for selection after a successful reload.
    if (loading || busy || error || !(receivedMode ? receivedReady : issuedReady) || !Number.isSafeInteger(requestedInvoiceId)) return;
    const linkKey = ownerScope + ':' + requestedInvoiceId;
    if (handledLink.current === linkKey) return;
    const found = (receivedMode ? receivedInvoices : invoices).find(row => row.id === requestedInvoiceId);
    if (!found) {
      setError('Invoice ' + requestedInvoiceId + ' is not available in this finance workspace.');
      return;
    }
    handledLink.current = linkKey;
    setTab(receivedMode ? 'Received' : 'Invoices');
    setHistoryDocument(null);
    setHistoryError('');
    setSelected(found);
  }, [requestedInvoiceId, receivedMode, receivedReady, receivedInvoices, invoices, issuedReady, loading, busy, error, ownerScope]);
  const clearInvoiceLink = () => {
    if (requestedInvoiceId != null) router.setParams({ invoice: undefined });
  };
  const beginOperation = () => {
    if (running.current || !sessionReady || scopeRef.current !== ownerScope || getSessionGeneration() !== sessionGeneration
      || (receivedMode && (receivedReadRef.current.scope !== ownerScope || receivedReadRef.current.status !== 'ready'))) return null;
    const operation = ++operationGen.current;
    const current = () => operationGen.current === operation && scopeRef.current === ownerScope
      && getSessionGeneration() === sessionGeneration;
    running.current = true;
    setBusy(true);
    return {
      current,
      finish: () => { if (current()) { running.current = false; setBusy(false); } },
    };
  };
  const run = async (action: () => Promise<unknown>) => {
    const operation = beginOperation();
    if (!operation) return;
    setError('');
    try { await action(); }
    catch (e: any) { if (operation.current()) setError(e.message || 'Unable to complete this action.'); }
    finally { operation.finish(); }
  };
  const openHistoricalRevision = async (invoice: FinanceInvoice, version: number) => {
    if (historyLoading || running.current || (receivedMode && !canReviewReceived(invoice))) return;
    const requestedScope = ownerScope;
    const request = ++historyGen.current;
    const current = () => historyGen.current === request && scopeRef.current === requestedScope && selectedInvoiceRef.current === invoice.id;
    setHistoryLoading(true);
    setHistoryError('');
    setHistoryDocument(null);
    try {
      const revision = receivedMode ? await finance.receivedRevision(invoice.id, version) : await finance.invoiceRevision(invoice.id, version);
      if (!current()) return;
      if (revision.id === invoice.id && revision.version === version) setHistoryDocument(revision);
      else setHistoryError('This revision could not be verified. Please retry.');
    } catch (failure: any) {
      if (current()) setHistoryError(failure?.message || 'Historical revision could not be opened.');
    } finally {
      if (current()) setHistoryLoading(false);
    }
  };
  const sharePdf = async (invoice: FinanceInvoice, received = false, version?: number) => {
    const requestedScope = ownerScope;
    const generation = pdfGeneration.current;
    const sessionGeneration = getSessionGeneration();
    const current = () => scopeRef.current === requestedScope && pdfGeneration.current === generation && sessionGeneration === getSessionGeneration() && (!received || canReviewReceived(invoice));
    if (!current()) return;
    if (!(await Sharing.isAvailableAsync())) throw new Error('PDF sharing is not available on this device.');
    if (!current()) return;
    const targetVersion = version ?? invoice.version;
    const blob = version == null
      ? (received ? await finance.receivedPdf(invoice.id) : await finance.pdf(invoice.id))
      : (received ? await finance.receivedRevisionPdf(invoice.id, version) : await finance.invoiceRevisionPdf(invoice.id, version));
    // A previous-account PDF must never enter this account's native share sheet.
    if (!current()) return;
    const bytes = await nativeFileBytes(blob);
    if (!current()) return;
    // Do not hand HTML error bodies or other unexpected downloads to the OS
    // as an invoice. Same PDF signature requirement as the legacy invoice path.
    if (bytes.length < 5 || bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70 || bytes[4] !== 45) {
      throw new Error('The invoice could not be opened as a PDF.');
    }
    const safeNumber = String(invoice.number).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const file = new File(Paths.cache, `invoice-${invoice.id}-${safeNumber}-revision-${targetVersion}.pdf`);
    try {
      file.create({ overwrite: true });
      await file.write(bytes);
      if (!current()) return;
      await Sharing.shareAsync(file.uri, {
        dialogTitle: 'Share ' + invoice.number + ' revision ' + targetVersion,
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf',
      });
    } finally {
      // Remove the temporary sensitive document even when the share sheet fails.
      try { file.delete(); } catch { /* best-effort cleanup */ }
    }
  };
  const shareCsv = async (name: string, rows: (string | number)[][]) => {
    if (csvPending.current || !user?.id || loading) return;
    const capturedScope = ownerScope;
    const request = ++csvGeneration.current;
    const sessionGeneration = getSessionGeneration();
    const current = () => scopeRef.current === capturedScope && csvGeneration.current === request && sessionGeneration === getSessionGeneration();
    csvPending.current = true;
    setCsvBusy(true);
    setError('');
    let temporary: File | null = null;
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error('CSV sharing is unavailable on this device.');
      if (!current()) return;
      // A CSV is plain text, not an invoice PDF or a bearer-token link.
      const bytes = await nativeFileBytes(new Blob([renderFinanceCsv(rows)],
        { type: 'text/csv;charset=utf-8' }));
      if (!current()) return;
      const safeName = name.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 80);
      temporary = new File(Paths.cache, 'finance-' + String(user.id) + '-' + request + '-' + safeName);
      temporary.create({ overwrite: true });
      await temporary.write(bytes);
      if (!current()) return;
      await Sharing.shareAsync(temporary.uri, {
        dialogTitle: 'Export ' + name,
        mimeType: 'text/csv',
        UTI: 'public.comma-separated-values-text',
      });
    } catch (failure: any) {
      if (current()) setError(failure?.message || 'CSV export failed. Retry the export.');
    } finally {
      if (temporary) {
        try { temporary.delete(); } catch { /* best-effort local-only cleanup */ }
      }
      if (current()) {
        csvPending.current = false;
        setCsvBusy(false);
      }
    }
  };
  const afterSave = async () => {
    const savedScope = ownerScope;
    try { await load(); }
    catch { if (scopeRef.current === savedScope) setError('Saved. Pull to refresh to update the list.'); }
  };
  const ask = (title: string, message: string, action: () => Promise<unknown>) => Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', onPress: () => void run(action) }]);
  const matches = (...values: string[]) => values.join(' ').toLowerCase().includes(search.toLowerCase());
  const visibleIssued = invoices.filter(i =>
    (status === 'All' || financeStatus(i) === status) &&
    matches(i.number, i.payload.customer?.name || '', i.payload.reference));
  const visibleReceived = receivedInvoices.filter(i => matches(i.number, i.payload.issuer_name, i.payload.customer?.name || '', i.last_review_note || ''));
  const clearInvoiceFilters = () => { setSearch(''); setStatus('All'); };
  const panel = { padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceBg, marginBottom: space.md };
  const customerForm = (initial?: FinanceCustomer) => {
    const value: FinanceCustomerInput = initial || { name: '', legal_name: '', abn: '', contact_name: '', email: '', phone: '', address: '', payment_terms_days: 14, notes: '', active: true };
    setFormError(''); setForm({ title: initial ? 'Edit customer' : 'Create customer', fields: { name: value.name, legal_name: value.legal_name, abn: value.abn, contact_name: value.contact_name, email: value.email, phone: value.phone, address: value.address, payment_terms_days: String(value.payment_terms_days), notes: value.notes }, booleans: { active: value.active }, save: (fields, flags) => finance.saveCustomer({ ...value, ...fields, ...flags, payment_terms_days: Number(fields.payment_terms_days) }, initial?.id) });
  };
  const itemForm = (initial?: FinanceItem) => {
    const value: FinanceItemInput = initial || { code: '', name: '', category: 'ProfessionalServices', unit: 'Hours', unit_price: '0.00', tax_code: 'OUT_OF_SCOPE', super_eligible: false, active: true };
    setFormError(''); setForm({ title: initial ? 'Edit item' : 'Create item', fields: { code: value.code, name: value.name, category: value.category, unit: value.unit, unit_price: value.unit_price, tax_code: value.tax_code }, booleans: { super_eligible: value.super_eligible, active: value.active }, save: (fields, flags) => finance.saveItem({ ...value, ...fields, ...flags } as FinanceItemInput, initial?.id) });
  };
  const expenseForm = (initial?: FinanceExpense) => {
    const value: FinanceExpenseInput = initial || { request_key: key(), version: 1, supplier: '', description: '', category: 'Other', incurred_on: financeToday(), paid_on: null, amount: '', gst_amount: '0.00', tax_code: 'OUT_OF_SCOPE', business_use_percent: '100.00', gst_registered: false, evidence_confirmed: false, reimbursable: false, reference: '', notes: '' };
    setFormError(''); setForm({ title: 'Expense details', fields: { supplier: value.supplier, description: value.description, category: value.category, incurred_on: value.incurred_on, paid_on: value.paid_on || '', amount: value.amount, gst_amount: value.gst_amount, tax_code: value.tax_code, business_use_percent: value.business_use_percent, reference: value.reference, notes: value.notes }, booleans: { gst_registered: value.gst_registered, evidence_confirmed: value.evidence_confirmed, reimbursable: value.reimbursable }, save: (fields, flags) => finance.saveExpense({ ...value, ...fields, ...flags, paid_on: fields.paid_on || null } as FinanceExpenseInput, initial?.id) });
  };
  const openPayment = (invoice: FinanceInvoice) => {
    if (receivedMode || !canRecordInvoicePayment(invoice) || scopeRef.current !== ownerScope
      || getSessionGeneration() !== sessionGeneration) return;
    setSelected(null);
    clearInvoiceLink();
    router.push(`/finance/invoices/${invoice.id}/payment` as any);
  };
  const reviewForm = (invoice: FinanceInvoice, kind: 'approve' | 'revise' | 'paid') => {
    if (!canReviewReceived(invoice)) return;
    setSelected(null); clearInvoiceLink(); setFormError('');
    const needsFundConfirmation = kind === 'paid' && invoice.kind === 'super_request';
    setForm({ title: kind === 'revise' ? 'Request invoice revision' : kind === 'paid' ? 'Mark invoice paid' : 'Approve for payment', fields: { note: '' }, booleans: needsFundConfirmation ? { fund_payment_confirmed: false } : {}, save: async (fields, flags) => {
      if (!canReviewReceived(invoice)) throw new Error('Reload received invoices and review the current invoice before continuing.');
      const note = fields.note.trim();
      if (kind === 'revise' && !note) throw new Error('Add a revision note for the worker.');
      if (needsFundConfirmation && !flags.fund_payment_confirmed) throw new Error('Confirm the payment went to the super fund.');
      if (kind === 'revise') return finance.requestRevision(invoice.id, invoice.version, note);
      if (kind === 'paid') return finance.markReceivedPaid(invoice.id, invoice.version, note, flags.fund_payment_confirmed);
      return finance.approveForPayment(invoice.id, invoice.version, note);
    }});
  };
  const markPaidForm = (invoice: FinanceInvoice) => {
    setSelected(null); clearInvoiceLink(); setFormError('');
    setForm({ title: `Mark ${invoice.number} paid`, fields: {}, booleans: { fund_payment_confirmed: false }, save: async (_fields, flags) => {
      if (!flags.fund_payment_confirmed) throw new Error('Confirm the payment went to the super fund.');
      return finance.markPaid(invoice.id, invoice.version, flags.fund_payment_confirmed);
    } });
  };
  const closeForm = () => { if (!busy) Alert.alert('Discard changes?', 'Unsaved changes will be lost.', [{ text: 'Keep editing', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => setForm(null) }]); };
  const saveForm = async () => {
    if (!form) return;
    const operation = beginOperation();
    if (!operation) return;
    setFormError('');
    try {
      await form.save(form.fields, form.booleans);
      if (!operation.current()) return;
      await afterSave();
      if (operation.current()) setForm(null);
    } catch (e: any) {
      if (operation.current()) setFormError(e.message || 'Unable to save.');
    } finally {
      operation.finish();
    }
  };
  if (editor) return <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }} edges={['bottom']}><FinanceInvoiceEditor requestKey={editor.key} initial={editor.invoice} previous={invoices.find(i => i.kind === 'invoice')} customers={customers} items={items} onClose={() => { if (scopeRef.current === ownerScope) setEditor(null); }} onSaved={afterSave} /></SafeAreaView>;
  const fieldOptions: Record<string, string[]> = { tax_code: ['GST', 'GST_FREE', 'INPUT_TAXED', 'OUT_OF_SCOPE'], ...(form?.title.toLowerCase().includes('item') ? { category: ['ProfessionalServices', 'Superannuation', 'Transportation', 'Accommodation', 'Miscellaneous'] } : {}) };
  const labels: Record<string, string> = { name: 'Name', legal_name: 'Legal entity name', abn: 'ABN', contact_name: 'Accounts contact', email: 'Invoice email', phone: 'Phone', address: 'Billing address', payment_terms_days: 'Payment terms (days)', notes: 'Notes', active: 'Active', code: 'Item code (optional)', category: 'Category', unit: 'Unit', unit_price: 'Unit price (AUD)', tax_code: 'Tax treatment', super_eligible: 'Include in reviewed super base', supplier: 'Supplier', description: 'Description', incurred_on: 'Incurred date (YYYY-MM-DD)', paid_on: 'Paid date (YYYY-MM-DD, optional)', amount: 'Amount (AUD)', gst_amount: 'Actual GST (AUD)', business_use_percent: 'Business use %', reference: 'Reference', gst_registered: 'I am registered for GST for this acquisition', evidence_confirmed: 'I hold the required tax invoice / evidence', reimbursable: 'Potentially reimbursable', fund_payment_confirmed: 'Payment went to the super fund', date: 'Payment date (YYYY-MM-DD)' };
  return <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: theme.colors.background }}>
    <View style={{ padding: 16, flexDirection: 'row', alignItems: 'center' }}><View style={{ flex: 1 }}><View ref={receivedMode ? receivedHeading : undefined} tabIndex={receivedMode && Platform.OS === 'web' ? -1 : undefined}
        accessibilityRole={receivedMode ? "header" : undefined}><Text variant="titleLarge" style={{ fontFamily: font.outfit.medium, color: colors.textPrimary }}>{receivedMode ? 'Received invoices' : 'Invoices & finances'}</Text></View><Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{receivedMode ? 'Review invoices sent to your pharmacy, ask for changes and record payments.' : 'Create, revise, send and track invoices.'}</Text></View>{!receivedMode ? <IconButton icon="plus" accessibilityLabel="Create invoice" testID="invoice-create-toolbar" disabled={!issuedReady || loading || busy} onPress={() => setEditor({ key: key() })} /> : null}</View>
    {tab === 'Existing tools' && existingTools ? existingTools(
      <View style={{ padding: 16 }}><SegmentTabs tabs={tabs.filter(t => t !== 'Existing tools' || existingTools).map(t => ({ value: t, label: t === 'Existing tools' ? 'More tools' : t }))} value={tab} onChange={t => { setTab(t); setSearch(''); }} label="Finance sections" idPrefix="finance-sections" mobileWrap /></View>
    ) : <ScrollView keyboardShouldPersistTaps="handled" refreshControl={receivedMode
      // React Native Web inserts this wrapper around the scroll content when provided;
      // keep it mounted so changing read state doesn't replace focused list/tab controls.
      ? (Platform.OS === 'web' || canPullReceived ? <RefreshControl refreshing={receivedRefreshing}
          onRefresh={canPullReceived ? () => reloadReceived() : undefined} /> : undefined)
      : <RefreshControl refreshing={busy} onRefresh={issuedDenied ? undefined : () => void run(load)} />} contentContainerStyle={{ padding: 16 }}>
      <SegmentTabs tabs={tabs.filter(t => t !== 'Existing tools' || existingTools).map(t => ({ value: t, label: t === 'Existing tools' ? 'More tools' : t }))} value={tab} onChange={t => { setTab(t); setSearch(''); }} label="Finance sections" idPrefix="finance-sections" mobileWrap />
      <View {...tabPanelProps('finance-sections', tab)} style={{ marginTop: space.md }}>
      {!!reminderNotice && <Text accessibilityLiveRegion="polite" style={{ marginBottom: space.md }}>{reminderNotice}</Text>}
      {!!error && <Surface elevation={0} style={[panel, { backgroundColor: colors.status.red.bg, borderColor: colors.status.red.fg }]}>
        <Text accessibilityRole="alert" variant="titleSmall" style={{ color: colors.status.red.fg }}>
          {issuedDenied ? 'Invoices aren’t available' : 'Could not refresh this workspace'}
        </Text>
        <Text style={{ color: colors.textPrimary, marginTop: space.sm, marginBottom: space.md }}>{error}</Text>
        {issuedDenied && issuedAccessReturnTo ? (
          <Button mode="outlined" contentStyle={{ minHeight: touch.min }} onPress={() => router.replace(issuedAccessReturnTo)}>
            Back to dashboard
          </Button>
        ) : (
          <Button mode="outlined" disabled={busy} loading={busy} contentStyle={{ minHeight: touch.min }} onPress={() => void run(load)}>
            Try again
          </Button>
        )}
      </Surface>}
      {!receivedMode && (loading || (tab === 'Invoices' && !issuedReady && !error)) ? <ActivityIndicator accessibilityLabel="Loading finance records" /> : <>
      {tab !== 'GST / BAS' && (!receivedMode ? tab !== 'Invoices' || (issuedReady && invoices.length > 0) : receivedReady || receivedInvoices.length > 0) && <Searchbar placeholder={`Search ${tab.toLowerCase()}`} value={search} onChangeText={setSearch} style={{ borderRadius: radius.control, marginBottom: space.lg, backgroundColor: colors.surfaceBg }} />}
      {/* A failed read does not establish a zero balance, a zero count or an empty export. */}
      {tab === 'Invoices' && issuedReady && <>
        {invoices.length > 0 ? <>
        <Button mode="outlined" icon="file-delimited" disabled={csvBusy || loading} loading={csvBusy}
          onPress={() => void shareCsv('workspace-invoices.csv', invoiceCsvRows(visibleIssued))}>
          Export invoices CSV
        </Button>
        </> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 24, marginTop: space.md, marginBottom: space.lg }}><View><Text variant="labelMedium">Balance due</Text><Text variant="titleLarge">{money(invoices.filter(i => !i.voided && i.kind === 'invoice').reduce((sum, i) => sum + Number(i.balance), 0))}</Text></View><View><Text variant="labelMedium">Saved</Text><Text variant="titleLarge">{invoices.filter(i => financeStatus(i) === 'Saved').length}</Text></View></View>
        {invoices.length > 0 ? <><ResponsiveSegmentedButtons accessibilityLabel="Invoice status" value={status} onValueChange={setStatus} buttons={['All', 'Saved', 'Sent', 'Approved for payment', 'Revision requested', 'Overdue', 'Part paid', 'Paid'].map(value => ({ value, label: value }))} />
        </> : null}
        {visibleIssued.map(i => <Surface key={i.id} elevation={0} style={panel}><View style={{ flexDirection: 'row', alignItems: 'center' }}><View style={{ flex: 1 }}><Text variant="titleMedium">{i.number}</Text><Text>{i.payload.customer?.name}</Text></View><Chip compact>{financeStatus(i)}</Chip></View><View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 16 }}><Text variant="bodySmall">Due {i.payload.due_date}</Text><Text variant="titleMedium">{money(i.balance)}</Text></View><Button mode="outlined" onPress={() => { setHistoryDocument(null); setHistoryError(''); setSelected(i); }}>View invoice</Button></Surface>)}
        {!error && invoices.length > 0 && !visibleIssued.length && <View style={{ ...panel, gap: space.sm }}>
          <Text accessibilityLiveRegion="polite" variant="titleMedium">No invoices match your filters</Text>
          <Button mode="outlined" contentStyle={{ minHeight: touch.min }} onPress={clearInvoiceFilters}>Clear filters</Button>
        </View>}
        {!error && !invoices.length && <View style={{ padding: space['2xl'], alignItems: 'center', gap: space.md }}><Text variant="titleMedium" style={{ alignSelf: 'stretch', textAlign: 'center' }}>Create your first invoice</Text><Text style={{ textAlign: 'center' }}>Save a customer and an item, then bill your work.</Text><Button mode="contained" onPress={() => setEditor({ key: key() })}>Create invoice</Button></View>}
      </>}
      {tab === 'Received' && <>
        {receivedReady ? <Text style={{ marginBottom: 12, color: theme.colors.onSurfaceVariant }}>Invoices sent by pharmacists appear here. Request a revision when hours, finish time, rate, GST or another detail needs correction.</Text> :
          <Surface elevation={0} style={[panel, { gap: space.sm }]}>
            <View ref={receivedDenied ? denialHeading : undefined} tabIndex={receivedDenied && Platform.OS === 'web' ? -1 : undefined} accessibilityRole="header">
              <Text variant="titleMedium">
                {receivedDenied ? 'Received invoices aren’t available to this account' :
                  receivedInvoices.length ? 'Last loaded invoices' :
                  receivedLoading ? 'Loading received invoices' : 'Could not load received invoices'}
              </Text>
            </View>
            <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.onSurfaceVariant }}>
              {receivedDenied ? 'Invoice details have been hidden because this account cannot view the list.' :
                receivedRefreshing ? 'Checking the latest invoices. Review is paused.' :
                receivedLoading ? 'Getting the invoices this account can view.' :
                receivedInvoices.length ? 'We couldn’t check for changes. These details are from the last successful load. Reload before reviewing or recording payment.' :
                'We couldn’t check your invoices. Reload to try again.'}
            </Text>
            {receivedDenied || (receivedLoading && !explicitReceivedRetry) ? null :
              <Button mode="outlined" accessibilityState={{ busy: receivedLoading }} contentStyle={{ minHeight: touch.min }}
                onFocus={() => { retryHadFocus.current = true; }}
                onBlur={() => { retryHadFocus.current = false; }}
                onPress={() => reloadReceived(true)}>Reload received invoices</Button>}
          </Surface>}
        {visibleReceived.map(i => <Surface key={i.id} elevation={0} style={panel}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}><View style={{ flex: 1 }}><Text variant="titleMedium">{i.number}</Text><Text>{i.payload.issuer_name}</Text><Text variant="bodySmall">{i.payload.customer?.name} · revision {i.version}</Text></View>{receivedReady ? <Chip compact>{financeStatus(i)}</Chip> : null}</View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 12 }}><Text>{receivedReady ? 'Payable' : 'Last loaded total'}</Text><Text variant="titleMedium">{money(i.calculation.payable)}</Text></View>
          {i.last_review_note ? <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 8 }}>{i.last_review_note}</Text> : null}
          {receivedReady ? <Button mode="outlined" onPress={() => {
            if (!canReviewReceived(i)) return;
            setHistoryDocument(null); setHistoryError(''); setSelected(i);
          }}>Review invoice</Button> : null}
        </Surface>)}
        {!error && receivedInvoices.length > 0 && !visibleReceived.length && <View style={{ ...panel, gap: space.sm }}>
          <Text accessibilityLiveRegion="polite" variant="titleMedium">{receivedReady ? 'No received invoices match your search' : 'No last loaded invoices match your search'}</Text>
          <Button mode="outlined" contentStyle={{ minHeight: touch.min }} onPress={() => setSearch('')}>Clear search</Button>
        </View>}
        {receivedReady && !error && !receivedInvoices.length && <View style={{ padding: space['2xl'], alignItems: 'center' }}><Text variant="titleMedium">No received invoices yet</Text><Text>Invoices will appear after the pharmacist sends them.</Text></View>}
      </>}
      {tab === 'Customers' && <><Button icon="plus" onPress={() => customerForm()} style={{ marginBottom: 16 }}>Create customer</Button>{customers.filter(c => matches(c.name, c.abn)).map(c => <Surface key={c.id} elevation={0} style={panel}><Text variant="titleMedium">{c.name}</Text><Text>{c.email || 'No invoice email'}</Text><Text variant="bodySmall">{c.payment_terms_days}-day terms · ABN {c.abn || 'not supplied'}</Text>{c.abn_checked_at && c.abn_result ? <View style={{ marginVertical: space.sm }}>
          <Text variant="bodyMedium">{String(c.abn_result.entity_name || 'ABR entity not provided')}</Text>
          <Text variant="bodySmall">{String(c.abn_result.entity_type || 'Entity type unavailable')} · ABN status: {String(c.abn_result.abn_status || 'Unknown')}</Text>
          <Text variant="bodySmall">{c.abn_result.abn_gst_registered === true ? 'GST registered' : 'GST not registered'} · Checked {new Date(c.abn_checked_at).toLocaleDateString('en-AU')}</Text>
          <Text variant="bodySmall">ABR information does not establish legal ownership or customer identity.</Text>
        </View> : null}<View style={{ flexDirection: 'row' }}><Button onPress={() => customerForm(c)}>Edit</Button><Button disabled={busy || !c.abn} onPress={() => void run(async () => { await finance.lookupAbn(c.id); await load(); })}>Check ABN</Button></View></Surface>)}</>}
      {tab === 'Items' && <><View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 }}><Button icon="plus" onPress={() => itemForm()}>Create item</Button><Button disabled={busy} onPress={() => void run(async () => { await finance.seedItems(); await load(); })}>Starter items</Button></View>{items.filter(i => matches(i.code, i.name)).map(i => <Surface key={i.id} elevation={0} style={panel}><Text variant="titleMedium">{i.name}</Text><Text>{i.code} · {money(i.unit_price)} / {i.unit}</Text><Text variant="bodySmall">{i.tax_code.replaceAll('_', ' ')}</Text><Button onPress={() => itemForm(i)}>Edit item</Button></Surface>)}</>}
      {tab === 'Expenses' && <>
        <Button mode="outlined" icon="file-delimited" disabled={csvBusy || loading} loading={csvBusy}
          onPress={() => void shareCsv('workspace-expenses.csv', expenseCsvRows(expenses))}>
          Export expenses CSV
        </Button>
        <Button icon="plus" onPress={() => expenseForm()} style={{ marginBottom: 16 }}>Create expense</Button>{expenses.filter(e => matches(e.supplier, e.description)).map(e => <Surface key={e.id} elevation={0} style={panel}><Text variant="titleMedium">{e.supplier}</Text><Text>{e.description}</Text><Text>{money(e.amount)} · {e.incurred_on}</Text><Text variant="bodySmall">{e.receipts.length} receipts · {e.paid_on ? 'Paid' : 'Unpaid'}</Text><Button onPress={() => expenseForm(e)}>Edit expense</Button><Button accessibilityLabel="Manage receipts" contentStyle={{ minHeight: touch.min }} onPress={() => router.push(`/finance/expenses/${e.id}/receipt` as any)}>Manage receipts</Button></Surface>)}</>}
      {tab === 'GST / BAS' && <View style={{ gap: 16 }}><Text variant="titleMedium">GST worksheet</Text><Text>Estimate only. Legacy invoices and unsupported adjustments are excluded; this is not a complete BAS.</Text><TextInput mode="outlined" label="Start (YYYY-MM-DD)" value={start} onChangeText={v => { setStart(v); worksheetGen.current += 1; setWorksheet(null); }} /><TextInput mode="outlined" label="End (YYYY-MM-DD)" value={end} onChangeText={v => { setEnd(v); worksheetGen.current += 1; setWorksheet(null); }} /><View style={{ flexDirection: 'row', gap: 8 }}>{(['cash', 'accrual'] as const).map(b => <Chip key={b} selected={basis === b} onPress={() => { setBasis(b); worksheetGen.current += 1; setWorksheet(null); }}>{b === 'cash' ? 'Cash' : 'Accrual'}</Chip>)}</View><Button mode="contained" disabled={busy} onPress={() => void run(async () => { const request = ++worksheetGen.current; const result = await finance.worksheet(start, end, basis); if (request === worksheetGen.current) setWorksheet(result); })}>Calculate worksheet</Button>{worksheet && <>
          <Button mode="outlined" icon="file-delimited" disabled={csvBusy || loading} loading={csvBusy}
            onPress={() => void shareCsv('DRAFT-gst-worksheet.csv', worksheetCsvRows(worksheet))}>
            Export draft worksheet CSV
          </Button>
          <Surface elevation={0} style={panel}>{[['G1 · Sales', worksheet.G1], ['1A · GST on sales', worksheet['1A']], ['1B · GST credits', worksheet['1B']], ['Estimated net GST', worksheet.estimated_gst_net]].map(([label, amount]) => <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12 }}><Text>{label}</Text><Text>{money(amount)}</Text></View>)}{worksheet.warnings.map(w => <Text key={w} variant="bodySmall">{w}</Text>)}<Text>Excluded legacy invoices: {worksheet.excluded_legacy_invoice_count}</Text></Surface></>}</View>}
      </>}
      </View>
    </ScrollView>}
    <Modal visible={!!selected && (!receivedMode || receivedReady)} animationType="slide" onRequestClose={() => { if (!historyLoading) { setHistoryDocument(null); setSelected(null); clearInvoiceLink(); } }}>
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
          <Button icon="arrow-left" contentStyle={{ minHeight: touch.min }} disabled={historyLoading} onPress={() => { if (historyDocument) setHistoryDocument(null); else { setSelected(null); clearInvoiceLink(); } }}>
            {historyDocument ? 'Back to invoice' : 'Back to invoices'}
          </Button>
          {historyError ? <Text accessibilityRole="alert" style={{ color: theme.colors.error }}>{historyError}</Text> : null}
          {historyLoading ? <ActivityIndicator accessibilityLabel="Loading historical invoice revision" /> : null}
          {selected && historyDocument ? <>
            <Text variant="headlineSmall">Revision {historyDocument.version} · {historyDocument.number}</Text>
            <Chip style={{ alignSelf: 'flex-start' }}>Read-only historical document</Chip>
            <Text>{historyDocument.payload.customer?.name || historyDocument.payload.issuer_name}</Text>
            <Text>Issued {historyDocument.payload.invoice_date} · Due {historyDocument.payload.due_date}</Text>
            {historyDocument.payload.lines.map((line, index) =>
              <List.Item key={index} title={line.description} description={line.quantity + ' ' + (line.unit || '') + ' × ' + money(line.unit_price)} />
            )}
            <Surface elevation={0} style={panel}>
              <Text variant="titleMedium">Revision totals</Text>
              <Text>Subtotal {money(historyDocument.calculation.subtotal)}</Text>
              <Text>GST {money(historyDocument.calculation.gst)}</Text>
              <Text variant="titleLarge">Payable {money(historyDocument.calculation.payable)}</Text>
            </Surface>
            <Button mode="outlined" icon="share-variant" disabled={busy} onPress={() => void run(() => sharePdf(selected, receivedMode, historyDocument.version))}>
              Share this revision PDF
            </Button>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              Historical revisions cannot be edited, sent, approved or marked paid from this view.
            </Text>
          </> : selected ? <>
            <Text variant="headlineSmall">{selected.number}</Text>
            <Chip style={{ alignSelf: 'flex-start' }}>{financeStatus(selected)}</Chip>
            <Text>{receivedMode ? selected.payload.issuer_name : selected.payload.customer?.name}</Text>
            <Text variant="headlineMedium">{money(selected.calculation.payable)}</Text>
            <Text>Revision {selected.version} · GST {money(selected.calculation.gst)}</Text>
            {selected.has_unsent_revision ? <Surface elevation={0} style={[panel, { backgroundColor: theme.colors.surfaceVariant }]}><Text variant="bodyMedium" style={{ fontWeight: '700' }}>Last delivered revision</Text><Text variant="bodySmall">The worker has saved a newer revision but has not sent it yet. This delivered version stays available read-only until the replacement is sent.</Text></Surface> : null}
            {selected.payload.lines.map((line, i) => <List.Item key={i} title={line.description}
              titleNumberOfLines={receivedMode ? 0 : undefined}
              description={line.quantity + ' ' + (line.unit || '') + ' × ' + money(line.unit_price)} />)}
            {!!selected.revisions?.length && <Surface elevation={0} style={panel}>
              <Text variant="titleSmall" style={{ fontWeight: '700', marginBottom: 8 }}>Revision history</Text>
              {selected.revisions.map(revision => <View key={revision.version} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
                <View style={{ flex: 1 }}><Text>Revision {revision.version}</Text><Text variant="bodySmall">{revision.invoice_status.replaceAll('_', ' ')} · {money(revision.calculation.payable)}</Text></View>
                <Button compact disabled={busy || historyLoading} onPress={() => void openHistoricalRevision(selected, revision.version)}>View</Button>
                <Button compact disabled={busy || historyLoading} onPress={() => void run(() => sharePdf(selected, receivedMode, revision.version))}>Share PDF</Button>
              </View>)}
            </Surface>}
            {receivedMode ? <View style={{ gap: 8 }}>
              <Button mode="outlined" icon="share-variant" disabled={busy} onPress={() => void run(() => sharePdf(selected, true))}>Share delivered PDF</Button>
              <Button mode="contained" contentStyle={{ minHeight: touch.min }} disabled={busy || !receivedInvoiceActions(selected).approve} onPress={() => reviewForm(selected, 'approve')}>Approve for payment</Button>
              <Button mode="outlined" contentStyle={{ minHeight: touch.min }} disabled={busy || !receivedInvoiceActions(selected).revise} textColor={theme.colors.error} onPress={() => reviewForm(selected, 'revise')}>Request revision</Button>
              <Button mode="outlined" contentStyle={{ minHeight: touch.min }} disabled={busy || !receivedInvoiceActions(selected).paid} onPress={() => reviewForm(selected, 'paid')}>Mark paid</Button>
              {!receivedInvoiceActions(selected).approve && (selected.status === 'paid' || selected.review_status === 'APPROVED_FOR_PAYMENT') ? (
                <Text variant="bodySmall" style={{ color: colors.textSecondary }}>
                  {selected.status === 'paid' ? 'Payment is already recorded for this invoice.' : 'This invoice is already approved for payment.'}
                </Text>
              ) : null}
            </View> : <>
              <Button mode="contained" onPress={() => { setEditor({ invoice: selected, key: selected.request_key }); setSelected(null); }}>Edit invoice</Button>
              <Button mode="outlined" icon="share-variant" disabled={busy} onPress={() => void run(() => sharePdf(selected))}>Share PDF</Button>
              {selected.kind === 'invoice' ? <Button onPress={() => {
                const requestKey = key();
                ask('Duplicate invoice?', 'Create a separate editable invoice without shift links or payment history.', async () => {
                  const copy = await finance.duplicate(selected.id, requestKey);
                  setSelected(null); setEditor({ invoice: copy, key: copy.request_key }); await load();
                });
              }}>Duplicate</Button> : null}
              <Button disabled={busy} onPress={() => ask(
                'Send current revision?',
                'Email revision ' + selected.version + ' to ' + (selected.payload.customer?.email || 'the saved recipient') + '.',
                async () => { await finance.send(selected.id, selected.version); setSelected(null); await load(); },
              )}>Send email</Button>
              <Button mode="outlined" disabled={busy || selected.status !== 'sent' || Number(selected.balance) <= 0 || selected.voided} onPress={() => { setReminderInvoice(selected); setSelected(null); clearInvoiceLink(); }}>Send payment reminder</Button>
              <Button disabled={selected.status === 'paid'} onPress={() => selected.kind === 'super_request' ? markPaidForm(selected) : ask(
                'Mark paid?',
                'This status can still be corrected later by editing and saving a new revision.',
                async () => { await finance.markPaid(selected.id, selected.version); setSelected(null); await load(); },
              )}>Mark paid</Button>
              <Button disabled={busy || !canRecordInvoicePayment(selected)} contentStyle={{ minHeight: touch.min }}
                onPress={() => openPayment(selected)}>Record payment</Button>
              {selected.kind === 'invoice' && selected.payload.super_mode === 'separate' && !selected.super_document_id ? <Button onPress={() => ask(
                'Create contribution request?',
                'Create a separate contribution request for payment to the super fund.',
                async () => { await finance.superDocument(selected.id, selected.version); setSelected(null); await load(); },
              )}>Create super request</Button> : null}
            </>}
          </> : null}
          {!!error && <Text style={{ color: theme.colors.error }}>{error}</Text>}
        </ScrollView>
      </SafeAreaView>
    </Modal>
    {reminderInvoice && <InvoiceReminderDialog key={`${reminderInvoice.id}:${reminderInvoice.version}`} invoice={reminderInvoice} onClose={() => setReminderInvoice(null)} onSent={setReminderNotice} />}
    <Modal visible={!!form && (!receivedMode || receivedReady)} animationType="slide" onRequestClose={closeForm}><SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><View style={{ flexDirection: 'row', alignItems: 'center', padding: 12 }}><IconButton icon="close" accessibilityLabel="Close form" disabled={busy} onPress={closeForm} /><Text variant="titleLarge" style={{ flex: 1 }}>{form?.title}</Text><Button mode="contained" disabled={busy} loading={busy} onPress={() => void saveForm()}>Save</Button></View><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 16 }}>{!!formError && <Text accessibilityRole="alert" style={{ color: theme.colors.error }}>{formError}</Text>}{form && Object.entries(form.fields).map(([name, value]) => fieldOptions[name] ? <View key={name} style={{ gap: 8 }}><Text variant="labelLarge">{labels[name] || name}</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{fieldOptions[name].map(option => <Chip key={option} selected={value === option} onPress={() => setForm({ ...form, fields: { ...form.fields, [name]: option } })}>{option.replaceAll('_', ' ')}</Chip>)}</View></View> : <TextInput key={name} mode="outlined" dense label={labels[name] || name} value={value} disabled={busy} keyboardType={name === 'email' ? 'email-address' : ['amount', 'gst_amount', 'unit_price', 'business_use_percent', 'payment_terms_days'].includes(name) ? 'decimal-pad' : 'default'} onChangeText={text => setForm({ ...form, fields: { ...form.fields, [name]: text } })} />)}{form && Object.entries(form.booleans).map(([name, value]) => <Checkbox.Item key={name} label={labels[name] || name} disabled={busy} status={value ? 'checked' : 'unchecked'} onPress={() => setForm({ ...form, booleans: { ...form.booleans, [name]: !value } })} />)}</ScrollView></KeyboardAvoidingView></SafeAreaView></Modal>
  </SafeAreaView>;
}

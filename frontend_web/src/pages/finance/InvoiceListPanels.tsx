import { Box, Button, MenuItem, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import { AlertTriangle, Download, FileText, Send, Wallet, X } from 'lucide-react';
import type { RefObject } from 'react';
import type { FinanceCustomer, FinanceInvoice } from '@chemisttasker/shared-core';
import MetricStrip from '../../components/ui/MetricStrip';
import SectionCard from '../../components/ui/SectionCard';
import { INVOICE_TIMEFRAME_OPTIONS, type buildInvoiceStats, type InvoiceTimeframe } from '../dashboard/sidebar/Invoices/invoiceStats';
import { dollars } from './helpers';
import { receivedKey, receivedTabs, statusTabs, type ReceivedKey, type StatusKey } from './invoiceFilters';
import { Empty, InvoiceRow, ReceivedInvoiceRow } from './InvoiceRows';

type Lists = { invoices: FinanceInvoice[]; busy: boolean; search: string; setSearch: (value: string) => void; onPdf: (invoice: FinanceInvoice) => void };
type IssuedProps = Lists & {
  customers: FinanceCustomer[]; visibleInvoices: FinanceInvoice[]; invoiceStatus: StatusKey;
  setInvoiceStatus: (value: StatusKey) => void; statusCount: (value: StatusKey) => number;
  customerFilter: string; setCustomerFilter: (value: string) => void;
  fromDate: string; toDate: string; setFromDate: (value: string) => void; setToDate: (value: string) => void;
  filtersActive: boolean; resetFilters: () => void; invoiceCsv: () => void;
  snapshotTimeframe: InvoiceTimeframe; setSnapshotTimeframe: (value: InvoiceTimeframe) => void;
  stats: ReturnType<typeof buildInvoiceStats>; draftCount: number; overdueCount: number;
  viewInvoice: (invoice: FinanceInvoice) => void; onNew: () => void;
  onMenu: (anchor: HTMLElement, invoice: FinanceInvoice) => void;
};
type ReceivedProps = Omit<Lists, 'invoices'> & {
  receivedInvoices: FinanceInvoice[]; searchedReceived: FinanceInvoice[]; visibleReceived: FinanceInvoice[];
  receivedBlocked: boolean; receivedFilter: ReceivedKey; setReceivedFilter: (value: ReceivedKey) => void;
  receivedSearch: RefObject<HTMLInputElement | null>; openHistory: (invoice: FinanceInvoice) => void;
};
const timeframeLabel = (value: InvoiceTimeframe) => ({ '30d': 'Last 30 days', '90d': 'Last 90 days', this_year: 'This year', all: 'All time' }[value]);

export function IssuedInvoicePanel({ invoices, customers, busy, search, setSearch, onPdf, visibleInvoices, invoiceStatus,
  setInvoiceStatus, statusCount, customerFilter, setCustomerFilter, fromDate, toDate, setFromDate, setToDate,
  filtersActive, resetFilters, invoiceCsv, snapshotTimeframe, setSnapshotTimeframe, stats, draftCount, overdueCount,
  viewInvoice, onNew, onMenu }: IssuedProps) {
  // The filtered list sits below the totals; bring it into view so the tap visibly does something.
  const showStatus = (key: StatusKey) => {
    setInvoiceStatus(key);
    const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    document.getElementById('invoice-status-tabs')?.scrollIntoView({ behavior, block: 'start' });
  };
  return <>
    {invoices.length ? <Stack spacing={1.25}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
        <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 13.5 }}>Totals by invoice date</Typography>
        <TextField select size="small" value={snapshotTimeframe} onChange={event => setSnapshotTimeframe(event.target.value as InvoiceTimeframe)} inputProps={{ 'aria-label': 'Time frame for totals' }} sx={{ width: 160 }}>
          {INVOICE_TIMEFRAME_OPTIONS.map(option => <MenuItem key={option.value} value={option.value}>{timeframeLabel(option.value)}</MenuItem>)}
        </TextField>
      </Stack>
      <MetricStrip label="Invoice totals" items={[
        { label: 'Drafts', value: dollars(stats.draftTotal), caption: `${draftCount} not sent yet`, icon: <FileText />, tone: 'violet', onClick: () => showStatus('saved') },
        { label: 'Awaiting payment', value: dollars(stats.awaitingPayment), caption: 'Sent and still owed', icon: <Send />, tone: 'blue', onClick: () => showStatus('sent') },
        { label: 'Overdue', value: dollars(stats.overdueTotal), caption: `${overdueCount} past the due date`, icon: <AlertTriangle />, tone: 'magenta', onClick: () => showStatus('overdue') },
        { label: 'Received', value: dollars(stats.paymentsReceived), caption: `${timeframeLabel(snapshotTimeframe)}`, icon: <Wallet />, tone: 'cyan', onClick: () => showStatus('paid') },
      ]} />
    </Stack> : null}
    <SectionCard dense title="Your invoices" action={invoices.length ? <Button startIcon={<Download size={15} />} onClick={invoiceCsv} disabled={!visibleInvoices.length}>Export CSV</Button> : undefined}>
      {invoices.length ? <>
        <Tabs value={invoiceStatus} onChange={(_, next: StatusKey) => setInvoiceStatus(next)} variant="scrollable" scrollButtons={false} aria-label="Invoice status" id="invoice-status-tabs" sx={{ mb: 2, minHeight: 44, scrollMarginTop: 96 }}>
          {statusTabs.map(([key, label]) => <Tab key={key} value={key} label={`${label} ${statusCount(key)}`} sx={{ minHeight: 44 }} />)}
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
              onPdf={onPdf}
              onMenu={onMenu} />)}</Box>
          : <Empty title="No invoices match" detail="Change the status, customer, dates or search to see more." actionLabel="Clear filters" onAction={resetFilters} />}
      </> : <Empty title="No invoices yet" detail="Create one from a shift you worked, or start a blank invoice. Nothing is emailed until you choose to send it." actionLabel="New invoice" onAction={onNew} />}
    </SectionCard>
  </>;
}

export function ReceivedInvoicePanel({ receivedInvoices, searchedReceived, visibleReceived, receivedBlocked, busy, search,
  setSearch, receivedFilter, setReceivedFilter, receivedSearch, openHistory, onPdf }: ReceivedProps) {
  return <SectionCard dense title={receivedBlocked ? 'Last loaded invoices' : 'Received invoices'}>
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
            onPdf={onPdf} />)}</Box>
        : <Empty title={search ? 'No invoices match' : 'No invoices in this group'}
            detail={search ? 'Try a different contractor, invoice number or reference.' : 'Choose another status to see more invoices.'}
            actionLabel={search ? 'Clear search' : 'Show all'}
            onAction={() => {
              if (search) { setSearch(''); receivedSearch.current?.focus(); }
              else { setReceivedFilter('all'); }
            }} />}
    </> : <Empty title="No invoices yet" detail="When a locum or contractor sends an invoice for a shift at your pharmacy, it appears here for you to check and approve." />}
  </SectionCard>;
}

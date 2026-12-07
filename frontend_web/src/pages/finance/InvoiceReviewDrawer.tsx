import { useEffect, useRef } from 'react';
import { rowTitle, rowMeta, amountSx } from './InvoiceRows';
import { financeStatus, type FinanceInvoice } from '@chemisttasker/shared-core';
import {
  Alert, Box, Button,
  Drawer,
  IconButton,
  Stack,
  Tooltip, Typography
} from '@mui/material';
import {
  ArrowUpRight,
  CheckCircle2,
  Download,
  Pencil,
  X
} from 'lucide-react';
import { Pill } from '../../components/ui/Pill';
import SectionCard from '../../components/ui/SectionCard';
import { dueText, FinanceStatusPill, InvoiceDocument } from './financeParts';
import { dollars } from './helpers';

import { receivedKey } from './invoiceFilters';

export type ReviewAction = { invoice: FinanceInvoice; kind: 'approve' | 'revise' | 'paid'; note: string; fundPaymentConfirmed?: boolean };
type Props = {
  reviewInvoice: FinanceInvoice | null; historyDocument: FinanceInvoice | null; receivedMode: boolean; busy: boolean; error: string; notice: string;
  onClose: () => void; clearError: () => void; clearNotice: () => void; clearDocument: () => void;
  copy: (label: string, value: string) => void; openRevision: (invoice: FinanceInvoice, version: number) => void; downloadRevision: (invoice: FinanceInvoice, version: number) => void;
  onPdf: (invoice: FinanceInvoice) => void; onOpenInvoice: (invoice: FinanceInvoice) => void; onReview: (action: ReviewAction) => void;
  onReminder: (invoice: FinanceInvoice) => void;
};
export default function InvoiceReviewDrawer({ reviewInvoice, historyDocument: selectedDocument, receivedMode, busy, error, notice, onClose, clearError, clearNotice, clearDocument, copy, openRevision, downloadRevision, onPdf, onOpenInvoice, onReview, onReminder }: Props) {
  const historyDocument = selectedDocument?.id === reviewInvoice?.id ? selectedDocument : null;
  const shown = historyDocument || reviewInvoice;
  const reviewKey = reviewInvoice ? receivedKey(reviewInvoice) : null;
  const historicalReview = reviewInvoice?.is_current === false;
  const archivedDocument = Boolean(historyDocument) || historicalReview;
  const paymentRecorded = Boolean(shown && receivedMode && !archivedDocument && financeStatus(shown) === 'Paid');
  const headerDue = shown && !paymentRecorded ? dueText(shown, archivedDocument) : '';
  const paper = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const historyAnchor = useRef<HTMLDivElement>(null);
  const previous = useRef<{ id: number; version: number } | null>(null);
  const shownId = shown?.id;
  const shownVersion = shown?.version;
  useEffect(() => {
    const prior = previous.current;
    previous.current = shownId == null || shownVersion == null ? null : { id: shownId, version: shownVersion };
    if (prior && prior.id === shownId && prior.version !== shownVersion) {
      paper.current?.scrollTo({ top: 0 });
      title.current?.focus({ preventScroll: true });
    }
  }, [shownId, shownVersion]);
  return (
    <Drawer anchor="right" open={Boolean(reviewInvoice)} onClose={onClose} PaperProps={{
      ref: paper, role: 'dialog', 'aria-modal': true, 'aria-labelledby': 'finance-review-title', 'data-ct-tokens': '',
      sx: { width: { xs: '100%', sm: 680 }, bgcolor: 'var(--ct-page-bg)', backgroundImage: 'none' },
    } as object}>
      {reviewInvoice && shown && <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
        <Stack direction="row" alignItems="flex-start" spacing={1.5} sx={{ px: { xs: 2, sm: 3 }, pt: 2.5, pb: 2, borderBottom: '1px solid var(--ct-border-color)', bgcolor: 'var(--ct-surface-bg)' }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography id="finance-review-title" component="h2" ref={title} tabIndex={-1} sx={{
                color: 'var(--ct-text-primary)', fontFamily: 'var(--ct-font-display)', fontWeight: 600, fontSize: 25,
                '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 4, borderRadius: 1 },
              }}>{shown.number}</Typography>
              <FinanceStatusPill invoice={shown} archived={archivedDocument} />
              {archivedDocument && <Pill outlined label={`Revision ${shown.version} · archive`} />}
            </Stack>
            <Typography sx={{ ...rowMeta, mt: 0.5, overflowWrap: 'anywhere' }}>
              {receivedMode ? `From ${shown.payload.issuer_name}` : `To ${shown.payload.customer?.name || 'customer'}`} · {' '}
              <Box component="span" sx={{ ...amountSx, fontFamily: 'inherit', fontSize: 'inherit', fontWeight: 700 }}>{dollars(shown.calculation.payable)}</Box>
              {headerDue ? ` · ${headerDue}` : ''}
            </Typography>
          </Box>
          <IconButton aria-label="Close" onClick={onClose} disabled={busy} sx={{ width: 44, height: 44 }}><X size={20} /></IconButton>
        </Stack>
        <Stack spacing={2} sx={{ px: { xs: 2, sm: 3 }, py: 2.5, flex: 1 }}>
          {error && <Alert severity="error" onClose={clearError}>{error}</Alert>}
          {notice && <Alert severity="success" onClose={clearNotice}>{notice}</Alert>}
          {!historyDocument && historicalReview && <Alert severity="info">The contractor saved a newer version but hasn't sent it yet. This is the last one they sent, so it can't be approved or changed here.</Alert>}
          {!historyDocument && receivedMode && reviewKey === 'waiting' && reviewInvoice.last_review_note ? <Alert severity="warning">You asked for changes: {reviewInvoice.last_review_note}</Alert> : null}
          {!historyDocument && !receivedMode && reviewInvoice.has_unsent_revision && <Alert severity="info">You have a newer saved version that hasn't been sent. The pharmacy only sees sent versions.</Alert>}
          {historyDocument && <Alert severity="info">Revision {historyDocument.version} is read-only. {historicalReview ? 'Only sent revisions are visible here.' : 'Review the current invoice to take action.'}</Alert>}
          {!historyDocument && reviewInvoice.revisions?.length ? <Button type="button" startIcon={<ArrowUpRight size={15} />}
            onClick={() => {
              historyAnchor.current?.focus({ preventScroll: true });
              historyAnchor.current?.scrollIntoView({ block: 'start' });
            }}
            sx={{ alignSelf: 'flex-start', minHeight: 44 }}>
            Go to revision history
          </Button> : null}
          <InvoiceDocument invoice={shown} archived={archivedDocument} paymentRecorded={paymentRecorded} onCopy={copy} />
          <Box role="region" aria-label="Invoice revision history" tabIndex={-1} ref={historyAnchor}
            sx={{ '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 3, borderRadius: 2 } }}>
            <SectionCard dense title="History">
              {reviewInvoice.revisions?.length ? <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {reviewInvoice.revisions.map(revision => <Stack component="li" key={revision.version} direction="row" alignItems="center" spacing={1} sx={{ py: 1.25, borderTop: '1px solid var(--ct-border-color)', '&:first-of-type': { borderTop: 'none' } }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ ...rowTitle, fontSize: 14 }}>Revision {revision.version}{historyDocument?.version === revision.version ? ' · showing' : ''}</Typography>
                    <Typography sx={{ ...rowMeta, fontSize: 12.5 }}>{[revision.invoice_status.replaceAll('_', ' ').replace(/^\w/, c => c.toUpperCase()), new Date(revision.created_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }), dollars(revision.calculation.payable)].join(' · ')}</Typography>
                  </Box>
                  <Button aria-label={`View revision ${revision.version}`} disabled={busy || historyDocument?.version === revision.version} sx={{ minHeight: 44 }} onClick={() => openRevision(reviewInvoice, revision.version)}>View</Button>
                  <Tooltip title="Download this revision"><IconButton aria-label={`Download revision ${revision.version} PDF`} disabled={busy} onClick={() => downloadRevision(reviewInvoice, revision.version)} sx={{ width: 44, height: 44 }}><Download size={17} /></IconButton></Tooltip>
                </Stack>)}
              </Box> : <Typography sx={rowMeta}>No earlier revisions.</Typography>}
            </SectionCard>
          </Box>
        </Stack>
        <Stack direction="row" gap={1} flexWrap="wrap" justifyContent="flex-end" sx={{
          position: 'sticky', zIndex: 1, bottom: 0, px: { xs: 2, sm: 3 }, py: 1.25,
          pb: 'max(10px, env(safe-area-inset-bottom))', borderTop: '1px solid var(--ct-border-color)', bgcolor: 'var(--ct-surface-bg)',
          '& > .MuiButton-root': { flex: { xs: '1 1 135px', sm: '0 1 auto' } },
        }}>
          {historyDocument ? <>
            <Button variant="outlined" startIcon={<Download size={15} />} disabled={busy} onClick={() => downloadRevision(historyDocument, historyDocument.version)} sx={{ minHeight: 44 }}>Download this revision</Button>
            <Button variant="contained" disabled={busy} onClick={clearDocument} sx={{ minHeight: 44 }}>{historicalReview ? 'Show last sent revision' : 'Show current invoice'}</Button>
          </> : receivedMode ? <>
            <Button variant="outlined" disabled={busy || historicalReview || reviewInvoice.status === 'paid'} onClick={() => onReview({ invoice: reviewInvoice, kind: 'paid', note: '' })} sx={{ minHeight: 44 }}>Mark as paid</Button>
            <Button variant="outlined" color="warning" disabled={busy || historicalReview} onClick={() => onReview({ invoice: reviewInvoice, kind: 'revise', note: '' })} sx={{ minHeight: 44 }}>Ask for changes</Button>
            <Tooltip title={reviewInvoice.status === 'paid' ? 'Already paid' : reviewKey === 'approved' ? 'Already approved' : ''}><Box component="span" sx={{ display: 'flex', flex: { xs: '1 1 100%', sm: '0 1 auto' } }}>
              <Button fullWidth variant="contained" startIcon={<CheckCircle2 size={16} />} disabled={busy || historicalReview || reviewKey === 'approved' || reviewInvoice.status === 'paid'} onClick={() => onReview({ invoice: reviewInvoice, kind: 'approve', note: '' })} sx={{ minHeight: 44 }}>Approve for payment</Button>
            </Box></Tooltip>
          </> : <>
            <Button variant="outlined" disabled={busy || reviewInvoice.status !== 'sent' || Number(reviewInvoice.balance) <= 0 || reviewInvoice.voided} onClick={() => onReminder(reviewInvoice)} sx={{ minHeight: 44 }}>Send reminder</Button>
            <Button variant="outlined" startIcon={<Download size={15} />} disabled={busy} onClick={() => onPdf(reviewInvoice)} sx={{ minHeight: 44 }}>Download PDF</Button>
            {reviewInvoice.kind === 'invoice' && <Button variant="contained" startIcon={<Pencil size={15} />} onClick={() => onOpenInvoice(reviewInvoice)} sx={{ minHeight: 44 }}>Open invoice</Button>}
          </>}
        </Stack>
      </Box>}
    </Drawer>

  );
}

import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import type { RefObject } from 'react';
import type { useFinanceData } from './useFinanceData';

export type IssuedLinkFeedback = { key: string; kind: 'invalid' | 'unavailable' | 'retry' | 'checking' };
type Props = {
  issuedFeedback: IssuedLinkFeedback | null; receivedFailure: ReturnType<typeof useFinanceData>['receivedFailure'];
  receivedFeedback: RefObject<HTMLElement | null>; busy: boolean; exitLabel: string;
  closeInvoiceLink: () => void; onRetryLink: () => void; reloadReceived: (trigger: HTMLElement) => void;
};

export function InvoiceReadFeedback({ issuedFeedback, receivedFailure, receivedFeedback,
  busy, exitLabel, closeInvoiceLink, onRetryLink, reloadReceived }: Props) {
  return <>
    {issuedFeedback && <Box component="section" aria-label="Invoice link">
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
                onClick={onRetryLink}>
                Try again
              </Button>}
            <Button variant="outlined" sx={{ minHeight: 44 }} onClick={closeInvoiceLink}>{exitLabel}</Button>
          </Stack>
        </Stack>
      </Alert>
    </Box>}

    {receivedFailure && <Box component="section" ref={receivedFeedback} tabIndex={-1} aria-label="Received invoice update">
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

  </>;
}

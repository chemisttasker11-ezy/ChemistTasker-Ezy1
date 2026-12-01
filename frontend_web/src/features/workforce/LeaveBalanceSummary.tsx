import { useState } from 'react';
import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import {
  leaveBalanceAccountLines,
  leaveBalanceApprovalBlocked,
  leaveBalanceEstimateMessage,
  leaveBalanceQuantity,
  type WorkforceLeaveBalanceAccount,
  type WorkforceLeaveBalanceEstimate,
} from '@chemisttasker/shared-core';

const recordedTime = (value: string | null) => value
  ? new Date(value).toLocaleString(undefined, { timeZoneName: 'short' })
  : 'Not recorded';

function BalanceAccount({ account, manager }: { account: WorkforceLeaveBalanceAccount; manager: boolean }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  return <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
    <Stack spacing={0.5}>
      <Typography fontWeight={700}>
        {manager ? `${account.worker_name || `Worker #${account.worker_id ?? account.membership_id}`} · ` : ''}
        {account.pharmacy_name || `Pharmacy #${account.pharmacy_id}`} · {account.account_code}
      </Typography>
      {leaveBalanceAccountLines(account).map(line => <Typography key={line} variant="body2">{line}</Typography>)}
      <Typography variant="caption" color="text.secondary">As of: {recordedTime(account.as_of)}</Typography>
      {account.history?.length ? <>
        <Button size="small" sx={{ alignSelf: 'flex-start' }} aria-expanded={historyOpen} onClick={() => setHistoryOpen(value => !value)}>
          {historyOpen ? 'Hide balance history' : 'Show balance history'}
        </Button>
        {historyOpen && <Stack spacing={1}>
          {account.history.map(entry => <Box key={entry.id}>
            <Typography variant="body2">{entry.kind.replaceAll('_', ' ')} · {leaveBalanceQuantity(entry.quantity, account.unit)}</Typography>
            <Typography variant="caption" display="block">Effective: {recordedTime(entry.effective_at)} · Recorded: {recordedTime(entry.recorded_at)}</Typography>
            <Typography variant="caption" color="text.secondary">Source: {entry.source_type} · {entry.source_key}{entry.leave_id != null ? ` · Leave #${entry.leave_id}` : ''}{entry.reverses_id != null ? ` · Reverses entry #${entry.reverses_id}` : ''}</Typography>
          </Box>)}
        </Stack>}
      </> : null}
    </Stack>
  </Paper>;
}

export function LeaveBalanceAccounts({ accounts, loading, disabled, manager = false, onRefresh }: {
  accounts: WorkforceLeaveBalanceAccount[];
  loading: boolean;
  disabled?: boolean;
  manager?: boolean;
  onRefresh: () => void;
}) {
  return <Stack spacing={1}>
    <Stack direction="row" justifyContent="space-between" alignItems="center">
      <Typography variant="h6">Leave balances</Typography>
      <Button disabled={loading || disabled} onClick={onRefresh} aria-label="Refresh leave balances">Refresh</Button>
    </Stack>
    {loading ? <Typography role="status">Loading leave balances…</Typography> : accounts.length
      ? accounts.map(account => <BalanceAccount key={`${account.pharmacy_id}:${account.membership_id}:${account.account_code}`} account={account} manager={manager} />)
      : <Alert severity="info">An authoritative leave balance is not available yet. An unavailable balance does not mean zero entitlement.</Alert>}
  </Stack>;
}

export function LeaveBalanceEstimate({ value, approval = false, stale = false, disabled, onRefresh }: {
  value?: WorkforceLeaveBalanceEstimate;
  approval?: boolean;
  stale?: boolean;
  disabled?: boolean;
  onRefresh?: () => void;
}) {
  const blocked = approval && (stale || leaveBalanceApprovalBlocked(value));
  return <Stack spacing={0.5} sx={{ mt: 1 }}>
    <Typography variant="body2" fontWeight={700}>Requested amount: {value?.requested_quantity != null ? leaveBalanceQuantity(value.requested_quantity, value.unit) : 'Not available'}</Typography>
    <Typography variant="body2">{stale ? 'This balance estimate may have changed. Refresh and review the current request before approval.' : leaveBalanceEstimateMessage(value)}</Typography>
    {value?.account && <>
      {leaveBalanceAccountLines(value.account).map(line => <Typography key={line} variant="body2">{line}</Typography>)}
      <Typography variant="caption" color="text.secondary">As of: {recordedTime(value.account.as_of)}</Typography>
    </>}
    {blocked && <Alert severity="warning" action={onRefresh ? <Button disabled={disabled} onClick={onRefresh}>Refresh</Button> : undefined}>
      Approval is unavailable until the balance and required evidence are ready. Refresh after the record has been reviewed.
    </Alert>}
  </Stack>;
}

import { useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import {
  leaveBalanceAccountLines,
  leaveBalanceApprovalBlocked,
  leaveBalanceEstimateMessage,
  leaveBalanceQuantity,
  type WorkforceLeaveBalanceAccount,
  type WorkforceLeaveBalanceEstimate,
} from '@chemisttasker/shared-core';
import { InfoNote, Section } from '@/features/parity/ParityUI';

const recordedTime = (value: string | null) => value
  ? new Date(value).toLocaleString(undefined, { timeZoneName: 'short' })
  : 'Not recorded';

function BalanceAccount({ account, manager }: { account: WorkforceLeaveBalanceAccount; manager: boolean }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  return <View style={{ gap: 4 }}>
    <Text variant="titleSmall">
      {manager ? `${account.worker_name || `Worker #${account.worker_id ?? account.membership_id}`} · ` : ''}
      {account.pharmacy_name || `Pharmacy #${account.pharmacy_id}`} · {account.account_code}
    </Text>
    {leaveBalanceAccountLines(account).map(line => <Text key={line} variant="bodySmall">{line}</Text>)}
    <Text variant="bodySmall">As of: {recordedTime(account.as_of)}</Text>
    {account.history?.length ? <>
      <Button compact style={{ alignSelf: 'flex-start' }} accessibilityState={{ expanded: historyOpen }} onPress={() => setHistoryOpen(value => !value)}>
        {historyOpen ? 'Hide balance history' : 'Show balance history'}
      </Button>
      {historyOpen && <View style={{ gap: 8 }}>
        {account.history.map(entry => <View key={entry.id} style={{ gap: 2 }}>
          <Text variant="bodySmall">{entry.kind.replaceAll('_', ' ')} · {leaveBalanceQuantity(entry.quantity, account.unit)}</Text>
          <Text variant="bodySmall">Effective: {recordedTime(entry.effective_at)} · Recorded: {recordedTime(entry.recorded_at)}</Text>
          <Text variant="bodySmall">Source: {entry.source_type} · {entry.source_key}{entry.leave_id != null ? ` · Leave #${entry.leave_id}` : ''}{entry.reverses_id != null ? ` · Reverses entry #${entry.reverses_id}` : ''}</Text>
        </View>)}
      </View>}
    </> : null}
  </View>;
}

export function LeaveBalanceAccounts({ accounts, loading, disabled, manager = false, onRefresh }: {
  accounts: WorkforceLeaveBalanceAccount[];
  loading: boolean;
  disabled?: boolean;
  manager?: boolean;
  onRefresh: () => void;
}) {
  return <Section title="Leave balances">
    <Button compact disabled={loading || disabled} onPress={onRefresh} accessibilityLabel="Refresh leave balances" style={{ alignSelf: 'flex-start' }}>Refresh</Button>
    {loading ? <Text accessibilityRole="progressbar">Loading leave balances…</Text> : accounts.length
      ? accounts.map(account => <BalanceAccount key={`${account.pharmacy_id}:${account.membership_id}:${account.account_code}`} account={account} manager={manager} />)
      : <InfoNote title="Balance unavailable">An authoritative leave balance is not available yet. An unavailable balance does not mean zero entitlement.</InfoNote>}
  </Section>;
}

export function LeaveBalanceEstimate({ value, approval = false, stale = false, disabled, onRefresh }: {
  value?: WorkforceLeaveBalanceEstimate;
  approval?: boolean;
  stale?: boolean;
  disabled?: boolean;
  onRefresh?: () => void;
}) {
  const blocked = approval && (stale || leaveBalanceApprovalBlocked(value));
  return <View style={{ gap: 4, marginVertical: 6 }}>
    <Text variant="bodySmall" style={{ fontWeight: '700' }}>Requested amount: {value?.requested_quantity != null ? leaveBalanceQuantity(value.requested_quantity, value.unit) : 'Not available'}</Text>
    <Text variant="bodySmall">{stale ? 'This balance estimate may have changed. Refresh and review the current request before approval.' : leaveBalanceEstimateMessage(value)}</Text>
    {value?.account && <>
      {leaveBalanceAccountLines(value.account).map(line => <Text key={line} variant="bodySmall">{line}</Text>)}
      <Text variant="bodySmall">As of: {recordedTime(value.account.as_of)}</Text>
    </>}
    {blocked && <InfoNote title="Balance review required">
      Approval is unavailable until the balance and required evidence are ready. Refresh after the record has been reviewed.
    </InfoNote>}
    {blocked && onRefresh ? <Button compact disabled={disabled} style={{ alignSelf: 'flex-start' }} onPress={onRefresh}>Refresh</Button> : null}
  </View>;
}

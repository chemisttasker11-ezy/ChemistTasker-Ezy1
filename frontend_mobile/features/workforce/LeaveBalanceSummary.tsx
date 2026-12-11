import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import {
  leaveBalanceAccountLines,
  leaveBalanceApprovalBlocked,
  leaveBalanceEstimateMessage,
  leaveBalanceQuantity,
  leaveBalanceProjectionLines,
  leaveAdministrationError,
  workforce,
  type WorkforceLeaveBalanceAccount,
  type WorkforceLeaveBalanceEstimate,
} from '@chemisttasker/shared-core';
import { InfoNote, Section } from '@/features/parity/ParityUI';
import { touch } from '@/constants/tokens';

const recordedTime = (value: string | null) => value
  ? new Date(value).toLocaleString('en-AU', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
  })
  : 'Not recorded';

const entryKind = (kind: string) => kind.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());

function BalanceAccount({ account, manager }: { account: WorkforceLeaveBalanceAccount; manager: boolean }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState(account);
  const [loading, setLoading] = useState(false), [error, setError] = useState('');
  const alive = useRef(true), generation = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current += 1; }; }, []);
  useEffect(() => { generation.current += 1; setHistory(account); setHistoryOpen(false); setError(''); setLoading(false); }, [account.account_id, account.revision]);
  const loadHistory = async (before?: number) => {
    if (loading || !account.account_id) return;
    const current = ++generation.current; setLoading(true); setError('');
    try {
      const result = await workforce.getLeaveBalanceHistory(account.account_id, before);
      if (result.account_id !== account.account_id || result.membership_id !== account.membership_id
        || result.pharmacy_id !== account.pharmacy_id) throw new Error('The history response does not match this leave account.');
      if (alive.current && current === generation.current) setHistory(previous => ({ ...result, history: before ? [...(result.history ?? []), ...(previous.history ?? [])] : result.history }));
    } catch (failure) { if (alive.current && current === generation.current) setError(leaveAdministrationError(failure)); }
    finally { if (alive.current && current === generation.current) setLoading(false); }
  };
  return <View style={{ gap: 4 }}>
    <Text variant="titleSmall">
      {manager ? `${account.worker_name || `Worker #${account.worker_id ?? account.membership_id}`} · ` : ''}
      {account.pharmacy_name || `Pharmacy #${account.pharmacy_id}`} · {account.account_code}
    </Text>
    {leaveBalanceAccountLines(account).map(line => <Text key={line} variant="bodySmall">{line}</Text>)}
    <Text variant="bodySmall">As of: {recordedTime(account.as_of)}</Text>
    {account.account_id && (history.history === undefined || history.history.length > 0) ? <>
      <Button compact disabled={loading} style={{ alignSelf: 'flex-start' }} accessibilityState={{ expanded: historyOpen }} onPress={() => { setHistoryOpen(value => !value); if (!historyOpen && !history.history) void loadHistory(); }}>
        {historyOpen ? 'Hide balance history' : 'Show balance history'}
      </Button>
      {historyOpen && <View style={{ gap: 8 }}>
        {(history.history ?? []).map(entry => <View key={entry.id} style={{ gap: 2 }}>
          <Text variant="bodySmall">#{entry.id} · {entryKind(entry.kind)} · {leaveBalanceQuantity(entry.quantity, account.unit)}</Text>
          <Text variant="bodySmall">Effective: {recordedTime(entry.effective_at)} · Recorded: {recordedTime(entry.recorded_at)}</Text>
          <Text variant="bodySmall">Source: {entryKind(entry.source_type)} · {entry.source_key}{entry.leave_id != null ? ` · Leave #${entry.leave_id}` : ''}{entry.reverses_id != null ? ` · Reverses entry #${entry.reverses_id}` : ''}</Text>
        </View>)}
        {loading && <Text accessibilityRole="progressbar">Loading recorded history…</Text>}
        {error && <InfoNote title="History unavailable" tone="warning">{error}<Button disabled={loading} onPress={() => void loadHistory()}>Retry history</Button></InfoNote>}
        {history.history_has_more && history.history_before && <Button disabled={loading} onPress={() => void loadHistory(history.history_before!)}>Load earlier entries</Button>}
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
    <Button mode="outlined" icon="refresh" disabled={loading || disabled} onPress={onRefresh} accessibilityLabel="Refresh leave balances" style={{ alignSelf: 'flex-start' }} contentStyle={{ minHeight: touch.min }}>Refresh</Button>
    {loading ? <Text accessibilityRole="progressbar">Loading leave balances…</Text> : accounts.length
      ? accounts.map(account => <BalanceAccount key={`${account.pharmacy_id}:${account.membership_id}:${account.account_code}`} account={account} manager={manager} />)
      : <InfoNote title="Balance unavailable">Your leave balance isn't available yet. That doesn't mean you have no leave.</InfoNote>}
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
    {leaveBalanceProjectionLines(value).map(line => <Text key={line} variant="bodySmall">{line}</Text>)}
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

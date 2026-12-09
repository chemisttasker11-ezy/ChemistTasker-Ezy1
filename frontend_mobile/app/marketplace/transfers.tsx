import React, {useCallback, useRef, useState} from 'react';
import {Button} from 'react-native-paper';
import {useFocusEffect} from 'expo-router';
import type {MarketplaceInternalTransfer, MarketplaceInternalTransferAction} from '@chemisttasker/shared-core';
import {useAuth} from '@/context/AuthContext';
import {chemistTaskerApi} from '@/config/api';
import {getSessionGeneration} from '@/utils/authSession';
import {ActionButtons, DataRow, EmptyState, ParityPage, Section} from '@/features/parity/ParityUI';
import {idempotencyKey, replaceUnderscore} from '@/features/parity/utils';

const api = chemistTaskerApi.marketplace;
const labels: Record<MarketplaceInternalTransferAction, string> = {
  authorise: 'Approve receiving', decline: 'Decline transfer', dispatch: 'Confirm dispatched',
  receive: 'Confirm received', cancel: 'Cancel proposal',
};

export default function InternalTransfersScreen() {
  const {user} = useAuth();
  if (!user?.id) return null;
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  return <TransferInbox key={`${user.id}:${getSessionGeneration()}:${authority}`} />;
}

function TransferInbox() {
  const [rows, setRows] = useState<MarketplaceInternalTransfer[]>([]), [page, setPage] = useState(1);
  const [next, setNext] = useState(false), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const generation = useRef(0), focused = useRef(false), sending = useRef(false), session = useRef(getSessionGeneration()).current;
  const load = useCallback(async () => {
    const request = ++generation.current;
    const current = () => focused.current && request === generation.current && session === getSessionGeneration();
    if (!current()) return;
    setRows([]); setNext(false); setLoading(true); setError('');
    try {
      const result = await api.listInternalTransfers(page);
      if (current()) {setRows(result.results); setNext(Boolean(result.next));}
    } catch {if (current()) setError('This page of transfers didn’t load.');}
    finally {if (current()) setLoading(false);}
  }, [page, session]);
  useFocusEffect(useCallback(() => {
    focused.current = true; void load();
    return () => {focused.current = false; generation.current++; setRows([]);};
  }, [load]));
  const act = async (row: MarketplaceInternalTransfer, action: MarketplaceInternalTransferAction) => {
    if (sending.current || !focused.current || session !== getSessionGeneration()) return;
    const request = generation.current;
    sending.current = true; setBusy(true); setError('');
    try {
      await api.actOnInternalTransfer(row.id, action, row.version, idempotencyKey());
      if (focused.current && request === generation.current && session === getSessionGeneration()) await load();
    } catch {
      if (focused.current && request === generation.current && session === getSessionGeneration()) {setRows([]); setError('The transfer changed or your access is no longer available. Refresh before continuing.');}
    } finally {sending.current = false; if (focused.current && session === getSessionGeneration()) setBusy(false);}
  };
  return <ParityPage title="Internal transfers" subtitle="The receiving manager decides whether to accept goods. The source owner confirms dispatch." loading={loading} error={error} onRetry={load}>
    {!error ? <Button disabled={loading || busy} onPress={() => void load()}>Refresh</Button> : null}
    {!loading && !error && rows.length === 0 ? <EmptyState title="No transfers" body="No transfers are available in your current pharmacy scope."/> : null}
    {rows.map(row => <Section key={row.id} title={row.listing_title} description={`${row.source_pharmacy.label} → ${row.destination_pharmacy.label}`}>
      <DataRow title="State" status={replaceUnderscore(row.state)} subtitle={typeof row.transport_terms.instructions === 'string' ? row.transport_terms.instructions : undefined}/>
      <ActionButtons>{row.allowed_actions.map(action => <Button key={action} disabled={busy || loading} mode="outlined" onPress={() => void act(row, action)}>{labels[action]}</Button>)}</ActionButtons>
    </Section>)}
    <ActionButtons><Button disabled={page === 1 || loading || busy} onPress={() => setPage(value => value - 1)}>Previous</Button><Button disabled={!next || Boolean(error) || loading || busy} onPress={() => setPage(value => value + 1)}>Next</Button></ActionButtons>
  </ParityPage>;
}

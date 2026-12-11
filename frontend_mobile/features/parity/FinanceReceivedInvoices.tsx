import { ReceiptText } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { finance, financeStatus, type FinanceInvoice } from '@chemisttasker/shared-core';
import { ContentState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { DataRow, EmptyState, ParityPage, Section } from './ParityUI';
import { money } from './utils';

const title = 'Received invoices';
const subtitle = 'Review invoices sent to your pharmacy, ask for changes and record payments.';

type ReadState =
  | { kind: 'loading' | 'denied' }
  | { kind: 'ready' | 'refreshing' | 'error'; invoices: FinanceInvoice[] };

export default function FinanceReceivedInvoices() {
  const { user, identityGeneration, isLoading } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);

  if (isLoading || (user && identityGeneration !== generation)) {
    return <ParityPage title={title} subtitle={subtitle} loading>{null}</ParityPage>;
  }
  if (!user || String(user.role).toUpperCase() === 'EXPLORER') return null;

  return <ReceivedInvoices key={`${user.id}:${user.role}:${generation}`} generation={generation} />;
}

function ReceivedInvoices({ generation }: { generation: number }) {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const reflow = width < 360 || fontScale > 1.2;
  const sequence = useRef(0);
  const pending = useRef(false);
  const canOpenInvoice = useRef(false);
  const lastLoaded = useRef<FinanceInvoice[]>([]);
  const [state, setState] = useState<ReadState>({ kind: 'loading' });

  const load = useCallback(async () => {
    if (getSessionGeneration() !== generation || pending.current) return;
    pending.current = true;
    canOpenInvoice.current = false;
    const request = ++sequence.current;
    const current = () => sequence.current === request && getSessionGeneration() === generation;
    const previous = lastLoaded.current;
    setState(previous.length ? { kind: 'refreshing', invoices: previous } : { kind: 'loading' });
    try {
      const invoices = await finance.receivedInvoices();
      if (!current()) return;
      lastLoaded.current = invoices;
      canOpenInvoice.current = true;
      setState({ kind: 'ready', invoices });
    } catch (error) {
      if (!current()) return;
      const status = (error as { status?: number; response?: { status?: number } } | null)?.status
        ?? (error as { response?: { status?: number } } | null)?.response?.status;
      if (status === 401 || status === 403) {
        lastLoaded.current = [];
        setState({ kind: 'denied' });
      } else {
        setState({ kind: 'error', invoices: previous });
      }
    } finally {
      if (current()) pending.current = false;
    }
  }, [generation]);

  useEffect(() => {
    void load();
    return () => {
      sequence.current += 1;
      pending.current = false;
      canOpenInvoice.current = false;
    };
  }, [load]);

  const openFinance = () => router.replace('/finance' as any);
  const invoices = 'invoices' in state ? state.invoices : [];
  const currentInvoices = state.kind === 'ready';
  const refresh = state.kind === 'ready' || state.kind === 'refreshing';

  return <ParityPage title={title} subtitle={subtitle} loading={state.kind === 'loading'}
    onRefresh={refresh ? () => void load() : undefined} refreshing={state.kind === 'refreshing'}>
    {state.kind === 'denied' ? <ContentState kind="forbidden" compact
      title="Received invoices aren’t available here"
      description="Your current account doesn’t have access to these invoices. If you think this is a mistake, contact the pharmacy’s owner or admin."
      actionLabel="Open Finance" onAction={openFinance} /> : null}
    {state.kind === 'error' ? <ContentState kind="error" compact
      title={invoices.length ? 'Invoices couldn’t refresh' : 'Invoices couldn’t load'}
      description={invoices.length ? 'Showing the last loaded invoices. Reload to open an invoice.' : 'Try loading your received invoices again.'}
      actionLabel="Reload invoices" onAction={() => void load()} /> : null}
    {state.kind === 'refreshing' ? <ContentState kind="loading" title="Checking for updates…" compact /> : null}
    {invoices.length ? <Section title="Invoices">{invoices.map(invoice =>
      <DataRow key={invoice.id} title={invoice.number}
        subtitle={`${invoice.payload.issuer_name} · revision ${invoice.version} · payable ${money(invoice.calculation.payable)}`}
        status={financeStatus(invoice)} wrapText={reflow} statusBelow={reflow}
        onPress={currentInvoices ? () => {
          if (canOpenInvoice.current && lastLoaded.current.includes(invoice) && getSessionGeneration() === generation) {
            router.push(`/finance/received/${invoice.id}` as any);
          }
        } : undefined} />
    )}</Section> : null}
    {currentInvoices && !invoices.length ? <Section title="Invoices">
      <EmptyState icon={<ReceiptText />} title="No received invoices" body="Invoices appear here after pharmacists send them."
        actionLabel="Open Finance" onAction={openFinance} />
    </Section> : null}
  </ParityPage>;
}

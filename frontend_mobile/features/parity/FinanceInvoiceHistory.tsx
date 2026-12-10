import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from 'react-native-paper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { finance, financeStatus, type FinanceInvoice } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { EmptyState, ParityPage, Section } from './ParityUI';
import { toneColors } from '@/components/ui/tone';
import { colors, font, radius, space } from '@/constants/tokens';
import { statusToneFor } from './statusTone';
import { dateLabel, money, replaceUnderscore } from './utils';

type ReadState =
  | { kind: 'loading' | 'error' | 'missing' }
  | { kind: 'ready'; invoice: FinanceInvoice };

const subtitle = 'See recent versions of your invoice.';
const displayAmount = (value: string | number | null | undefined) =>
  value == null || value === '' || !Number.isFinite(Number(value)) ? 'Amount unavailable' : money(value);
const statusLabel = (value: string | undefined) => {
  const words = replaceUnderscore(value).toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Status unavailable';
};

export default function FinanceInvoiceHistory() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user, identityGeneration, isLoading } = useAuth();
  const session = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const router = useRouter();
  const numericId = typeof id === 'string' && /^[1-9]\d*$/.test(id) ? Number(id) : NaN;

  if (isLoading || (user && identityGeneration !== session)) {
    return <ParityPage title="Invoice history" subtitle={subtitle} loading>{null}</ParityPage>;
  }
  if (!user || String(user.role).toUpperCase() === 'EXPLORER') return null;
  if (!Number.isSafeInteger(numericId)) {
    return <ParityPage title="Invoice history" subtitle={subtitle}>
      <EmptyState title="This invoice link isn’t valid" body="Open Finance to find your invoice."
        actionLabel="Open Finance" onAction={() => router.replace('/finance' as any)} />
    </ParityPage>;
  }
  return <ScopedHistory key={`${user.id}:${numericId}:${session}`} id={numericId} session={session} />;
}

function ScopedHistory({ id, session }: { id: number; session: number }) {
  const router = useRouter();
  const request = useRef(0);
  const [state, setState] = useState<ReadState>({ kind: 'loading' });
  const openFinance = () => router.replace('/finance' as any);

  const load = useCallback(async () => {
    if (getSessionGeneration() !== session) return;
    const attempt = ++request.current;
    const isCurrent = () => request.current === attempt && getSessionGeneration() === session;
    setState({ kind: 'loading' });
    try {
      // Use the owned invoice endpoint, not a bulk list or a received-invoice fallback.
      const invoice = await finance.invoice(id);
      if (!isCurrent()) return;
      setState(invoice?.id === id && Array.isArray(invoice.revisions)
        ? { kind: 'ready', invoice } : { kind: 'error' });
    } catch (error) {
      if (!isCurrent()) return;
      const status = (error as { response?: { status?: number }; status?: number } | null)?.response?.status
        ?? (error as { status?: number } | null)?.status;
      setState({ kind: status === 401 || status === 403 || status === 404 ? 'missing' : 'error' });
    }
  }, [id, session]);

  useEffect(() => {
    void load();
    return () => { request.current += 1; };
  }, [load]);

  const invoice = state.kind === 'ready' ? state.invoice : null;
  const revisions = invoice?.revisions ?? [];
  return <ParityPage title="Invoice history" subtitle={subtitle} loading={state.kind === 'loading'}
    error={state.kind === 'error' ? 'We couldn’t check this invoice right now.' : ''}
    onRetry={state.kind === 'error' ? () => void load() : undefined}>
    {state.kind === 'error' ? <Button mode="outlined" contentStyle={{ minHeight: 44 }} onPress={openFinance}>Open Finance</Button> : null}
    {state.kind === 'missing' ? <EmptyState title="Invoice unavailable" body="This invoice isn’t available in your current account."
      actionLabel="Open Finance" onAction={openFinance} /> : null}
    {invoice ? <Section title={invoice.number}>
      {revisions.length ? revisions.map(version => <RevisionRow key={version.version}
        version={version.version} current={version.version === invoice.version}
        date={version.created_at} amount={version.calculation?.payable}
        status={statusLabel(version.review_status && version.review_status !== 'NONE' ? version.review_status : version.invoice_status)} />)
        : <RevisionRow version={invoice.version} current amount={invoice.calculation.payable} status={financeStatus(invoice)} />}
    </Section> : null}
  </ParityPage>;
}

function RevisionRow({ version, current, date, amount, status }: {
  version: number; current: boolean; date?: string; amount?: string; status: string;
}) {
  const { bg, fg } = toneColors(statusToneFor(status));
  return <View style={styles.revision}>
    <Text style={styles.version}>{`Version ${version}${current ? ' · Current' : ''}`}</Text>
    <Text style={[styles.status, { color: fg, backgroundColor: bg }]}>{status}</Text>
    {date ? <Text style={styles.detail}>{dateLabel(date)}</Text> : null}
    <Text style={styles.detail}>{displayAmount(amount)}</Text>
  </View>;
}

const styles = StyleSheet.create({
  revision: { padding: space.md, gap: space.xs, backgroundColor: colors.subtleBg, borderRadius: radius.nested },
  version: { fontFamily: font.inter.semiBold, color: colors.textPrimary, fontSize: 16 },
  detail: { fontFamily: font.inter.regular, color: colors.textSecondary, fontSize: 14 },
  status: { alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: space.sm, paddingVertical: space.xs,
    borderRadius: radius.control, fontFamily: font.inter.semiBold, fontSize: 13 },
});

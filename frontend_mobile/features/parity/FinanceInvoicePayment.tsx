import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Checkbox, Text } from 'react-native-paper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { finance, financeStatus, financeToday, type FinanceInvoice } from '@chemisttasker/shared-core';
import { colors, radius, space, touch } from '@/constants/tokens';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { EmptyState, Field, InfoNote, ParityPage, Section } from './ParityUI';
import { dateFromIso, idempotencyKey, money } from './utils';
import {
  canRecordInvoicePayment, confirmsInvoicePayment, isOwnedPaymentInvoice, ownedInvoicePaymentId,
  paymentAccessUnavailable, paymentCents, paymentHttpStatus, type InvoicePaymentInput,
} from './invoicePaymentPolicy';

type Read = { kind: 'loading' | 'unavailable' | 'error' } | { kind: 'ready'; invoice: FinanceInvoice };
type Outcome = 'draft' | 'saving' | 'unconfirmed' | 'recorded';
const title = 'Record payment';
const subtitle = 'Log a payment already made. This does not move money.';
const maxPaymentCents = 9_999_999_999;

export default function FinanceInvoicePayment() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user, identityGeneration, isLoading } = useAuth();
  const session = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const router = useRouter();
  const invoiceId = ownedInvoicePaymentId(id);
  if (isLoading || (user && identityGeneration !== session)) {
    return <ParityPage title={title} subtitle={subtitle} loading>{null}</ParityPage>;
  }
  if (!user || String(user.role).toUpperCase() === 'EXPLORER') return null;
  if (invoiceId == null) {
    return <ParityPage title={title} subtitle={subtitle}>
      <EmptyState title="This invoice link isn’t valid" body="Find the invoice in Finance."
        actionLabel="Open Finance" onAction={() => router.replace('/finance' as any)} />
    </ParityPage>;
  }
  return <ScopedPayment key={`${user.id}:${invoiceId}:${session}`} id={invoiceId} session={session} />;
}

function ScopedPayment({ id, session }: { id: number; session: number }) {
  const router = useRouter();
  const readAttempt = useRef(0);
  const active = useRef(false);
  const writing = useRef(false);
  const blocked = useRef(false);
  const initialised = useRef(false);
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  const [outcome, setOutcome] = useState<Outcome>('draft');
  const [checking, setChecking] = useState(false);
  const [checkIssue, setCheckIssue] = useState('');
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState<InvoicePaymentInput | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(financeToday());
  const [reference, setReference] = useState('');
  const [fundConfirmed, setFundConfirmed] = useState(false);

  const isActive = useCallback(() => active.current && getSessionGeneration() === session, [session]);
  const load = useCallback(async (keepVisible = false) => {
    if (!isActive()) return;
    const attempt = ++readAttempt.current;
    const isCurrent = () => isActive() && readAttempt.current === attempt;
    setCheckIssue('');
    if (keepVisible) setChecking(true);
    else setRead({ kind: 'loading' });
    try {
      // Never fetch the list or fall back to received invoices for this owned record.
      const invoice = await finance.invoice(id);
      if (!isCurrent()) return;
      if (!isOwnedPaymentInvoice(invoice, id)) throw new Error();
      setRead({ kind: 'ready', invoice });
      if (!initialised.current) {
        initialised.current = true;
        setAmount(invoice.balance);
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (paymentAccessUnavailable(paymentHttpStatus(error))) {
        // Do not retain payment rows when the account no longer has access.
        setRead({ kind: 'unavailable' });
      } else if (keepVisible) {
        setCheckIssue('Couldn’t refresh the recorded payments. The last checked amounts are shown below.');
      } else {
        setRead({ kind: 'error' });
      }
    } finally {
      if (isCurrent()) setChecking(false);
    }
  }, [id, isActive]);

  useEffect(() => {
    active.current = true;
    void load();
    return () => { active.current = false; readAttempt.current += 1; };
  }, [load]);

  const openFinance = () => { if (isActive() && !writing.current) router.replace('/finance' as any); };
  const invoice = read.kind === 'ready' ? read.invoice : null;
  const cents = paymentCents(amount.trim());
  const dateOkay = !!dateFromIso(date) && date <= financeToday()
    && (!invoice?.payload?.invoice_date || date >= invoice.payload.invoice_date);
  const amountOkay = cents != null && cents > 0 && cents <= maxPaymentCents
    && cents <= (paymentCents(invoice?.balance) ?? 0);
  const canSave = !!invoice && canRecordInvoicePayment(invoice) && amountOkay
    && dateOkay && reference.trim().length <= 120
    && (invoice.kind !== 'super_request' || fundConfirmed);

  async function save() {
    if (!invoice || !isActive() || !canSave || writing.current || blocked.current) return;
    writing.current = true;
    blocked.current = true;
    setOutcome('saving');
    setNote('');
    const input: InvoicePaymentInput = {
      request_key: idempotencyKey('payment'), amount: amount.trim(), date, reference: reference.trim(),
      fund_payment_confirmed: invoice.kind === 'super_request' && fundConfirmed,
    };
    setSubmitted(input);
    try {
      const result = await finance.payment(invoice.id, input);
      if (!isActive()) return;
      if (!confirmsInvoicePayment(invoice, result, input)) throw new Error();
      setRead({ kind: 'ready', invoice: result });
      setOutcome('recorded');
    } catch (error) {
      if (!isActive()) return;
      const status = paymentHttpStatus(error);
      if (paymentAccessUnavailable(status)) {
        setOutcome('unconfirmed');
        setRead({ kind: 'unavailable' });
      } else if (status === 400 || status === 422) {
        // Explicit backend validation rejection, not an ambiguous response.
        // Keep the draft editable without replaying any request automatically.
        blocked.current = false;
        setOutcome('draft');
        setNote('The payment wasn’t recorded. Check the amount, date and reference before trying again.');
      } else {
        // Never infer success from an updated balance or replay a lost submission.
        setOutcome('unconfirmed');
        void load(true);
      }
    } finally {
      writing.current = false;
    }
  }

  const button = { minHeight: touch.min };
  const busy = outcome === 'saving';

  return <ParityPage title={title} subtitle={subtitle} loading={read.kind === 'loading'} backDisabled={busy}
    error={read.kind === 'error' ? 'We couldn’t check this invoice right now.' : ''}
    onRetry={read.kind === 'error' ? () => void load() : undefined}>
    {read.kind === 'error' ? <Button mode="outlined" contentStyle={button} onPress={openFinance}>Open Finance</Button> : null}
    {read.kind === 'unavailable' ? <EmptyState title="Invoice unavailable" body={outcome === 'unconfirmed'
        ? 'Payment was not confirmed. Check the records in the account that owns this invoice before adding another entry.'
        : 'This invoice isn’t available in your current account.'}
      actionLabel="Open Finance" onAction={openFinance} /> : null}
    {invoice ? <>
      {outcome === 'unconfirmed' ? <InfoNote title="Payment record not confirmed" tone="warning">
        Check the recorded payments below before adding another entry.
      </InfoNote> : null}
      {outcome === 'unconfirmed' && submitted ? <Section title="Attempted entry">
        <Text variant="bodyMedium">{money(submitted.amount)} · {submitted.date}</Text>
        {submitted.reference ? <Text variant="bodyMedium">{submitted.reference}</Text> : null}
      </Section> : null}
      {outcome === 'recorded' ? <InfoNote title="Payment recorded" tone="success">
        The invoice has been updated. No money was moved from this screen.
      </InfoNote> : null}
      {checkIssue ? <InfoNote title="Payment list not refreshed" tone="warning">{checkIssue}</InfoNote> : null}
      <Section title={invoice.number}>
        <View style={styles.balance}>
          <Text variant="labelLarge">Balance remaining</Text>
          <Text variant="headlineSmall" style={styles.amount}>{money(invoice.balance)}</Text>
          <Text variant="bodyMedium">Invoice status: {financeStatus(invoice)}</Text>
        </View>
        {outcome === 'unconfirmed' ? <Button mode="outlined" loading={checking} disabled={checking}
          accessibilityLabel="Refresh payments" contentStyle={button} onPress={() => void load(true)}>Refresh</Button> : null}
      </Section>
      {(canRecordInvoicePayment(invoice) && (outcome === 'draft' || busy)) ? <Section title="Payment details">
        {note ? <Text accessibilityRole="alert" style={styles.issue}>{note}</Text> : null}
        <Field label="Amount (AUD)" value={amount} keyboardType="decimal-pad" onChangeText={setAmount} disabled={busy}
          error={amount && !amountOkay
            ? 'Enter an amount within the remaining balance.' : undefined} />
        <Field label="Payment date" value={date} onChangeText={setDate} disabled={busy}
          error={date && !dateOkay ? 'Enter a date from the invoice date through today.' : undefined} />
        <Text variant="bodySmall">Date format: YYYY-MM-DD.</Text>
        <Field label="Reference" placeholder="Optional" value={reference} onChangeText={setReference} disabled={busy}
          error={reference.trim().length > 120 ? 'Use 120 characters or fewer.' : undefined} />
        {invoice.kind === 'super_request' ? <Checkbox.Item label="Payment went to the super fund" disabled={busy}
          status={fundConfirmed ? 'checked' : 'unchecked'} onPress={() => setFundConfirmed(value => !value)} /> : null}
        <Button mode="contained" loading={busy} disabled={busy || !canSave} contentStyle={button}
          onPress={() => void save()}>Record payment</Button>
      </Section> : null}
      {!canRecordInvoicePayment(invoice) && outcome === 'draft' ? <InfoNote title="No payment can be added">
        {invoice.voided || invoice.status === 'void' ? 'This invoice was voided.' : paymentCents(invoice.balance) === 0
          ? 'There’s no outstanding balance to record here.' : 'This invoice doesn’t currently allow payment entries.'}
      </InfoNote> : null}
      <Section title="Recorded payments">
        {invoice.payments.length ? invoice.payments.map(row => <View key={row.id} style={styles.paymentRow}>
          <Text variant="titleSmall">{paymentCents(row.amount) == null ? 'Amount unavailable' : money(row.amount)}</Text>
          <Text variant="bodyMedium">{row.date}{row.reference ? ` · ${row.reference}` : ''}</Text>
        </View>) : <Text>No recorded payments{outcome === 'unconfirmed' ? ' in the last checked view.' : ' yet.'}</Text>}
      </Section>
      {outcome === 'recorded' ? <Button mode="outlined" contentStyle={button}
        onPress={() => { if (isActive() && !writing.current) router.replace(`/finance?invoice=${id}` as any); }}>Back to invoice</Button>
        : <Button mode="outlined" disabled={busy} contentStyle={button} onPress={openFinance}>Open Finance</Button>}
    </> : null}
  </ParityPage>;
}

const styles = StyleSheet.create({
  balance: { backgroundColor: colors.tone.violet.bg, borderRadius: radius.nested, padding: space.md, gap: space.xs },
  amount: { color: colors.tone.violet.fg, fontVariant: ['tabular-nums'] },
  paymentRow: { backgroundColor: colors.subtleBg, borderRadius: radius.nested, padding: space.md, gap: space.xs },
  issue: { color: colors.status.red.fg },
});

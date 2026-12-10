import { GuardedDatePickerInput } from '@/components/security/GuardedModal';
import { dateFromIso, isoDate } from '@/features/parity/utils';
import { ResponsiveSegmentedButtons as SegmentedButtons } from '@/components/ui/ResponsiveSegmentedButtons';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {
  Button,
  Card,
  Chip,
  HelperText,
  IconButton,
  Menu,
  Snackbar,
  Switch,
  Text,
  TextInput,
} from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useSegments } from 'expo-router';
import {
  generateInvoice,
  getMyHistoryShifts,
  getOnboarding,
  previewInvoice,
  previewGeneratedInvoice,
  SUPER_GUARANTEE_PERCENT,
  type InvoiceGenerationPreview,
} from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { colors, space, touch, themed } from '@/constants/tokens';
import { bookingInvoiceLink, bookingLinkUnavailable, findLinkedInvoiceBooking, type LinkedBooking } from './bookingInvoiceHandoff';
import {
  acceptedGenerationLines,
  customGenerationLine,
  editGenerationLine,
  generationDisplayLines,
  generationInput,
  GENERATION_CATEGORIES,
  type GeneratorLine,
} from './invoiceGeneration';

type Shift = {
  id: number;
  pharmacy_detail?: { id: number; name: string; abn?: string | null; street_address?: string | null; suburb?: string | null; state?: string | null; postcode?: string | null } | null;
  created_by_first_name?: string;
  created_by_last_name?: string;
  created_by_email?: string;
  bill_to_abn?: string;
  role_needed?: string;
  start_datetime?: string;
  end_datetime?: string;
};

const UNIT_CHOICES = ['Hours', 'Lump Sum'];

type Props = { basePath?: string };

export default function InvoiceGenerate({ basePath }: Props) {
  const router = useRouter();
  const segments = useSegments();
  const role = (segments[0] as string) || 'pharmacist';
  const resolvedBase = basePath || `/${role}/invoice`;
  const { shiftId, pharmacyId } = useLocalSearchParams<{ shiftId?: string; pharmacyId?: string }>();
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const link = useMemo(() => bookingInvoiceLink(shiftId, pharmacyId), [pharmacyId, shiftId]);
  const roleCode = String(user?.role ?? '').toUpperCase();
  const historyRoute = roleCode === 'PHARMACIST' && resolvedBase === '/pharmacist/invoice'
    ? '/pharmacist/shifts?section=history'
    : roleCode === 'OTHER_STAFF' && resolvedBase === '/otherstaff/invoice' ? '/otherstaff/shifts?section=history' : null;

  if (isLoading || !user || identityGeneration !== generation) return null;
  const receivedPath = resolvedBase === '/owner/invoice' || resolvedBase === '/organization/invoice' || resolvedBase === '/admin/invoice'
    ? resolvedBase : null;
  if (receivedPath) {
    return <SafeAreaView style={styles.container}><ScrollView contentContainerStyle={styles.content}>
      <Card style={styles.card}><Card.Content style={styles.linkedBody}>
        <Text accessibilityRole="header" variant="titleLarge">This workspace receives invoices</Text>
        <Text>Pharmacists and other staff issue invoices from their own workspace. Invoices sent to your pharmacies appear in Received.</Text>
        <Button mode="outlined" contentStyle={{ minHeight: touch.min }} onPress={() => router.replace(receivedPath)}>
          Received invoices
        </Button>
      </Card.Content></Card>
    </ScrollView></SafeAreaView>;
  }
  if (link.kind !== 'manual' && (!historyRoute || link.kind === 'invalid')) {
    return <SafeAreaView style={styles.container}><ScrollView contentContainerStyle={styles.content}>
      <Card style={styles.card}><Card.Content style={styles.linkedBody}>
        <Text accessibilityRole="header" variant="titleLarge">Invoice link unavailable</Text>
        <Text>Open this booking from your worked shift history to start an invoice.</Text>
        <Button mode="outlined" contentStyle={{ minHeight: touch.min }}
          onPress={() => historyRoute ? router.replace(historyRoute as any) : router.back()}>
          {historyRoute ? 'Shift history' : 'Go back'}
        </Button>
      </Card.Content></Card>
    </ScrollView></SafeAreaView>;
  }
  return <InvoiceGeneratorPanel key={JSON.stringify([user.id, roleCode, generation, resolvedBase, link])}
    resolvedBase={resolvedBase} linked={link.kind === 'linked' ? link : null}
    session={generation} historyRoute={historyRoute} />;
}

function InvoiceGeneratorPanel({ resolvedBase, linked, session, historyRoute }: {
  resolvedBase: string; linked: LinkedBooking | null; session: number; historyRoute: string | null;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const mounted = useRef(false);
  const listRequest = useRef(0);
  const readingList = useRef(false);
  const isCurrent = useCallback(() => mounted.current && getSessionGeneration() === session, [session]);
  const returnToHistory = () => { if (isCurrent() && historyRoute) router.replace(historyRoute as any); };
  const today = new Date().toISOString().slice(0, 10);
  const [mode, setMode] = useState<'internal' | 'external'>('internal');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [snackbar, setSnackbar] = useState('');

  // Shifts and preview
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [selectedShiftId, setSelectedShiftId] = useState<number | null>(null);
  const [loadingShifts, setLoadingShifts] = useState(true);
  const [shiftRead, setShiftRead] = useState<'ready' | 'connection' | 'unavailable' | null>(null);
  const [retryTerms, setRetryTerms] = useState(0);
  const [termsUnavailable, setTermsUnavailable] = useState(false);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [sourceError, setSourceError] = useState('');
  const [loadedShiftId, setLoadedShiftId] = useState<number | null>(null);
  const [financialPreview, setFinancialPreview] = useState<{
    key: string; result?: InvoiceGenerationPreview; error?: string;
  } | null>(null);
  const [categoryMenuFor, setCategoryMenuFor] = useState<string | number | null>(null);
  const [unitMenuFor, setUnitMenuFor] = useState<string | number | null>(null);
  const editedDefaults = useRef(new Set<string>());
  const nextLineId = useRef(0);
  const saving = useRef(false);

  // Core fields
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [dueDate, setDueDate] = useState(today);
  const [gstRegistered, setGstRegistered] = useState(true);

  // Issuer / banking
  const [issuerFirstName, setIssuerFirstName] = useState('');
  const [issuerLastName, setIssuerLastName] = useState('');
  const [issuerAbn, setIssuerAbn] = useState('');
  const issuerEmail = user?.email ?? '';
  const accountId = user?.id;
  const onboardingRole = String(user?.role || 'pharmacist').toLowerCase();
  const [superRateSnapshot, setSuperRateSnapshot] = useState(String(SUPER_GUARANTEE_PERCENT));
  const [superFundName, setSuperFundName] = useState('');
  const [superUsi, setSuperUsi] = useState('');
  const [superMemberNumber, setSuperMemberNumber] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [bsb, setBsb] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ccEmails, setCcEmails] = useState('');

  // Snapshots
  const [pharmacyNameSnapshot, setPharmacyNameSnapshot] = useState('');
  const [pharmacyAddressSnapshot, setPharmacyAddressSnapshot] = useState('');
  const [pharmacyAbnSnapshot, setPharmacyAbnSnapshot] = useState('');
  const [billToFirstName, setBillToFirstName] = useState('');
  const [billToLastName, setBillToLastName] = useState('');
  const [billToEmail, setBillToEmail] = useState('');
  const [billToAbn, setBillToAbn] = useState('');
  const [customBillToName, setCustomBillToName] = useState('');
  const [customBillToAddress, setCustomBillToAddress] = useState('');

  // Line items
  const [lineItems, setLineItems] = useState<GeneratorLine[]>([]);

  useEffect(() => {
    if (accountId == null) return;
    let active = true;
    setLoading(true);
    getOnboarding(onboardingRole).then(onboarding => {
      if (!active || !isCurrent()) return;
      const apply = (key: string, value: unknown, setter: (value: string) => void) => {
        if (value != null && !editedDefaults.current.has(key)) setter(String(value));
      };
      apply('first_name', onboarding?.first_name, setIssuerFirstName);
      apply('last_name', onboarding?.last_name, setIssuerLastName);
      apply('abn', onboarding?.abn, setIssuerAbn);
      apply('bank_account_name', onboarding?.bank_account_name, setBankAccountName);
      apply('bsb', onboarding?.bsb, setBsb);
      apply('account_number', onboarding?.account_number, setAccountNumber);
      apply('super_fund_name', onboarding?.super_fund_name, setSuperFundName);
      apply('super_usi', onboarding?.super_usi, setSuperUsi);
      apply('super_member_number', onboarding?.super_member_number, setSuperMemberNumber);
      apply('super_rate_snapshot', onboarding?.super_rate_snapshot, setSuperRateSnapshot);
      if (onboarding?.gst_registered !== undefined && !editedDefaults.current.has('gst_registered'))
        setGstRegistered(!!onboarding.gst_registered);
    }).catch((err: any) => {
      if (active && isCurrent()) setSnackbar(err?.message || 'Failed to load onboarding');
    }).finally(() => { if (active && isCurrent()) setLoading(false); });
    return () => { active = false; };
  }, [accountId, isCurrent, onboardingRole]);

  const editDefault = (key: string, setter: (value: string) => void, value: string) => {
    editedDefaults.current.add(key);
    setter(value);
  };

  const loadShifts = useCallback(async () => {
    if (mode !== 'internal' || !isCurrent() || readingList.current) return;
    readingList.current = true;
    const attempt = ++listRequest.current;
    const owns = () => isCurrent() && listRequest.current === attempt;
    setLoadingShifts(true);
    setShiftRead(null);
    try {
      if (linked) {
        const row = await findLinkedInvoiceBooking<Shift>(linked,
          page => getMyHistoryShifts({ payment_preference: 'ABN', page }), owns);
        if (!owns()) return;
        setShifts(row ? [row] : []);
        setSelectedShiftId(row?.id ?? null);
        setShiftRead(row ? 'ready' : 'unavailable');
      } else {
        const res = await getMyHistoryShifts({ payment_preference: 'ABN' });
        if (!owns()) return;
        const rows = Array.isArray(res) ? res : res?.results;
        if (!Array.isArray(rows)) throw new Error();
        setShifts(rows);
        setShiftRead('ready');
      }
    } catch (error) {
      if (!owns()) return;
      setShifts([]);
      setSelectedShiftId(null);
      setShiftRead(bookingLinkUnavailable(error) ? 'unavailable' : 'connection');
    } finally {
      if (owns()) { readingList.current = false; setLoadingShifts(false); }
    }
  }, [isCurrent, linked, mode]);

  useEffect(() => {
    mounted.current = true;
    void loadShifts();
    return () => { mounted.current = false; listRequest.current += 1; readingList.current = false; };
  }, [loadShifts]);

  const selectedShift = useMemo(
    () => shifts.find(s => s.id === selectedShiftId) || null,
    [selectedShiftId, shifts],
  );

  useEffect(() => {
    let active = true;
    setLoadedShiftId(null);
    setSourceError('');
    setTermsUnavailable(false);
    setLineItems(mode === 'external' ? [customGenerationLine(`custom-${++nextLineId.current}`, mode)] : []);
    if (mode !== 'internal' || !selectedShiftId || (linked && (shiftRead !== 'ready' ||
      selectedShiftId !== linked.shiftId || selectedShift?.pharmacy_detail?.id !== linked.pharmacyId))) {
      setSourceLoading(false);
      return () => { active = false; };
    }
    setSourceLoading(true);
    previewInvoice(selectedShiftId).then(rows => {
      if (!active || !isCurrent()) return;
      if (linked && (!Array.isArray(rows) || rows.length === 0 || rows.some(row => row?.shiftId !== linked.shiftId))) {
        throw new Error('The linked shift’s accepted terms could not be confirmed.');
      }
      setLineItems(acceptedGenerationLines(rows));
      setLoadedShiftId(selectedShiftId);
    }).catch((err: any) => {
      if (!active || !isCurrent()) return;
      const unavailable = bookingLinkUnavailable(err) || err?.status === 400;
      setTermsUnavailable(unavailable);
      setSourceError(unavailable ? 'This shift’s invoice terms are unavailable.' : 'Couldn’t load the invoice terms for this shift.');
    }).finally(() => { if (active && isCurrent()) setSourceLoading(false); });
    return () => { active = false; };
  }, [isCurrent, linked, mode, retryTerms, selectedShift?.pharmacy_detail?.id, selectedShiftId, shiftRead]);

  useEffect(() => {
    if (mode === 'internal' && selectedShift) {
      const addressParts = [
        selectedShift.pharmacy_detail?.street_address,
        selectedShift.pharmacy_detail?.suburb,
        selectedShift.pharmacy_detail?.state,
        selectedShift.pharmacy_detail?.postcode,
      ].filter(Boolean);
      setPharmacyNameSnapshot(selectedShift.pharmacy_detail?.name || '');
      setPharmacyAbnSnapshot(selectedShift.pharmacy_detail?.abn || '');
      setPharmacyAddressSnapshot(addressParts.join(', '));
      setBillToFirstName(selectedShift.created_by_first_name || '');
      setBillToLastName(selectedShift.created_by_last_name || '');
      setBillToEmail(selectedShift.created_by_email || '');
      setBillToAbn(selectedShift.bill_to_abn || '');
    }
  }, [mode, selectedShift]);

  const financialInput = useMemo(() => generationInput({
    mode, pharmacy: selectedShift?.pharmacy_detail?.id, shiftId: selectedShiftId ?? undefined,
    lines: lineItems, gstRegistered, superRate: superRateSnapshot,
  }), [mode, selectedShift, selectedShiftId, lineItems, gstRegistered, superRateSnapshot]);
  const previewKey = JSON.stringify(financialInput);
  const canPreview = mode === 'external' ? financialInput.line_items.length > 0
    : Boolean(shiftRead === 'ready' && !loadingShifts && selectedShiftId && selectedShift?.pharmacy_detail?.id
      && loadedShiftId === selectedShiftId);
  const currentPreview = canPreview && financialPreview?.key === previewKey ? financialPreview.result ?? null : null;
  const previewError = canPreview && financialPreview?.key === previewKey ? financialPreview.error : '';

  useEffect(() => {
    let active = true;
    setFinancialPreview(null);
    if (!canPreview) return () => { active = false; };
    const timer = setTimeout(() => {
      previewGeneratedInvoice(financialInput).then(result => {
        if (active && isCurrent()) setFinancialPreview({ key: previewKey, result });
      }).catch((err: any) => {
        if (active && isCurrent()) setFinancialPreview({ key: previewKey, error: err?.message || 'Unable to calculate this invoice' });
      });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [canPreview, financialInput, isCurrent, previewKey]);

  const displayLineItems = generationDisplayLines(lineItems, mode, currentPreview);
  const updateRow = (lineId: string, field: Parameters<typeof editGenerationLine>[1], value: string) =>
    setLineItems(items => items.map(line => line.id === lineId ? editGenerationLine(line, field, value) : line));
  const addItem = () => setLineItems(items => [...items, customGenerationLine(`custom-${++nextLineId.current}`, mode)]);
  const removeItem = (id: string) => setLineItems(items => items.filter(line => line.id !== id || line.origin !== 'custom'));

  const validate = () => {
    if (mode === 'internal' && !selectedShiftId) {
      Alert.alert('Missing info', 'Select a shift to generate an internal invoice');
      return false;
    }
    if (!issuerFirstName || !issuerLastName || !issuerAbn) {
      Alert.alert('Missing info', 'Issuer details are required');
      return false;
    }
    if (!bankAccountName || !bsb || !accountNumber) {
      Alert.alert('Missing info', 'Banking details are required');
      return false;
    }
    if (mode === 'external' && (!customBillToName || !billToEmail)) {
      Alert.alert('Missing info', 'Bill-to name and email are required for external invoices');
      return false;
    }
    return true;
  };

  const handleSubmit = async () => {
    if (!isCurrent() || !currentPreview || sourceLoading || loading || saving.current) return;
    if (!validate()) return;
    saving.current = true;
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('issuer_first_name', issuerFirstName);
      fd.append('issuer_last_name', issuerLastName);
      fd.append('issuer_email', issuerEmail);
      fd.append('issuer_abn', issuerAbn);
      fd.append('gst_registered', financialInput.gst_registered ? 'true' : 'false');
      fd.append('super_rate_snapshot', financialInput.super_rate_snapshot);
      fd.append('super_fund_name', superFundName);
      fd.append('super_usi', superUsi);
      fd.append('super_member_number', superMemberNumber);
      fd.append('bank_account_name', bankAccountName);
      fd.append('bsb', bsb);
      fd.append('account_number', accountNumber);
      fd.append('cc_emails', ccEmails);
      fd.append('invoice_date', invoiceDate);
      fd.append('due_date', dueDate);

      if (mode === 'internal' && selectedShift) {
        fd.append('pharmacy', String(selectedShift.pharmacy_detail?.id || ''));
        fd.append('shift_ids', JSON.stringify([selectedShift.id]));
        fd.append('pharmacy_name_snapshot', pharmacyNameSnapshot);
        fd.append('pharmacy_address_snapshot', pharmacyAddressSnapshot);
        fd.append('pharmacy_abn_snapshot', pharmacyAbnSnapshot);
        fd.append('bill_to_first_name', billToFirstName);
        fd.append('bill_to_last_name', billToLastName);
        fd.append('bill_to_email', billToEmail);
        fd.append('bill_to_abn', billToAbn);
      } else {
        fd.append('external', 'true');
        fd.append('custom_bill_to_name', customBillToName);
        fd.append('custom_bill_to_address', customBillToAddress);
        fd.append('bill_to_email', billToEmail);
        fd.append('bill_to_abn', billToAbn);
      }

      fd.append('line_items', JSON.stringify(financialInput.line_items));

      await generateInvoice(fd as any);
      if (!isCurrent()) return;
      setSnackbar('Invoice generated');
      router.replace(resolvedBase as any);
    } catch (err: any) {
      if (isCurrent()) setSnackbar(err?.message || 'Failed to generate invoice');
    } finally {
      saving.current = false;
      if (isCurrent()) setSubmitting(false);
    }
  };

  const shiftPanel = mode === 'internal' && (
    <Card style={styles.card}>
      <Card.Content>
        <Text variant="titleMedium" style={styles.sectionTitle}>
          {linked ? 'Linked shift' : 'Select shift'}
        </Text>
        {loadingShifts || shiftRead === null ? (
          <ActivityIndicator accessibilityLabel="Checking completed shifts" style={{ marginTop: 12 }} />
        ) : shiftRead !== 'ready' ? <View style={styles.linkedBody} accessibilityLiveRegion="polite">
          <Text variant="titleSmall" accessibilityRole="alert">{shiftRead === 'connection'
            ? (linked ? 'Couldn’t check this shift' : 'Couldn’t load completed shifts')
            : (linked ? 'This shift can’t be used here' : 'Completed shifts are unavailable')}</Text>
          <Text variant="bodyMedium">{shiftRead === 'connection' ? 'Try loading the same history again.'
            : linked ? 'We couldn’t match this booking to an eligible shift at this pharmacy.' : 'Your account couldn’t open this history.'}</Text>
          {shiftRead === 'connection' ? <Button mode="outlined" contentStyle={{ minHeight: touch.min }}
            onPress={() => void loadShifts()}>Try again</Button> : null}
          {linked ? <Button mode="text" contentStyle={{ minHeight: touch.min }} onPress={returnToHistory}>Shift history</Button> : null}
        </View> : linked && selectedShift ? (
          <View style={styles.linkedBooking}>
            <Text variant="titleMedium" style={styles.linkedHeading}>{selectedShift.pharmacy_detail?.name || 'Pharmacy'}</Text>
            <Text variant="bodyMedium" style={styles.subdued}>Shift #{selectedShift.id}</Text>
          </View>
        ) : (
          <View style={{ gap: 8, marginTop: 8 }}>
            {shifts.map(s => (
              <Chip
                key={s.id}
                mode={selectedShiftId === s.id ? 'flat' : 'outlined'}
                selected={selectedShiftId === s.id}
                onPress={() => setSelectedShiftId(s.id)}
              >
                {s.pharmacy_detail?.name || 'Shift'} #{s.id}
              </Chip>
            ))}
            {!shifts.length && (
              <View><Text variant="bodyMedium" style={styles.subdued}>No completed shifts to invoice yet. Shifts appear here once they are finished.</Text><Button mode="outlined" contentStyle={{ minHeight: touch.min }} onPress={() => router.push('/next-shifts' as any)}>View my shifts</Button></View>
            )}
          </View>
        )}
        {sourceLoading && (
          <View style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ActivityIndicator />
            <Text>Loading invoice terms…</Text>
          </View>
        )}
        {sourceError ? <View style={styles.linkedBody} accessibilityLiveRegion="polite">
          <Text variant="bodyMedium" accessibilityRole="alert">{sourceError}</Text>
          {!termsUnavailable ? <Button mode="outlined" contentStyle={{ minHeight: touch.min }}
            onPress={() => setRetryTerms(value => value + 1)}>Retry terms</Button> : null}
          {linked && termsUnavailable ? <Button mode="text" contentStyle={{ minHeight: touch.min }}
            onPress={returnToHistory}>Shift history</Button> : null}
        </View> : null}
      </Card.Content>
    </Card>
  );
  const readyForForm = !linked || (shiftRead === 'ready' && selectedShift != null && loadedShiftId === linked.shiftId);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      {linked ? <Button mode="text" icon="arrow-left" contentStyle={{ minHeight: touch.min }} style={{ alignSelf: 'flex-start' }} onPress={returnToHistory}>Back to shift history</Button> : null}
      <ScrollView contentContainerStyle={styles.content} pointerEvents={submitting ? 'none' : 'auto'}>
        {linked ? shiftPanel : null}
        {readyForForm ? <>
        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleMedium" style={styles.sectionTitle}>
              Invoice for
            </Text>
            {linked ? <Text variant="bodyMedium" style={styles.subdued}>Invoice for a completed ChemistTasker shift.</Text> : <SegmentedButtons
              value={mode}
              onValueChange={value => setMode(value as 'internal' | 'external')}
              buttons={[
                { value: 'internal', label: 'ChemistTasker shift' },
                { value: 'external', label: 'Other work' },
              ]}
              style={{ marginTop: 8 }}
            />}
            {!linked ? <Text variant="bodyMedium" style={styles.subdued}>{mode === 'internal' ? 'Invoice for a completed ChemistTasker shift.' : 'Invoice for work outside ChemistTasker.'}</Text> : null}
          </Card.Content>
        </Card>

        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleMedium" style={styles.sectionTitle}>
              Dates
            </Text>
            <GuardedDatePickerInput locale="en-AU" label="Invoice date" value={dateFromIso(invoiceDate)} onChange={date => date && setInvoiceDate(isoDate(date))} inputMode="start" />
            <GuardedDatePickerInput locale="en-AU" label="Due date" value={dateFromIso(dueDate)} onChange={date => date && setDueDate(isoDate(date))} inputMode="start" />
          </Card.Content>
        </Card>

        {!linked ? shiftPanel : null}

        {mode === 'external' && (
          <Card style={styles.card}>
            <Card.Content>
              <Text variant="titleMedium" style={styles.sectionTitle}>
                External bill-to
              </Text>
              <TextInput
                label="Bill to name"
                value={customBillToName}
                onChangeText={setCustomBillToName}
                mode="outlined"
                style={styles.input}
              />
              <TextInput
                label="Bill to address"
                value={customBillToAddress}
                onChangeText={setCustomBillToAddress}
                mode="outlined"
                style={styles.input}
                multiline
              />
              <TextInput
                label="Bill to email"
                value={billToEmail}
                onChangeText={setBillToEmail}
                mode="outlined"
                style={styles.input}
              />
              <TextInput
                label="Bill to ABN"
                value={billToAbn}
                onChangeText={setBillToAbn}
                mode="outlined"
                style={styles.input}
              />
            </Card.Content>
          </Card>
        )}

        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleMedium" style={styles.sectionTitle}>
              Issuer & bank
            </Text>
            <TextInput
              label="First name"
              value={issuerFirstName}
              onChangeText={value => editDefault('first_name', setIssuerFirstName, value)}
              mode="outlined"
              style={styles.input}
            />
            <TextInput
              label="Last name"
              value={issuerLastName}
              onChangeText={value => editDefault('last_name', setIssuerLastName, value)}
              mode="outlined"
              style={styles.input}
            />
            <TextInput
              label="Email"
              value={issuerEmail}
              multiline
              disabled
              mode="outlined"
              style={styles.input}
            />
            <TextInput
              label="ABN"
              value={issuerAbn}
              onChangeText={value => editDefault('abn', setIssuerAbn, value)}
              mode="outlined"
              style={styles.input}
            />
            <View style={styles.switchRow}>
              <Text>GST registered</Text>
              <Switch value={gstRegistered} onValueChange={value => {
                editedDefaults.current.add('gst_registered'); setGstRegistered(value);
              }} />
            </View>
            <TextInput
              label="Bank account name"
              value={bankAccountName}
              onChangeText={value => editDefault('bank_account_name', setBankAccountName, value)}
              mode="outlined"
              style={styles.input}
            />
            <TextInput label="BSB" value={bsb} onChangeText={value => editDefault('bsb', setBsb, value)} mode="outlined" style={styles.input} />
            <TextInput
              label="Account number"
              value={accountNumber}
              onChangeText={value => editDefault('account_number', setAccountNumber, value)}
              mode="outlined"
              style={styles.input}
            />
            <TextInput
              label="CC emails (comma separated)"
              value={ccEmails}
              onChangeText={setCcEmails}
              mode="outlined"
              style={styles.input}
            />
          </Card.Content>
        </Card>

        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleMedium" style={styles.sectionTitle}>
              Super details
            </Text>
            <TextInput
              label="Super rate snapshot (%)"
              value={superRateSnapshot}
              onChangeText={value => editDefault('super_rate_snapshot', setSuperRateSnapshot, value)}
              mode="outlined"
              style={styles.input}
              keyboardType="numeric"
            />
            <TextInput
              label="Super fund name"
              value={superFundName}
              onChangeText={value => editDefault('super_fund_name', setSuperFundName, value)}
              mode="outlined"
              style={styles.input}
            />
            <TextInput
              label="Super USI"
              value={superUsi}
              onChangeText={value => editDefault('super_usi', setSuperUsi, value)}
              mode="outlined"
              style={styles.input}
            />
            <TextInput
              label="Super member number"
              value={superMemberNumber}
              onChangeText={value => editDefault('super_member_number', setSuperMemberNumber, value)}
              mode="outlined"
              style={styles.input}
            />
          </Card.Content>
        </Card>

        <Card style={styles.card}>
          <Card.Content>
            <View style={styles.lineHeader}>
              <Text variant="titleMedium" style={styles.sectionTitle}>
                Line items
              </Text>
              <IconButton icon="plus" onPress={addItem} disabled={mode === 'internal' && (!selectedShiftId || loadedShiftId !== selectedShiftId)} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator style={styles.tableScroll}>
              <View style={styles.table}>
                <View style={[styles.tableRow, styles.tableHeader]}>
                  <Text style={[styles.cell, styles.cellCategory]}>Category</Text>
                  <Text style={[styles.cell, styles.cellDescription]}>Description</Text>
                  <Text style={[styles.cell, styles.cellDate]}>Date</Text>
                  <Text style={[styles.cell, styles.cellTime]}>Start</Text>
                  <Text style={[styles.cell, styles.cellTime]}>End</Text>
                  <Text style={[styles.cell, styles.cellHours]}>Hours</Text>
                  <Text style={[styles.cell, styles.cellUnit]}>Unit</Text>
                  <Text style={[styles.cell, styles.cellPrice]}>Price</Text>
                  <Text style={[styles.cell, styles.cellDiscount]}>Discount</Text>
                  <Text style={[styles.cell, styles.cellAmount]}>Amount</Text>
                  <View style={[styles.cell, styles.cellAction]} />
                </View>
                {displayLineItems.map(li => {
                  const isProfessional = li.category_code === 'ProfessionalServices';
                  const disableRow = li.locked || li.origin !== 'custom';
                  const hoursLabel = isProfessional
                    ? li.quantity
                    : ['Transportation', 'Accommodation'].includes(li.category_code)
                    ? '1.00'
                    : '';

                  return (
                    <View key={li.id} style={styles.tableRow}>
                      <View style={[styles.cell, styles.cellCategory]}>
                        <Menu
                          visible={categoryMenuFor === li.id}
                          onDismiss={() => setCategoryMenuFor(null)}
                          anchor={
                            <Button
                              mode="outlined"
                              onPress={() => setCategoryMenuFor(li.id!)}
                              disabled={disableRow}
                              style={styles.selectButton}
                            >
                              {GENERATION_CATEGORIES.find(c => c.code === li.category_code)?.label || 'Select'}
                            </Button>
                          }
                        >
                          {GENERATION_CATEGORIES.filter(choice => mode === 'external' || choice.code !== 'ProfessionalServices').map(choice => (
                            <Menu.Item
                              key={choice.code}
                              onPress={() => {
                                setCategoryMenuFor(null);
                                updateRow(li.id!, 'category_code', choice.code);
                              }}
                              title={choice.label}
                            />
                          ))}
                        </Menu>
                      </View>

                      <TextInput
                        value={li.description}
                        onChangeText={value => updateRow(li.id, 'description', value)}
                        mode="outlined"
                        style={[styles.cell, styles.cellDescription]}
                        placeholder="Description"
                        accessibilityLabel="Line description"
                        dense
                        disabled={disableRow}
                      />

                      {isProfessional ? (
                        <>
                          <TextInput
                            value={li.date || ''}
                            onChangeText={text => updateRow(li.id!, 'date', text)}
                            mode="outlined"
                            style={[styles.cell, styles.cellDate]}
                            placeholder="YYYY-MM-DD"
                            dense
                            disabled={disableRow}
                          />
                          <TextInput
                            value={li.start_time?.slice(0, 5) || ''}
                            onChangeText={text => updateRow(li.id!, 'start_time', text ? `${text}:00` : '')}
                            mode="outlined"
                            style={[styles.cell, styles.cellTime]}
                            placeholder="HH:MM"
                            dense
                            disabled={disableRow}
                          />
                          <TextInput
                            value={li.end_time?.slice(0, 5) || ''}
                            onChangeText={text => updateRow(li.id!, 'end_time', text ? `${text}:00` : '')}
                            mode="outlined"
                            style={[styles.cell, styles.cellTime]}
                            placeholder="HH:MM"
                            dense
                            disabled={disableRow}
                          />
                          <Text style={[styles.cell, styles.cellHours]}>{hoursLabel}</Text>
                        </>
                      ) : (
                        <>
                          <View style={[styles.cell, styles.cellDate]} />
                          <View style={[styles.cell, styles.cellTime]} />
                          <View style={[styles.cell, styles.cellTime]} />
                          <Text style={[styles.cell, styles.cellHours]}>{hoursLabel}</Text>
                        </>
                      )}

                      <View style={[styles.cell, styles.cellUnit]}>
                        <Menu
                          visible={unitMenuFor === li.id}
                          onDismiss={() => setUnitMenuFor(null)}
                          anchor={
                            <Button
                              mode="outlined"
                              onPress={() => setUnitMenuFor(li.id!)}
                              disabled={disableRow}
                              style={styles.selectButton}
                            >
                              {li.unit || 'Unit'}
                            </Button>
                          }
                        >
                          {UNIT_CHOICES.map(unit => (
                            <Menu.Item
                              key={unit}
                              onPress={() => {
                                setUnitMenuFor(null);
                                updateRow(li.id!, 'unit', unit);
                              }}
                              title={unit}
                            />
                          ))}
                        </Menu>
                      </View>

                      <TextInput
                        value={li.unit_price}
                        onChangeText={text => updateRow(li.id!, 'unit_price', text)}
                        mode="outlined"
                        style={[styles.cell, styles.cellPrice]}
                        keyboardType="numeric"
                        accessibilityLabel="Line unit price"
                        dense
                        disabled={disableRow}
                      />
                      <TextInput
                        value={li.discount}
                        onChangeText={text => updateRow(li.id!, 'discount', text)}
                        mode="outlined"
                        style={[styles.cell, styles.cellDiscount]}
                        keyboardType="numeric"
                        accessibilityLabel="Line discount"
                        dense
                        disabled={disableRow}
                      />
                      <Text style={[styles.cell, styles.cellAmount]}>
                        {li.total ?? '—'}
                      </Text>
                      <View style={[styles.cell, styles.cellAction]}>
                        <IconButton icon="delete" size={18} disabled={disableRow} onPress={() => removeItem(li.id!)} />
                      </View>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
            <HelperText type="info" visible>
              {mode === 'internal' ? 'Accepted shift terms are read-only here. ' : ''}
              Use + to add extra items. Super is shown separately from the amount payable to you.
            </HelperText>
          </Card.Content>
        </Card>

        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleMedium" style={styles.sectionTitle}>
              Totals
            </Text>
            {!currentPreview && !previewError && <HelperText type="info" visible>
              {canPreview ? 'Calculating invoice…' : mode === 'internal' ? 'Select a shift to preview this invoice.' : 'Add an item to preview this invoice.'}
            </HelperText>}
            {!!previewError && <HelperText type="error" visible>{previewError}</HelperText>}
            <View style={styles.totalRow}>
              <Text>Subtotal</Text>
              <Text>{currentPreview ? `$${currentPreview.subtotal}` : '—'}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text>GST</Text>
              <Text>{currentPreview ? `$${currentPreview.gst_amount}` : '—'}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text>Super contribution</Text>
              <Text>{currentPreview ? `$${currentPreview.super_amount}` : '—'}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text variant="titleMedium">Worker payable</Text>
              <Text variant="titleMedium">{currentPreview ? `$${currentPreview.total}` : '—'}</Text>
            </View>
          </Card.Content>
        </Card>

        <Button
          mode="contained"
          onPress={handleSubmit}
          loading={submitting}
          disabled={!currentPreview || loading || sourceLoading || submitting}
          style={{ marginBottom: 24, marginHorizontal: 12 }}
        >
          Generate invoice
        </Button>
        </> : null}
      </ScrollView>

      <Snackbar visible={!!snackbar} onDismiss={() => setSnackbar('')} duration={2500}>
        {snackbar}
      </Snackbar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  headerTitle: { fontWeight: '700' },
  content: { padding: 12, gap: 12 },
  card: { borderRadius: 14, backgroundColor: colors.surfaceBg },
  sectionTitle: { fontWeight: '700' },
  input: { marginTop: 8 },
  linkedBody: { gap: space.sm, marginTop: space.sm },
  linkedBooking: { backgroundColor: colors.tone.violet.bg, padding: space.md, gap: space.xs, borderRadius: 12, marginTop: space.sm },
  linkedHeading: { color: colors.tone.violet.fg },
  switchRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  lineHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lineHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lineItem: {
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surfaceMuted,
  },
  rowInputs: { flexDirection: 'row', gap: 10, marginTop: 8 },
  halfInput: { flex: 1 },
  tableScroll: { marginTop: 6 },
  table: { minWidth: 1120 },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  tableHeader: { backgroundColor: themed('#F3F4F6', colors.surfaceMuted) },
  cell: { paddingHorizontal: 6, paddingVertical: 4 },
  cellCategory: { width: 180 },
  cellDescription: { width: 200 },
  cellDate: { width: 120 },
  cellTime: { width: 90 },
  cellHours: { width: 70, textAlign: 'center' },
  cellUnit: { width: 90 },
  cellPrice: { width: 110 },
  cellDiscount: { width: 100 },
  cellAmount: { width: 110, textAlign: 'right' },
  cellAction: { width: 44 },
  selectButton: { alignSelf: 'flex-start' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  subdued: { color: colors.textSubtle },
});

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Chip, HelperText, Switch, Text, TextInput } from 'react-native-paper';
import { getOnboardingDetail, updateOnboardingForm } from '@chemisttasker/shared-core';
import { roleKey } from './shared';
import { useUnsavedChangesGuard } from '../../shared/forms/useUnsavedChangesGuard';
import { BrandLoader } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { colors, themed } from '@/constants/tokens';

type ApiData = {
  payment_preference?: string | null;
  tfn_masked?: string | null;
  super_fund_name?: string | null;
  super_usi?: string | null;
  super_member_number?: string | null;
  abn?: string | null;
  abn_entity_name?: string | null;
  abn_entity_type?: string | null;
  abn_status?: string | null;
  abn_gst_registered?: boolean | null;
  abn_gst_from?: string | null;
  abn_last_checked?: string | null;
  abn_details_for?: string | null; // the ABN the ABR readbacks above belong to
  abn_verified?: boolean | null;
  abn_verification_note?: string | null;
};

const onlyDigits = (s: string) => (s || '').replace(/\D/g, '');

type ProfileRead =
  | { kind: 'loading' | 'retrying' | 'unavailable' | 'denied' | 'signedOut' }
  | { kind: 'ready'; data: ApiData };

function parsePaymentProfile(value: unknown): ApiData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !('payment_preference' in value)) return null;
  const data = value as ApiData;
  const preference = data.payment_preference;
  if (preference !== null && (typeof preference !== 'string' || !['', 'ABN', 'TFN'].includes(preference.toUpperCase()))) {
    return null;
  }
  if ([data.abn, data.abn_details_for, data.tfn_masked].some(field => field != null && typeof field !== 'string')) return null;
  return { ...data, payment_preference: preference?.toUpperCase() || (data.abn ? 'ABN' : 'TFN') };
}

export default function PharmacistPaymentScreen() {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  if (isLoading || (user && identityGeneration !== generation)) return <PaymentProfileStatus kind="loading" />;
  if (!user) return <PaymentProfileStatus kind="signedOut" />;
  if (user.role !== 'PHARMACIST') return <PaymentProfileStatus kind="denied" />;
  return <ScopedPaymentProfile key={`${generation}:${user.id ?? user.username}`} generation={generation} />;
}

function ScopedPaymentProfile({ generation }: { generation: number }) {
  const [read, setRead] = useState<ProfileRead>({ kind: 'loading' });
  const mounted = useRef(false);
  const activeRead = useRef<symbol | null>(null);
  const retryFocus = useRef<Element | null>(null);
  const restoreHeadingFocus = useRef(false);
  const heading = useRef<React.ComponentRef<typeof View>>(null);
  const ownsScope = useCallback(() => mounted.current && getSessionGeneration() === generation, [generation]);

  const load = useCallback(async (retry = false) => {
    if (!ownsScope() || activeRead.current) return;
    const request = Symbol();
    activeRead.current = request;
    const current = () => ownsScope() && activeRead.current === request;
    if (retry) setRead({ kind: 'retrying' });
    const retainFocus = () => {
      restoreHeadingFocus.current = Platform.OS === 'web' && typeof document !== 'undefined'
        && retryFocus.current !== null && document.activeElement === retryFocus.current;
    };
    try {
      const data = parsePaymentProfile(await getOnboardingDetail(roleKey));
      if (!current()) return;
      if (data) retainFocus();
      setRead(data ? { kind: 'ready', data } : { kind: 'unavailable' });
    } catch (err: unknown) {
      if (!current()) return;
      const status = (err as { status?: number; response?: { status?: number } } | null);
      const code = status?.status ?? status?.response?.status;
      if (code === 401 || code === 403) retainFocus();
      setRead({ kind: code === 401 ? 'signedOut' : code === 403 ? 'denied' : 'unavailable' });
    } finally {
      if (activeRead.current === request) activeRead.current = null;
    }
  }, [ownsScope]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; activeRead.current = null; };
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!restoreHeadingFocus.current) return;
    restoreHeadingFocus.current = false;
    if (ownsScope() && typeof document !== 'undefined' && document.activeElement === document.body) {
      heading.current?.focus();
    }
  }, [ownsScope, read]);

  return read.kind === 'ready'
    ? <PaymentProfileEditor initialData={read.data} ownsScope={ownsScope} heading={heading} />
    : <PaymentProfileStatus kind={read.kind} heading={heading} onRetry={() => {
      if (activeRead.current) return;
      retryFocus.current = Platform.OS === 'web' && typeof document !== 'undefined'
        && document.activeElement?.matches(':focus-visible') ? document.activeElement : null;
      void load(true);
    }} />;
}

type HeadingRef = React.Ref<React.ComponentRef<typeof View>>;

function PaymentProfileHeading({ heading }: { heading?: HeadingRef }) {
  return (
    <View ref={heading} accessibilityRole="header" {...(Platform.OS === 'web' ? { tabIndex: -1 } : {})}>
      <Text variant="titleLarge" style={styles.title}>How you get paid</Text>
    </View>
  );
}

function PaymentProfileStatus({ kind, heading, onRetry }: {
  kind: Exclude<ProfileRead['kind'], 'ready'>;
  heading?: HeadingRef;
  onRetry?: () => void;
}) {
  if (kind === 'loading') {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <View style={styles.loader}>
          <BrandLoader size={44} accessibilityLabel="Loading payment…" />
        </View>
      </SafeAreaView>
    );
  }

  const canRetry = kind === 'unavailable' || kind === 'retrying';
  const message = kind === 'signedOut' ? 'Sign in again to see your payment details.'
    : kind === 'denied' ? 'This account cannot view these payment details.'
    : kind === 'retrying' ? 'Checking your payment details…'
    : 'Your payment details couldn’t load. Try again before making changes.';

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <PaymentProfileHeading heading={heading} />
        <View style={styles.abnBox}>
          <Text accessibilityRole="alert" style={styles.abnText}>{message}</Text>
        </View>
        {canRetry ? (
          <Button mode="outlined" onPress={onRetry}
            accessibilityState={{ busy: kind === 'retrying' }}
            loading={kind === 'retrying'} disabled={Platform.OS !== 'web' && kind === 'retrying'}>
            Retry payment details
          </Button>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function PaymentProfileEditor({ initialData, ownsScope, heading }: {
  initialData: ApiData;
  ownsScope: () => boolean;
  heading: HeadingRef;
}) {
  const [saving, setSaving] = useState(false);
  const [checkingABN, setCheckingABN] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState(initialData);
  const [tfnInput, setTfnInput] = useState('');
  const [abnInput, setAbnInput] = useState(initialData.abn || '');
  const [showSuperABN, setShowSuperABN] = useState(Boolean(initialData.super_fund_name || initialData.super_usi || initialData.super_member_number));
  // A lookup result remains tied to the ABN that was checked, not the current draft.
  const matchesSavedABN = abnInput.trim() === (data.abn ?? '').trim();
  const detailsForPreviousAbn = !!data.abn_details_for && (
    !matchesSavedABN || (data.abn ?? '').trim() !== data.abn_details_for.trim()
  );
  const showsVerifiedABN = data.abn_verified === true && Boolean(data.abn?.trim()) && matchesSavedABN && !detailsForPreviousAbn;
  const unsaved = useUnsavedChangesGuard(
    { data, tfnInput, abnInput },
    { onSave: () => (isTFN ? saveTFNAndSuper() : saveABN()), saving: saving || checkingABN }
  );
  const markInitialClean = useRef(unsaved.markClean);
  useEffect(() => {
    markInitialClean.current({ data: initialData, tfnInput: '', abnInput: initialData.abn || '' });
  }, [initialData]);

  const isTFN = (data.payment_preference || '').toUpperCase() === 'TFN';
  const isABN = (data.payment_preference || '').toUpperCase() === 'ABN';
  const abnDigits = useMemo(() => onlyDigits(abnInput), [abnInput]);
  const tfnDigits = useMemo(() => onlyDigits(tfnInput), [tfnInput]);
  const abnValid = abnDigits.length === 11;
  const tfnValid = tfnDigits.length === 8 || tfnDigits.length === 9;

  const setField = (k: keyof ApiData, v: any) => setData((p) => ({ ...p, [k]: v }));

  const saveTFNAndSuper = async () => {
    if (!ownsScope()) return false;
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('tab', 'payment');
      fd.append('payment_preference', 'TFN');
      if (tfnInput) fd.append('tfn', tfnInput);
      if (data.super_fund_name != null) fd.append('super_fund_name', String(data.super_fund_name));
      if (data.super_usi != null) fd.append('super_usi', String(data.super_usi));
      if (data.super_member_number != null) fd.append('super_member_number', String(data.super_member_number));
      fd.append('submitted_for_verification', 'true');

      const res: ApiData = (await updateOnboardingForm(roleKey, fd as any)) as any;
      if (!ownsScope()) return false;
      setData(res || {});
      setTfnInput('');
      unsaved.markClean({ data: res || {}, tfnInput: '', abnInput });
      Alert.alert('Saved', 'TFN & Super saved.');
    } catch (err: any) {
      if (!ownsScope()) return false;
      const resp = err?.response?.data;
      if (resp && typeof resp === 'object') {
        setError(Object.entries(resp).map(([k, v]) => `${k}: ${(v as any[]).join(', ')}`).join('\n'));
      } else {
        setError(err?.message || 'Failed to save TFN details.');
      }
      return false;
    } finally {
      if (ownsScope()) setSaving(false);
    }
  };

  const saveABN = async () => {
    if (!ownsScope()) return false;
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('tab', 'payment');
      fd.append('payment_preference', 'ABN');
      fd.append('abn', abnInput.trim());
      if (data.super_fund_name != null) fd.append('super_fund_name', String(data.super_fund_name));
      if (data.super_usi != null) fd.append('super_usi', String(data.super_usi));
      if (data.super_member_number != null) fd.append('super_member_number', String(data.super_member_number));
      const res: ApiData = (await updateOnboardingForm(roleKey, fd as any)) as any;
      if (!ownsScope()) return false;
      setData(res || {});
      unsaved.markClean({ data: res || {}, tfnInput, abnInput });
      Alert.alert('Saved', 'ABN payment details saved.');
    } catch (err: any) {
      if (!ownsScope()) return false;
      const resp = err?.response?.data;
      if (resp && typeof resp === 'object') {
        setError(Object.entries(resp).map(([k, v]) => `${k}: ${(v as any[]).join(', ')}`).join('\n'));
      } else {
        setError(err?.message || 'Failed to save ABN details.');
      }
      return false;
    } finally {
      if (ownsScope()) setSaving(false);
    }
  };

  const checkABN = async () => {
    if (!ownsScope()) return false;
    setCheckingABN(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('tab', 'payment');
      fd.append('payment_preference', 'ABN');
      fd.append('abn', abnInput.trim());
      fd.append('submitted_for_verification', 'true');
      const res: ApiData = (await updateOnboardingForm(roleKey, fd as any)) as any;
      if (!ownsScope()) return false;
      setData(res || {});
      unsaved.markClean({ data: res || {}, tfnInput, abnInput });
      Alert.alert('ABN', 'ABN check queued.');
    } catch (err: any) {
      if (!ownsScope()) return false;
      const resp = err?.response?.data;
      if (resp && typeof resp === 'object') {
        setError(Object.entries(resp).map(([k, v]) => `${k}: ${(v as any[]).join(', ')}`).join('\n'));
      } else {
        setError(err?.message || 'Failed to check ABN.');
      }
    } finally {
      if (ownsScope()) setCheckingABN(false);
    }
  };

  const confirmABN = async () => {
    if (!ownsScope()) return false;
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('tab', 'payment');
      fd.append('payment_preference', 'ABN');
      fd.append('abn_entity_confirmed', 'true');
      const res: ApiData = (await updateOnboardingForm(roleKey, fd as any)) as any;
      if (!ownsScope()) return false;
      setData(res || {});
      unsaved.markClean({ data: res || {}, tfnInput, abnInput });
      Alert.alert('Saved', 'ABN confirmed.');
    } catch (err: any) {
      if (!ownsScope()) return false;
      const resp = err?.response?.data;
      if (resp && typeof resp === 'object') {
        setError(Object.entries(resp).map(([k, v]) => `${k}: ${(v as any[]).join(', ')}`).join('\n'));
      } else {
        setError(err?.message || 'Failed to confirm ABN.');
      }
    } finally {
      if (ownsScope()) setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <PaymentProfileHeading heading={heading} />

        <View style={styles.row}>
          <Button mode={isTFN ? 'contained' : 'outlined'} onPress={() => setField('payment_preference', 'TFN')} style={styles.flex}>TFN</Button>
          <Button mode={isABN ? 'contained' : 'outlined'} onPress={() => setField('payment_preference', 'ABN')} style={styles.flex}>ABN</Button>
        </View>

        {isTFN ? (
          <>
            <TextInput
              mode="outlined"
              label="TFN"
              accessibilityLabel="TFN"
              value={tfnInput}
              onChangeText={setTfnInput}
              placeholder={data.tfn_masked || 'Enter your TFN'}
            />
            {!tfnValid && tfnInput ? <HelperText type="error">TFN must be 8 or 9 digits.</HelperText> : null}
            <TextInput mode="outlined" label="Super Fund Name *" accessibilityLabel="Super fund name, required" value={data.super_fund_name || ''} onChangeText={(v) => setField('super_fund_name', v)} />
            <TextInput mode="outlined" label="USI *" accessibilityLabel="USI, required" value={data.super_usi || ''} onChangeText={(v) => setField('super_usi', v)} />
            <TextInput mode="outlined" label="Member Number *" accessibilityLabel="Member number, required" value={data.super_member_number || ''} onChangeText={(v) => setField('super_member_number', v)} />
            <Button
              mode="contained"
              onPress={saveTFNAndSuper}
              loading={saving}
              disabled={saving || (!tfnInput && !data.tfn_masked) || !(data.super_fund_name && data.super_usi && data.super_member_number)}
            >
              Save TFN & Super
            </Button>
          </>
        ) : null}

        {isABN ? (
          <>
            <TextInput mode="outlined" label="ABN" accessibilityLabel="ABN" value={abnInput} onChangeText={setAbnInput} />
            <HelperText type="info">11-digit Australian Business Number</HelperText>
            {!abnValid && abnInput ? <HelperText type="error">ABN must be 11 digits.</HelperText> : null}

            <View style={styles.row}>
              <Button mode={showsVerifiedABN ? "outlined" : "contained"} onPress={checkABN} loading={checkingABN} disabled={checkingABN || !abnInput.trim()} style={styles.flex}>
                Check ABN
              </Button>
              <Button mode="contained" onPress={confirmABN} loading={saving} disabled={saving || !data.abn_entity_name || !matchesSavedABN || detailsForPreviousAbn || !!data.abn_verified} style={styles.flex}>
                {showsVerifiedABN ? 'Confirmed' : 'Confirm ABN'}
              </Button>
            </View>

            {data.abn_entity_name ? (
              <View style={styles.abnBox}>
                {detailsForPreviousAbn ? (
                  <HelperText type="info">
                    These details are for a different ABN. Check the ABN you entered before confirming its details.
                  </HelperText>
                ) : null}
                <Text style={styles.abnText}>Entity: {data.abn_entity_name}</Text>
                {data.abn_entity_type ? <Text style={styles.abnText}>Type: {data.abn_entity_type}</Text> : null}
                {data.abn_status ? <Text style={styles.abnText}>Status: {data.abn_status}</Text> : null}
                <Text style={styles.abnText}>GST: {data.abn_gst_registered == null ? '-' : data.abn_gst_registered ? 'Yes' : 'No'}</Text>
              </View>
            ) : null}

            {data.abn_verification_note && matchesSavedABN ? (
              <HelperText type="info">{data.abn_verification_note}</HelperText>
            ) : null}
            {abnInput.trim() ? (
              <Chip mode="outlined" icon={showsVerifiedABN ? 'check-circle-outline' : 'information-outline'}>
                {showsVerifiedABN ? 'ABN verified' : 'ABN not verified'}
              </Chip>
            ) : null}

            <View style={styles.switchRow}>
              <Text>Add super details</Text>
              <Switch accessibilityLabel="Add super details" value={showSuperABN} onValueChange={setShowSuperABN} />
            </View>
            {showSuperABN ? (
              <>
                <TextInput mode="outlined" label="Super Fund Name" accessibilityLabel="Super fund name" value={data.super_fund_name || ''} onChangeText={(v) => setField('super_fund_name', v)} />
                <TextInput mode="outlined" label="USI" accessibilityLabel="USI" value={data.super_usi || ''} onChangeText={(v) => setField('super_usi', v)} />
                <TextInput mode="outlined" label="Member Number" accessibilityLabel="Member number" value={data.super_member_number || ''} onChangeText={(v) => setField('super_member_number', v)} />
              </>
            ) : null}

            <Button mode={showsVerifiedABN ? "contained" : "outlined"} onPress={saveABN} loading={saving} disabled={saving || !abnInput.trim()}>
              Save
            </Button>
          </>
        ) : null}

        {error ? <HelperText type="error">{error}</HelperText> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { fontWeight: '700', color: colors.textStrong },
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  abnBox: { borderWidth: 1, borderColor: colors.divider, borderRadius: 12, padding: 10, backgroundColor: colors.surfaceBg, gap: 2 },
  abnText: { color: themed('#374151', colors.textSecondary) },
});

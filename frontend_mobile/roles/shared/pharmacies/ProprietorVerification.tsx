import React, { useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { ActivityIndicator, Button, Checkbox, HelperText, Text, TextInput } from 'react-native-paper';
import { confirmPharmacyProprietor, getPharmacyById, proprietorRequestIsCurrent,
  type PharmacyProprietorInput, type PharmacyProprietorStatus } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { useNetInfo } from '@react-native-community/netinfo';
import { colors, radius, space } from '@/constants/tokens';
import { Button as ActionButton } from '@/components/ui';

export function ProprietorFields({ value, onChange, disabled = false }: {
  value: PharmacyProprietorInput; onChange: (value: PharmacyProprietorInput) => void; disabled?: boolean;
}) {
  return <View style={{ gap: 12, marginTop: 20 }}>
    <Text variant="titleMedium">Proprietor pharmacist</Text>
    <Text>You can finish pharmacy setup without a nomination. Before public pharmacist advertising, the current proprietor must have mobile confirmation and current AHPRA verification. We send a separate confirmation SMS when someone else nominates them.</Text>
    <Checkbox.Item label="I am the proprietor pharmacist" status={value.self_nominated ? 'checked' : 'unchecked'} disabled={disabled}
      onPress={() => onChange({ ...value, self_nominated: !value.self_nominated })} />
    {value.self_nominated ? <Text>Your name, pharmacist registration and verified mobile come from your own account. Selecting this confirms that you are the proprietor.</Text> : <>
      <TextInput mode="outlined" label="Proprietor first name *" value={value.first_name || ''} disabled={disabled} onChangeText={first_name => onChange({ ...value, first_name })} />
      <TextInput mode="outlined" label="Proprietor last name *" value={value.last_name || ''} disabled={disabled} onChangeText={last_name => onChange({ ...value, last_name })} />
      <TextInput mode="outlined" label="Proprietor Australian mobile *" keyboardType="phone-pad" value={value.mobile_number || ''} disabled={disabled} onChangeText={mobile_number => onChange({ ...value, mobile_number })} />
      <TextInput mode="outlined" label="Proprietor AHPRA number *" placeholder="PHA0001234567" autoCapitalize="characters" value={value.ahpra_number || ''} disabled={disabled} onChangeText={ahpra_number => onChange({ ...value, ahpra_number })} />
    </>}
  </View>;
}

type MarketplaceReviewProfile = Awaited<ReturnType<typeof getPharmacyById>> & { marketplace_rereview_required_at?: string | null };

function unavailable(error: any) {
  return [401, 403, 404].includes(error?.status ?? error?.response?.status);
}

function message(error: any) {
  const status = error?.status ?? error?.response?.status;
  if (status === 401) return 'Your session expired. Sign in again to view proprietor details.';
  if (status === 403 || status === 404) return 'You no longer have access to this pharmacy’s proprietor details. If you think this is a mistake, contact the pharmacy’s owner or admin.';
  const detail = error?.payload ?? error?.response?.data;
  return typeof detail?.detail === 'string' ? detail.detail : Array.isArray(detail) ? detail.join(' ') : error?.message || 'The check could not finish. Please retry.';
}

type Props = { pharmacyId: string | number; onAddProprietor?: () => void };
type VerificationState = {
  scope: string;
  loading: boolean;
  record: PharmacyProprietorStatus | null;
  error: string;
  allowed: boolean;
  editIsCurrent: (() => boolean) | null;
  marketplaceReviewIsCurrent: (() => boolean) | null;
};

const initialVerification = (scope: string): VerificationState => ({
  scope, loading: true, record: null, error: '', allowed: true, editIsCurrent: null, marketplaceReviewIsCurrent: null,
});
const unavailableRead = 'Couldn’t load proprietor status. Reload to check again.';

export function ProprietorVerification({ pharmacyId, onAddProprietor }: Props) {
  const { user } = useAuth();
  return <ProprietorVerificationForAccount key={`${user?.id ?? 'signed-out'}:${pharmacyId}`} pharmacyId={pharmacyId} onAddProprietor={onAddProprietor} />;
}

function ProprietorVerificationForAccount({ pharmacyId, onAddProprietor }: Props) {
  const network = useNetInfo(), focused = useIsFocused();
  const offline = network.isConnected === false || network.isInternetReachable === false;
  const scope = String(pharmacyId), active = useRef(scope), mounted = useRef(true), pending = useRef(false), sequence = useRef(0);
  active.current = scope;
  const [state, setState] = useState(initialVerification(scope));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!busy && !state.loading) return;
    const timer = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, [busy, state.loading, scope]);
  const controller = useRef<AbortController | null>(null);
  const refresh = async () => {
    if (pending.current || !mounted.current || active.current !== scope) return;
    const serial = ++sequence.current, sameSession = proprietorRequestIsCurrent();
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    setState(previous => ({ ...previous, scope, loading: true, error: '' }));
    try {
      const pharmacy = await getPharmacyById(pharmacyId, abort.signal) as MarketplaceReviewProfile;
      if (!mounted.current || active.current !== scope || serial !== sequence.current || !sameSession()) return;
      if (String(pharmacy?.id) !== scope) {
        setState({ ...initialVerification(scope), loading: false, error: unavailableRead });
        return;
      }
      const allowed = pharmacy.can_edit === true;
      const editIsCurrent = allowed ? sameSession : null;
      const pendingAt = pharmacy.marketplace_rereview_required_at;
      const marketplaceReviewIsCurrent = typeof pendingAt === 'string' && Number.isFinite(Date.parse(pendingAt)) ? editIsCurrent : null;
      setState({ scope, loading: false, record: allowed ? pharmacy.proprietor || null : null, allowed, editIsCurrent, marketplaceReviewIsCurrent,
        error: allowed ? '' : 'You no longer have access to this pharmacy’s proprietor details. If you think this is a mistake, contact the pharmacy’s owner or admin.' });
    } catch (error) {
      if (mounted.current && active.current === scope && serial === sequence.current && sameSession() && !abort.signal.aborted)
        setState({ ...initialVerification(scope), loading: false, allowed: !unavailable(error),
          error: unavailable(error) ? message(error) : unavailableRead });
    }
  };
  useEffect(() => {
    mounted.current = true; pending.current = false; setBusy(false); setCode('');
    return () => { mounted.current = false; sequence.current += 1; controller.current?.abort(); };
  }, [scope]);
  useEffect(() => {
    if (!focused) return;
    void refresh();
    const listener = AppState.addEventListener('change', nextState => { if (nextState === 'active') void refresh(); });
    return () => listener.remove();
  }, [focused, scope]);
  const run = async (operation: 'send_sms' | 'confirm_sms' | 'recheck_ahpra') => {
    if (pending.current || !mounted.current || active.current !== scope || state.scope !== scope || !state.record || !state.allowed) return;
    if (offline) { setState(previous => ({ ...previous, error: 'Reconnect before sending a confirmation request.' })); return; }
    const nominationId = state.record.id, serial = ++sequence.current, sameSession = proprietorRequestIsCurrent();
    pending.current = true; setBusy(true); setState(previous => ({ ...previous, error: '' }));
    try {
      const record = await confirmPharmacyProprietor(pharmacyId, nominationId, operation, operation === 'confirm_sms' ? code : undefined);
      if (!mounted.current || active.current !== scope || serial !== sequence.current || !sameSession()) return;
      setState(previous => ({ ...previous, scope, loading: false, record, allowed: true, error: '' }));
      if (record.confirmed_at) setCode('');
    } catch (error) {
      if (mounted.current && active.current === scope && serial === sequence.current && sameSession()) {
        const denied = unavailable(error);
        if (denied) setCode('');
        setState(previous => ({ ...previous, record: denied ? null : previous.record, allowed: !denied,
          editIsCurrent: denied ? null : previous.editIsCurrent,
          marketplaceReviewIsCurrent: denied ? null : previous.marketplaceReviewIsCurrent, error: message(error) }));
      }
    } finally {
      if (mounted.current && active.current === scope && serial === sequence.current) { pending.current = false; setBusy(false); }
    }
  };
  const current = state.scope === scope ? state : initialVerification(scope);
  const record = current.record;
  const recoveryHeading = useRef<React.ComponentRef<typeof View>>(null);
  const restoreFocus = useRef(false);
  const readStatus = () => {
    const activeControl = Platform.OS === 'web' && typeof document !== 'undefined' ? document.activeElement : null;
    restoreFocus.current = Boolean(activeControl?.matches(':focus-visible'));
    void refresh();
  };
  useEffect(() => {
    if (current.loading || !restoreFocus.current) return;
    restoreFocus.current = false;
    // Restore browser keyboard position after the status control unmounts,
    // unless the worker moved on while the read was pending.
    if (Platform.OS === 'web' && document.activeElement === document.body) recoveryHeading.current?.focus();
  }, [current.loading]);
  const canAdd = Boolean(onAddProprietor && focused && !current.loading && !current.error && !record && current.editIsCurrent?.());
  const addProprietor = () => {
    if (canAdd && mounted.current && active.current === scope && current.editIsCurrent?.()) onAddProprietor?.();
  };
  return <View style={styles.card}>
    <View ref={recoveryHeading} {...(Platform.OS === 'web' ? { tabIndex: -1, role: 'region', accessibilityLabel: 'Proprietor confirmation status' } as const : {})}>
      <Text accessibilityRole="header" variant="titleMedium">Proprietor confirmation</Text>
    </View>
    {slow && <Text accessibilityLiveRegion="polite">This is taking longer than usual. Please keep this page open.</Text>}
    {current.loading ? <ActivityIndicator accessibilityLabel="Loading proprietor confirmation" /> : <>
      {current.error ? <Text accessibilityRole="alert" style={styles.error}>{current.error}</Text> : null}
      {current.allowed && current.marketplaceReviewIsCurrent?.() && <View style={{ gap: 4 }}><Text variant="titleSmall">Marketplace review</Text><Text accessibilityLiveRegion="polite">New trades for ordinary goods are paused for this pharmacy while your updated details are reviewed. You can still message and arrange pickups for existing agreements.</Text></View>}
      {current.allowed && record ? <>
        <Text>{record.first_name} {record.last_name} · {record.ahpra_number}</Text>
        <Text accessibilityLiveRegion="polite">{record.verified ? 'Proprietor confirmation and AHPRA check complete.' : 'Proprietor checks are incomplete.'}</Text>
        {record.public_pharmacist_advertising && <Text accessibilityLiveRegion="polite">
          {record.public_pharmacist_advertising.state.replaceAll('_', ' ')}: {record.public_pharmacist_advertising.detail}
        </Text>}
        <Text>AHPRA: {record.ahpra_status.replace('_', ' ')}. {record.ahpra_note}</Text>
        <Text>Proprietor consent: {record.confirmed_at ? 'Confirmed' : 'Awaiting SMS confirmation'}.</Text>
        {!record.confirmed_at && <>
          <Text>The SMS goes to {record.mobile_number}. Ask the proprietor to review the pharmacy name and provide the confirmation code only if the nomination is correct. This is separate from their account sign-in code.</Text>
          {record.sms_status === 'failed' && <HelperText type="error" visible>The SMS could not be sent. The proprietor remains unconfirmed; retry when delivery is available.</HelperText>}
          {record.retry_after_seconds > 0 && <Text>Wait about {record.retry_after_seconds} seconds before resending, then refresh the status.</Text>}
          {record.locked_until && <HelperText type="error" visible>Too many incorrect codes. Retry after {new Date(record.locked_until).toLocaleString()}.</HelperText>}
          <TextInput mode="outlined" label="Proprietor confirmation code" value={code} keyboardType="number-pad" maxLength={6} disabled={busy} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} />
          <Button disabled={busy || code.length !== 6} onPress={() => void run('confirm_sms')}>Confirm code</Button>
          <Button disabled={busy} onPress={() => void run('send_sms')}>Send confirmation SMS</Button>
        </>}
        {!record.verified && <Button disabled={busy} onPress={() => void run('recheck_ahpra')}>Recheck AHPRA</Button>}
      </> : !current.error && <>
        <Text accessibilityLiveRegion="polite" variant="bodyMedium">No proprietor pharmacist has been added.</Text>
        <Text variant="bodyMedium">Public pharmacist advertising needs a verified proprietor. Setup, internal staffing and private drafts are still available.</Text>
        {!onAddProprietor && current.editIsCurrent?.() ? <Text variant="bodyMedium">Add the proprietor details above, then save the pharmacy.</Text> : null}
        {canAdd && <ActionButton variant="outlined" label="Add proprietor details" onPress={addProprietor} />}
      </>}
      {current.allowed && (current.error && !record ? (
        <ActionButton variant="outlined" label="Reload proprietor status" onPress={readStatus} />
      ) : (
        <Button disabled={busy} onPress={readStatus}>Refresh status</Button>
      ))}
      {busy && <Text accessibilityLiveRegion="polite">Checking…</Text>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  card: { padding: space.lg, gap: space.md, marginVertical: space.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, backgroundColor: colors.surfaceBg },
  error: { color: colors.status.red.fg },
});

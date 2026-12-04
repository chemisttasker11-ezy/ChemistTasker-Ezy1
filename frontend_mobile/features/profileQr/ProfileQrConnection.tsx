import React, { useEffect, useRef, useState } from 'react';
import { Button, Text } from 'react-native-paper';
import { randomUUID } from 'expo-crypto';
import { applyProfileQr, inviteProfileQr, type ProfileQrActionResult, type ProfileQrApplicationInput, type ProfileQrResolution } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '@/utils/authSession';
import { ActionButtons, DataRow, Field, InfoNote, Section } from '../parity/ParityUI';
import { profileQrError } from './code';
import { finishPendingProfileQr, loadPendingProfileQr, ProfileQrStorageError, savePendingProfileQr, type PendingProfileQr } from './pending';

type Props = {
  accountId: number;
  token?: string;
  profile?: ProfileQrResolution;
  recovery?: PendingProfileQr;
  isCurrent: () => boolean;
  canInteract: () => boolean;
  onPendingChange: (pending: boolean) => void;
};

function matchesRequest(value: ProfileQrActionResult, intent: PendingProfileQr): boolean {
  return !!value && value.kind === (intent.kind === 'worker' ? 'invitation' : 'application')
    && Number.isSafeInteger(value.id) && value.id > 0
    && value.pharmacy_id === intent.request.pharmacy_id
    && typeof value.status === 'string' && /^[A-Z_]{1,16}$/.test(value.status)
    && typeof value.replayed === 'boolean';
}

export default function ProfileQrConnection({ accountId, token, profile, recovery, isCurrent, canInteract, onPendingChange }: Props) {
  const [pharmacyId, setPharmacyId] = useState<number | undefined>(recovery?.request.pharmacy_id ?? (profile?.pharmacies.length === 1 ? profile.pharmacies[0].id : undefined));
  const [form, setForm] = useState<ProfileQrApplicationInput>({});
  const [initializing, setInitializing] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState<PendingProfileQr | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ProfileQrActionResult | null>(null);
  const inFlight = useRef(false);
  const request = useRef<PendingProfileQr | null>(null);
  const generation = useRef(getSessionGeneration());
  const alive = useRef(true);
  const current = () => alive.current && isCurrent() && generation.current === getSessionGeneration();
  useEffect(() => {
    alive.current = true;
    void (async () => {
      try {
        const previous = await loadPendingProfileQr(accountId, current);
        if (!current()) return;
        if (previous) {
          request.current = previous; setSaved(previous); setPharmacyId(previous.request.pharmacy_id);
          setForm(previous.request.application ?? {}); setPending(true); onPendingChange(true);
        }
      } catch (cause) {
        if (!current()) return;
        setBlocked(true); onPendingChange(true);
        setError(cause instanceof ProfileQrStorageError ? cause.message : 'The saved request could not be loaded safely. Reopen Profile QR to try again.');
      } finally { if (current()) setInitializing(false); }
    })();
    // Unmount is not a cancellation of a submitted server operation. Its exact
    // request remains encrypted for this login until an authoritative response.
    return () => { alive.current = false; };
  }, [accountId]);
  const submit = async () => {
    if (!pharmacyId || inFlight.current || initializing || blocked || !current() || !canInteract()) return;
    if (!request.current && (!token || !profile || recovery)) return;
    inFlight.current = true; setBusy(true); setError('');
    try {
      request.current ??= { kind: profile!.kind, request: { token: token!, pharmacy_id: pharmacyId, request_id: randomUUID(),
        ...(profile!.kind === 'pharmacy' ? { application: Object.fromEntries(Object.entries(form).filter(([, value]) => typeof value === 'string' && value.trim()).map(([key, value]) => [key, (value as string).trim()])) } : {}) } };
      setPending(true); onPendingChange(true);
      const intent = await savePendingProfileQr(accountId, request.current, current);
      if (!current()) return;
      request.current = intent; setSaved(intent);
      // Do not begin a network mutation after a storage wait outlives focus.
      if (!canInteract()) return;
      const value = intent.kind === 'worker' ? await inviteProfileQr(intent.request) : await applyProfileQr(intent.request);
      if (!current()) return;
      if (!matchesRequest(value, intent)) throw new Error('The connection response could not be confirmed.');
      await finishPendingProfileQr(accountId, intent.request.request_id, current);
      if (!current()) return;
      setResult(value); setPending(false); onPendingChange(false); request.current = null;
    } catch (cause: any) {
      if (!current()) return;
      // A transport/server failure has an unknown outcome; preserve the exact request.
      const status = cause?.status ?? cause?.response?.status;
      if (status >= 400 && status < 500 && status !== 408 && status !== 429 && request.current) {
        try {
          await finishPendingProfileQr(accountId, request.current.request.request_id, current);
          if (!current()) return;
          request.current = null; setSaved(null); setPending(false); onPendingChange(false);
        } catch {
          if (current()) setError('The response arrived, but the saved request could not be cleared safely. Retry to confirm the same request.');
          return;
        }
      }
      setError(cause instanceof ProfileQrStorageError ? cause.message : profileQrError(cause));
    } finally { inFlight.current = false; if (current()) setBusy(false); }
  };
  const isInvite = (saved?.kind ?? recovery?.kind ?? profile?.kind) === 'worker';
  const showProfile = !!profile && !recovery && (!saved || (saved.request.token === token && saved.kind === profile.kind));
  const fields = [
    ['first_name', 'First name'], ['last_name', 'Last name'], ['username', 'Username'],
    ['mobile_number', 'Mobile number'], ['date_of_birth', 'Date of birth (YYYY-MM-DD)'],
  ] as const;
  return <Section title={recovery || !showProfile ? 'Saved connection request' : isInvite ? 'Invite this worker' : 'Apply to this pharmacy'}>
    {showProfile ? <DataRow title={profile!.profile.display_name} subtitle={profile!.profile.role.replaceAll('_', ' ')} /> :
      <InfoNote title="Recover your request">Retry confirms your saved request using your current account permissions. No profile details are kept in this recovery view.</InfoNote>}
    {result ? <InfoNote title={isInvite ? 'Invitation sent' : 'Application submitted'}>
      {isInvite ? 'The invitation is addressed to this worker. They must accept it before joining your favourites.' : 'The pharmacy can now review your application. Approval is required before you join its favourites.'}
      <Text selectable>Reference {result.id} · {result.status.replaceAll('_', ' ')}</Text>
    </InfoNote> : <>
      {initializing ? <Text>Loading saved request…</Text> : null}
      {showProfile ? <Text>Choose the pharmacy for this connection.</Text> : null}
      {showProfile ? profile!.pharmacies.map(pharmacy => <Button key={pharmacy.id} testID={`profile-qr-pharmacy-${pharmacy.id}`} disabled={busy || pending || initializing || blocked}
        mode={pharmacyId === pharmacy.id ? 'contained-tonal' : 'outlined'} accessibilityRole="radio"
        accessibilityState={{ checked: pharmacyId === pharmacy.id }} onPress={() => setPharmacyId(pharmacy.id)}>
        {pharmacy.name} · {pharmacy.suburb} {pharmacy.state}
      </Button>) : null}
      {!isInvite && showProfile ? <>
        <InfoNote title="Your application details">Your existing private profile details are used. Complete any missing details below if requested. They are sent only with your application to the selected pharmacy.</InfoNote>
        {fields.map(([key, label]) => <Field key={key} label={`${label} (if missing from your profile)`} value={form[key] ?? ''}
          onChangeText={value => setForm(previous => ({ ...previous, [key]: value }))} disabled={busy || pending || initializing || blocked}
          keyboardType={key === 'mobile_number' ? 'phone-pad' : 'default'} />)}
      </> : null}
      {pending ? <InfoNote title="Awaiting confirmation">Retry sends the same request. Its details are saved securely on this device until the outcome is confirmed or you sign out.</InfoNote> : null}
      {error ? <Text selectable accessibilityRole="alert">{error}</Text> : null}
      {!initializing && recovery && !pending ? <Text>Review your memberships and applications, or scan a current profile QR to start another connection.</Text> : null}
      <ActionButtons><Button testID="profile-qr-submit" mode="contained" disabled={busy || initializing || blocked || !pharmacyId || (!!recovery && !pending)} loading={busy} onPress={() => void submit()}>
        {pending ? 'Retry connection request' : isInvite ? 'Send favourite invitation' : 'Submit favourite application'}
      </Button></ActionButtons>
    </>}
  </Section>;
}

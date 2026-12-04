import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Button, Checkbox, Text } from 'react-native-paper';
import Svg, { Path, Rect } from 'react-native-svg';
import { createProfileQr, getProfileQr, rotateProfileQr, updateProfileQr, type ProfileQrKind, type ProfileQrOwn } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '@/utils/authSession';
import { ActionButtons, InfoNote, Section } from '../parity/ParityUI';
import { buildQrMatrix } from '../parity/ShareQr';
import { profileQrError, profileQrUrl } from './code';

export default function OwnProfileQr({ canInteract }: { canInteract: () => boolean }) {
  const generation = useRef(getSessionGeneration());
  const lifetime = useRef(0);
  const alive = useRef(true);
  const requestedKind = useRef<ProfileQrKind | undefined>(undefined);
  const currentOwn = useRef<ProfileQrOwn | null>(null);
  const consentSequence = useRef(0);
  const activeConsent = useRef<number | null>(null);
  const inFlight = useRef(false);
  const [kind, setKind] = useState<ProfileQrKind | undefined>();
  const [own, setOwn] = useState<ProfileQrOwn | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [rotateConsent, setRotateConsent] = useState<number | null>(null);
  const { width } = useWindowDimensions();
  const current = useCallback((token: number) => alive.current && token === lifetime.current && generation.current === getSessionGeneration(), []);
  const loaded = useCallback((value: ProfileQrOwn) => { currentOwn.current = value; setOwn(value); setSelected(value.pharmacy_ids); }, []);
  const load = useCallback(async () => {
    if (!alive.current || generation.current !== getSessionGeneration() || requestedKind.current !== kind || inFlight.current) return;
    const token = ++lifetime.current;
    currentOwn.current = null; activeConsent.current = null; setRotateConsent(null);
    setLoading(true); setError(''); setOwn(null); setMessage('');
    try { const value = await getProfileQr(kind); if (current(token)) loaded(value); }
    catch (cause) { if (current(token)) setError(profileQrError(cause)); }
    finally { if (current(token)) setLoading(false); }
  }, [kind, current, loaded]);
  useEffect(() => {
    alive.current = true; void load();
    return () => { alive.current = false; lifetime.current++; currentOwn.current = null; activeConsent.current = null; };
  }, [load]);

  const selectKind = (value: ProfileQrKind) => {
    if (!own || own !== currentOwn.current || value === own.kind || inFlight.current || !current(lifetime.current) || !canInteract()) return;
    requestedKind.current = value; currentOwn.current = null; activeConsent.current = null; lifetime.current++;
    setRotateConsent(null); setOwn(null); setLoading(true); setKind(value);
  };
  const replaceCode = () => {
    if (!own || own !== currentOwn.current || inFlight.current || !current(lifetime.current) || !canInteract()) return;
    activeConsent.current = ++consentSequence.current;
    setRotateConsent(activeConsent.current);
  };
  const keepCode = (consent: number) => {
    if (activeConsent.current !== consent) return;
    activeConsent.current = null; setRotateConsent(null);
  };

  const change = async (action: 'create' | 'save' | 'toggle' | 'rotate', consent?: number | null) => {
    if (!own || own !== currentOwn.current || inFlight.current || !current(lifetime.current) || !canInteract()) return;
    if (action === 'rotate' && (consent == null || activeConsent.current !== consent)) return;
    const token = lifetime.current;
    // Revoking/replacing the visible choice invalidates retained confirmation
    // handlers synchronously, before any request or React rerender.
    activeConsent.current = null; setRotateConsent(null);
    inFlight.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const value = action === 'create' ? await createProfileQr(own.kind)
        : action === 'rotate' ? await rotateProfileQr(own.kind)
        : await updateProfileQr({ kind: own.kind, ...(action === 'toggle' ? { enabled: !own.enabled } : { pharmacy_ids: selected }) });
      if (!current(token)) return;
      loaded(value);
      setMessage(action === 'rotate' ? 'Your new profile code is ready. The previous code is no longer valid.' : action === 'save' ? 'Pharmacies shared by your code updated.' : action === 'create' ? 'Your profile code is ready.' : value.enabled ? 'Your profile code is enabled.' : 'Your profile code is disabled.');
    } catch (cause) { if (current(token)) setError(profileQrError(cause)); }
    finally { inFlight.current = false; if (current(token)) setBusy(false); }
  };
  const target = own?.enabled && (own.kind === 'worker' || own.pharmacy_ids.length) ? profileQrUrl(own.token) : null;
  const matrix = useMemo(() => buildQrMatrix(target), [target]);
  const size = Math.min(260, Math.max(120, width - 100));
  return <Section title="My profile QR" description="Keep the same code across devices. Sharing a code never adds a membership automatically.">
    {loading ? <Text>Loading your profile code…</Text> : null}
    {error ? <><Text selectable accessibilityRole="alert">{error}</Text><Button disabled={busy} onPress={() => void load()}>Retry profile code</Button></> : null}
    {own ? <>
      {own.available_kinds.length > 1 ? <ActionButtons>{own.available_kinds.map(value => <Button key={value} disabled={busy}
        mode={own.kind === value ? 'contained-tonal' : 'outlined'} onPress={() => selectKind(value)}>
        {value === 'worker' ? 'My worker code' : 'My pharmacy code'}
      </Button>)}</ActionButtons> : null}
      <InfoNote title={own.kind === 'worker' ? 'Receive a favourite invitation' : 'Receive favourite applications'}>
        {own.kind === 'worker' ? 'An authorized owner or manager can scan your code and invite you to a pharmacy’s favourites. You choose whether to accept.' : 'Workers can scan your code and apply to a pharmacy you choose below. You review each application before membership is added.'}
      </InfoNote>
      {!own.token ? <Button mode="contained" disabled={busy} loading={busy} onPress={() => void change('create')}>Create my profile QR</Button> : <>
        {own.kind === 'pharmacy' ? <View>
          <Text>Select the pharmacies workers may apply to through your code.</Text>
          {own.eligible_pharmacies.map(pharmacy => <Checkbox.Item key={pharmacy.id} label={`${pharmacy.name} · ${pharmacy.suburb} ${pharmacy.state}`}
            status={selected.includes(pharmacy.id) ? 'checked' : 'unchecked'} disabled={busy}
            onPress={() => setSelected(values => values.includes(pharmacy.id) ? values.filter(id => id !== pharmacy.id) : [...values, pharmacy.id])} />)}
          <Button mode="outlined" disabled={busy} loading={busy} onPress={() => void change('save')}>Save shared pharmacies</Button>
          {!own.pharmacy_ids.length ? <Text>No pharmacy is shared yet. Select and save one to make this code available to workers.</Text> : null}
        </View> : null}
        {matrix ? <Svg accessibilityLabel="Permanent profile QR code" accessibilityRole="image" style={{ alignSelf: 'center' }}
          width={size} height={size} viewBox={`0 0 ${matrix.count} ${matrix.count}`}>
          <Rect width="100%" height="100%" fill="white" /><Path d={matrix.path} fill="black" />
        </Svg> : null}
        {!own.enabled ? <Text>Your code is disabled. Previously shared copies will not resolve.</Text> : null}
        <ActionButtons>
          <Button disabled={busy} onPress={() => void change('toggle')}>{own.enabled ? 'Disable my code' : 'Enable my code'}</Button>
          <Button disabled={busy} onPress={replaceCode}>Replace my code</Button>
        </ActionButtons>
        {rotateConsent !== null ? <><InfoNote title="Replace this code?" tone="warning">
          Previously shared copies will stop working. Keep your current code unless you want to revoke those copies.
        </InfoNote><ActionButtons><Button disabled={busy} onPress={() => void change('rotate', rotateConsent)}>Confirm replacement</Button><Button disabled={busy} onPress={() => keepCode(rotateConsent)}>Keep current code</Button></ActionButtons></> : null}
      </>}
    </> : null}
    {message ? <Text selectable accessibilityRole="alert">{message}</Text> : null}
  </Section>;
}

import React, { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, RadioButton, Text, TextInput } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { RootPageHeader } from '@/components/RootPageHeader';
import { attendance } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { colors, themed } from '@/constants/tokens';

type Pharmacy = { id: number; name: string; timezone: string };
type ClientKind = 'NATIVE_OFFLINE' | 'WEB_ONLINE';
// A code is only ever shown with the pharmacy, name and type of the authorization that issued it.
type Receipt = { code: string; expiresAt: number; pharmacyId: string; deviceName: string; clientKind: ClientKind };
export default function KioskLinkPrompt() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ source?: string; pharmacy_id?: string; authorization_id?: string; device_name?: string }>();
  const generation = getSessionGeneration();
  // A shared route can remain mounted across same-role account changes. A new
  // authenticated session owns a fresh form; old pairing secrets never render.
  return user ? <KioskLinkForm key={`${user.id}:${generation}:${params.authorization_id || ''}:${params.pharmacy_id || ''}:${params.device_name || ''}:${params.source || ''}`}
    generation={generation} /> : <SafeAreaView><Text>Sign in to manage terminal pairing.</Text></SafeAreaView>;
}

export function KioskLinkForm({ generation }: { generation: number }) {
  const router = useRouter();
  const mounted = useRef(true);
  const issuing = useRef(false);
  // Only the latest notice read or code request may commit a receipt; an earlier authorization's answer is dropped.
  const receiptRequest = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && getSessionGeneration() === generation;
  const params = useLocalSearchParams<{ source?: string; pharmacy_id?: string; device_name?: string; authorization_id?: string }>();
  const prompted = params.source === 'kiosk';
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [selected, setSelected] = useState('');
  const [deviceName, setDeviceName] = useState(params.device_name || 'Front counter');
  const [clientKind, setClientKind] = useState<ClientKind>('NATIVE_OFFLINE');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [noticeError, setNoticeError] = useState<'expired' | 'missing' | 'temporary' | null>(null);
  const [noticeRetry, setNoticeRetry] = useState(0);
  useEffect(() => {
    if (!prompted) { setLoading(false); return; }
    let active = true;
    setLoading(true); setError(null);
    attendance.getKioskPairingOptions().then((data) => {
      if (!active || !current()) return;
      const rows: Pharmacy[] = data.pharmacies || [];
      setPharmacies(rows);
      const requested = rows.find(p => String(p.id) === params.pharmacy_id);
      if (params.pharmacy_id && !requested) {
        setError('You do not have terminal-management access to the pharmacy in this link.');
        setSelected('');
      } else if (!params.authorization_id) setSelected(requested ? String(requested.id) : rows.length === 1 ? String(rows[0].id) : '');
    }).catch(() => { if (active && current()) setError('Unable to load your pharmacies. Try again.'); })
      .finally(() => { if (active && current()) setLoading(false); });
    return () => { active = false; };
  }, [prompted, params.pharmacy_id, params.authorization_id, refresh]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!params.authorization_id) return;
    let active = true;
    const request = ++receiptRequest.current;
    setNoticeError(null);
    attendance.getNoticeCode('pairing', params.authorization_id).then(data => {
      if (!active || !current() || request !== receiptRequest.current) return;
      const issued = { pharmacyId: String(data.pharmacy_id), deviceName: data.device_name || 'Front counter', clientKind: data.client_kind || 'NATIVE_OFFLINE' };
      setSelected(issued.pharmacyId); setDeviceName(issued.deviceName); setClientKind(issued.clientKind);
      const readAt = Date.now();
      const expiry = Date.parse(data.expires_at || '');
      if (!Number.isFinite(expiry) || expiry <= readAt) {
        setNoticeError('expired');
        return;
      }
      setNow(readAt);
      setReceipt({ ...issued, code: data.code, expiresAt: expiry });
    }).catch((failure: { status?: number } | null) => {
      if (active && current() && request === receiptRequest.current) setNoticeError([403, 404, 410].includes(failure?.status ?? 0) ? 'missing' : 'temporary');
    });
    return () => { active = false; };
  }, [params.authorization_id, noticeRetry]);
  const pharmacy = pharmacies.find(p => String(p.id) === selected);
  const receiptPharmacy = receipt && pharmacies.find(p => String(p.id) === receipt.pharmacyId);
  const expired = !!receipt && (!Number.isFinite(receipt.expiresAt) || now >= receipt.expiresAt);
  const createCode = async () => {
    if (!current() || issuing.current || !pharmacy || !deviceName.trim()) return;
    issuing.current = true;
    const request = ++receiptRequest.current;
    const issued = { pharmacyId: String(pharmacy.id), deviceName: deviceName.trim(), clientKind };
    setSaving(true); setError(null);
    try {
      const data = await attendance.createKioskPairingCode(pharmacy.id, issued.deviceName, 'mobile', issued.clientKind);
      if (!current() || request !== receiptRequest.current) return;
      setReceipt({ ...issued, code: String(data.pairing_code), expiresAt: Date.now() + data.expires_in_seconds * 1000 });
    } catch (e: any) { if (current()) setError(e?.response?.data?.error || e?.message || 'Unable to create a pairing code.'); }
    finally { if (current()) { issuing.current = false; setSaving(false); } }
  };
  return <SafeAreaView style={styles.page} edges={['left', 'right', 'bottom']}>
    <RootPageHeader title="Connect a terminal" disabled={saving} />
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text variant="headlineMedium" style={styles.heading}>Connect a terminal</Text>
    {!prompted ? <View style={{ gap: 14 }}>
      <Text style={styles.body}>1. On the pharmacy computer, open ChemistTasker attendance terminal setup.</Text>
      <Text style={styles.body}>2. Scan its setup QR with your phone camera and open the link in ChemistTasker.</Text>
      <Text style={styles.body}>3. Confirm the pharmacy and terminal name here, then enter the single-use code on the computer. Both devices must use the same ChemistTasker service.</Text>
    </View> : <>
      <Text style={styles.body}>Choose the pharmacy where this terminal will record attendance. Each terminal belongs to one pharmacy.</Text>
      {loading && <ActivityIndicator accessibilityLabel="Loading authorized pharmacies" />}
      {error && <View accessibilityLiveRegion="polite"><Text style={styles.error}>{error}</Text><Button onPress={() => setRefresh(v => v + 1)}>Retry</Button></View>}
      {noticeError && <View accessibilityLiveRegion="polite">
        <Text style={styles.error}>{noticeError === 'expired' ? 'Expired' : noticeError === 'missing' ? 'This pairing code is unavailable or expired.'
          : 'We couldn’t load the pairing code. Try again.'}</Text>
        {noticeError === 'temporary' && <Button mode="outlined" contentStyle={styles.button}
          onPress={() => setNoticeRetry(value => value + 1)}>Retry code</Button>}
      </View>}
      {(noticeError === 'missing' || noticeError === 'expired' || (expired && !!params.authorization_id)) && <Button mode="outlined" contentStyle={styles.button}
        onPress={() => router.replace('/kiosk-link')}>Open terminal setup instructions</Button>}
      {!loading && pharmacies.length === 0 && !error && <Text>No pharmacies are available. Ask the owner to grant terminal-management access.</Text>}
      <RadioButton.Group value={selected} onValueChange={value => { setSelected(value); setReceipt(null); }}>
        {pharmacies.map(p => <Card key={p.id} style={[styles.pharmacy, selected === String(p.id) && styles.selected]}>
          <RadioButton.Item label={p.name} value={String(p.id)} disabled={saving} />
          <Text style={styles.zone}>{p.timezone}</Text>
        </Card>)}
      </RadioButton.Group>
      <Text variant="titleMedium">Terminal type</Text>
      <RadioButton.Group value={clientKind} onValueChange={value => { setClientKind(value as ClientKind); setReceipt(null); }}>
        <RadioButton.Item label="Desktop app with offline attendance" value="NATIVE_OFFLINE" disabled={saving} />
        <RadioButton.Item label="Web browser with online attendance" value="WEB_ONLINE" disabled={saving} />
      </RadioButton.Group>
      <Text>The code only works with this terminal type.</Text>
      <TextInput mode="outlined" label="Terminal name" value={deviceName} onChangeText={setDeviceName} disabled={saving || !!receipt} maxLength={100} />
      {receipt && receiptPharmacy ? <Card style={styles.receipt}><Card.Content>
        <Text variant="titleMedium">{receiptPharmacy.name}</Text><Text>{receipt.deviceName}</Text>
        <Text style={styles.code}>{expired ? 'Expired' : receipt.code}</Text>
        <Text>{expired ? 'Create a new code to continue.' : 'Enter this code on the desktop. It can be used once and expires in 15 minutes.'}</Text>
      </Card.Content></Card> : null}
      <Button mode="contained" loading={saving} disabled={!pharmacy || !deviceName.trim() || loading || saving || (!!receipt && !expired)} onPress={createCode} contentStyle={styles.button}>
        {expired ? 'Create a new pairing code' : 'Confirm pharmacy and create code'}
      </Button>
    </>}
  </ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: themed('#F5F8FC', colors.surfaceMuted) }, content: { padding: 24, gap: 18 },
  heading: { color: colors.textNavy, fontWeight: '700' }, body: { color: themed('#46566C', colors.textSecondary), lineHeight: 22 },
  pharmacy: { marginBottom: 10, backgroundColor: colors.surfaceBg, borderWidth: 1, borderColor: themed('#D6DEEA', colors.border) },
  selected: { borderColor: colors.primary, borderWidth: 2 }, zone: { paddingHorizontal: 16, paddingBottom: 12, color: themed('#46566C', colors.textSecondary) },
  receipt: { backgroundColor: colors.surfaceBg }, code: { fontSize: 36, letterSpacing: 6, color: colors.textNavy, paddingVertical: 20, fontWeight: '700' },
  error: { color: colors.status.red.fg }, button: { minHeight: 52 },
});

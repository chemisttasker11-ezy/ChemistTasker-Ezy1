import React, { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, RadioButton, Text, TextInput } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { RootPageHeader } from '@/components/RootPageHeader';
import { attendance } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';

type Pharmacy = { id: number; name: string; timezone: string };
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
  const mounted = useRef(true);
  const issuing = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && getSessionGeneration() === generation;
  const params = useLocalSearchParams<{ source?: string; pharmacy_id?: string; device_name?: string; authorization_id?: string }>();
  const prompted = params.source === 'kiosk';
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [selected, setSelected] = useState('');
  const [deviceName, setDeviceName] = useState(params.device_name || 'Front counter');
  const [clientKind, setClientKind] = useState<'NATIVE_OFFLINE' | 'WEB_ONLINE'>('NATIVE_OFFLINE');
  const [code, setCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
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
    attendance.getNoticeCode('pairing', params.authorization_id).then(data => {
      if (!active || !current()) return;
      setSelected(String(data.pharmacy_id)); setDeviceName(data.device_name || 'Front counter');
      setClientKind(data.client_kind || 'NATIVE_OFFLINE');
      setCode(data.code); setExpiresAt(Date.parse(data.expires_at || ''));
    }).catch(() => { if (active && current()) setError('This pairing code is unavailable or expired. Create a new code.'); });
    return () => { active = false; };
  }, [params.authorization_id]);
  const pharmacy = pharmacies.find(p => String(p.id) === selected);
  const expired = !!code && (!Number.isFinite(expiresAt) || now >= expiresAt);
  const createCode = async () => {
    if (!current() || issuing.current || !pharmacy || !deviceName.trim()) return;
    issuing.current = true;
    setSaving(true); setError(null);
    try {
      const data = await attendance.createKioskPairingCode(pharmacy.id, deviceName.trim(), 'mobile', clientKind);
      if (!current()) return;
      setCode(String(data.pairing_code)); setExpiresAt(Date.now() + data.expires_in_seconds * 1000);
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
      {!loading && pharmacies.length === 0 && !error && <Text>No pharmacies are available. Ask the owner to grant terminal-management access.</Text>}
      <RadioButton.Group value={selected} onValueChange={value => { setSelected(value); setCode(null); }}>
        {pharmacies.map(p => <Card key={p.id} style={[styles.pharmacy, selected === String(p.id) && styles.selected]}>
          <RadioButton.Item label={p.name} value={String(p.id)} disabled={saving} />
          <Text style={styles.zone}>{p.timezone}</Text>
        </Card>)}
      </RadioButton.Group>
      <Text variant="titleMedium">Terminal type</Text>
      <RadioButton.Group value={clientKind} onValueChange={value => { setClientKind(value as 'NATIVE_OFFLINE' | 'WEB_ONLINE'); setCode(null); }}>
        <RadioButton.Item label="Desktop app with offline attendance" value="NATIVE_OFFLINE" disabled={saving} />
        <RadioButton.Item label="Web browser with online attendance" value="WEB_ONLINE" disabled={saving} />
      </RadioButton.Group>
      <Text>The code only works with this terminal type.</Text>
      <TextInput mode="outlined" label="Terminal name" value={deviceName} onChangeText={setDeviceName} disabled={saving || !!code} maxLength={100} />
      {code && pharmacy ? <Card style={styles.receipt}><Card.Content>
        <Text variant="titleMedium">{pharmacy.name}</Text><Text>{deviceName}</Text>
        <Text style={styles.code}>{expired ? 'Expired' : code}</Text>
        <Text>{expired ? 'Create a new code to continue.' : 'Enter this code on the desktop. It can be used once and expires in 15 minutes.'}</Text>
      </Card.Content></Card> : null}
      <Button mode="contained" loading={saving} disabled={!pharmacy || !deviceName.trim() || loading || saving || (!!code && !expired)} onPress={createCode} contentStyle={styles.button}>
        {expired ? 'Create a new pairing code' : 'Confirm pharmacy and create code'}
      </Button>
    </>}
  </ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F5F8FC' }, content: { padding: 24, gap: 18 },
  heading: { color: '#06214A', fontWeight: '700' }, body: { color: '#46566C', lineHeight: 22 },
  pharmacy: { marginBottom: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D6DEEA' },
  selected: { borderColor: '#5222B8', borderWidth: 2 }, zone: { paddingHorizontal: 16, paddingBottom: 12, color: '#46566C' },
  receipt: { backgroundColor: '#FFFFFF' }, code: { fontSize: 36, letterSpacing: 6, color: '#06214A', paddingVertical: 20, fontWeight: '700' },
  error: { color: '#B42318' }, button: { minHeight: 52 },
});

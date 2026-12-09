import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, RadioButton, Surface, Text, TextInput } from 'react-native-paper';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { getShiftCompletionReviews, recordShiftCompletionReview, type ShiftCompletionReview, type ShiftCompletionReviewsPage, type ShiftCompletionReviewInput } from '@chemisttasker/shared-core';
import { getRoleHome } from '@/utils/mobilePersona';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { ParityPage } from '@/features/parity/ParityUI';
import { useUnsavedChangesGuard } from '@/roles/shared/forms/useUnsavedChangesGuard';

export default function ShiftReviewsScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ pharmacy_id?: string | string[] }>();
  const pharmacyId = typeof params.pharmacy_id === 'string' && /^[1-9]\d*$/.test(params.pharmacy_id) ? Number(params.pharmacy_id) : 0;
  if (!user) return null;
  if (!Number.isSafeInteger(pharmacyId) || pharmacyId < 1) return <ParityPage title="Completed shift reviews">
    <Text>Open shift reviews from a pharmacy notification.</Text>
    <Button onPress={() => router.replace('/notifications')}>Open notifications</Button>
  </ParityPage>;
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  return <Reviews key={`${user.id}:${getSessionGeneration()}:${authority}:${pharmacyId}`} accountId={Number(user.id)} pharmacyId={pharmacyId} />;
}

function Reviews({ accountId, pharmacyId }: { accountId: number; pharmacyId: number }) {
  const router = useRouter();
  const { user } = useAuth();
  const [data, setData] = useState<ShiftCompletionReviewsPage | null>(null);
  const [page, setPage] = useState(1), [busy, setBusy] = useState(true), [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const pendingRead = useRef<number | null>(null);
  const [dirty, setDirty] = useState<Record<number, boolean>>({});
  const dirtyRef = useRef(false); dirtyRef.current = Object.values(dirty).some(Boolean);
  const focused = useRef(false), generation = useRef(0), session = useRef(getSessionGeneration()).current;
  const current = useCallback(() => focused.current && session === getSessionGeneration(), [session]);
  const load = useCallback(async () => {
    if (!current() || pendingRead.current === page) return;
    const request = ++generation.current;
    pendingRead.current = page;
    setBusy(true); setError(''); setDenied(false); if (!dirtyRef.current) setData(null);
    try {
      const result = await getShiftCompletionReviews(pharmacyId, page);
      if (!current() || request !== generation.current) return;
      if (result.account_id !== accountId || result.pharmacy_id !== pharmacyId) throw new Error('Wrong scope');
      setData(result);
    } catch (failure: any) {
      if (current() && request === generation.current) {
        setData(null);
        if (failure?.status === 403) setDenied(true);
        else setError('Couldn’t load the completed shift reviews.');
      }
    } finally { if (current() && request === generation.current) { pendingRead.current = null; setBusy(false); } }
  }, [accountId, pharmacyId, page, current]);
  useFocusEffect(useCallback(() => {
    focused.current = true; void load();
    return () => { focused.current = false; generation.current++; pendingRead.current = null; };
  }, [load]));
  const changed = useCallback((id: number, value: boolean) => setDirty(old => old[id] === value ? old : { ...old, [id]: value }), []);
  const saved = (row: ShiftCompletionReview) => { if (current()) setData(old => old && ({ ...old, results: old.results.map(item => item.assignment_id === row.assignment_id ? row : item) })); };
  return <ParityPage title="Completed shift reviews" subtitle={data?.pharmacy_name || 'Review completed posted work for this pharmacy.'}>
    <Text>Confirm whether the worker filled the shift and leave a short private note. This review does not change attendance, payroll, invoices or public ratings.</Text>
    {denied ? <>
      <Text accessibilityRole="alert">You don’t have access to these shift reviews. If you think this is a mistake, contact the pharmacy’s owner or admin.</Text>
      <Button mode="contained" contentStyle={{ minHeight: 48 }} onPress={() => router.replace(getRoleHome(user?.role) as any)}>Return to my dashboard</Button>
    </> : error ? <>
      <Text accessibilityRole="alert">{error}</Text>
      <Button mode="contained" contentStyle={{ minHeight: 48 }} onPress={() => void load()}>Retry</Button>
    </> : <Button disabled={busy} onPress={() => void load()}>Refresh reviews</Button>}
    {busy ? <Text>Loading completed shifts…</Text> : null}
    {data?.results.map(row => <CompletionCard key={`${row.assignment_id}:${row.version}`} row={row} pharmacyId={pharmacyId} current={current} onSaved={saved} onDirty={changed} onDenied={() => { setData(null); setError('Your pharmacy access could not be confirmed. Refresh before continuing.'); }} />)}
    {data?.results.length === 0 ? <Text>No completed confirmed posted shifts are available.</Text> : null}
    {data && <View style={{ flexDirection: 'row', gap: 12 }}><Button disabled={busy || dirtyRef.current || !data.previous} onPress={() => setPage(value => value - 1)}>Previous</Button><Text>Page {page}</Text><Button disabled={busy || dirtyRef.current || !data.next} onPress={() => setPage(value => value + 1)}>Next</Button></View>}
  </ParityPage>;
}

export function CompletionCard({ row, pharmacyId, current, onSaved, onDirty, onDenied }: {
  row: ShiftCompletionReview; pharmacyId: number; current: () => boolean;
  onDenied: () => void; onSaved: (row: ShiftCompletionReview) => void; onDirty: (id: number, dirty: boolean) => void;
}) {
  const [confirmed, setConfirmed] = useState<boolean | null>(null), [note, setNote] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [stale, setStale] = useState(false);
  const active = useRef(false), flight = useRef(false), pending = useRef<ShiftCompletionReviewInput | null>(null);
  const dirty = !row.review && (confirmed !== null || Boolean(note));
  const guard = useUnsavedChangesGuard({ confirmed, note }, { enabled: !row.review, saving: busy });
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { onDirty(row.assignment_id, dirty); return () => onDirty(row.assignment_id, false); }, [dirty, row.assignment_id, onDirty]);
  const save = async () => {
    if (!active.current || !current() || flight.current || confirmed === null || row.review || stale) return;
    flight.current = true; setBusy(true); setError('');
    pending.current ??= { pharmacy_id: pharmacyId, assignment_id: row.assignment_id, version: row.version, confirmed_worked: confirmed, note: note.trim() };
    try {
      const result = await recordShiftCompletionReview(pending.current);
      if (!active.current || !current()) return;
      if (result.assignment_id !== row.assignment_id || result.worker_id !== row.worker_id) throw new Error('Wrong shift');
      pending.current = null; guard.markClean({ confirmed, note }); onSaved(result);
    } catch (failure: any) {
      if (!active.current || !current()) return;
      if ([401, 403, 404].includes(failure?.status)) { pending.current = null; guard.markClean({ confirmed, note }); onDenied(); return; }
      if (failure?.status === 409) { setStale(true); pending.current = null; }
      setError('The review was not saved. Refresh after discarding these edits if the shift or your access changed.');
    } finally { flight.current = false; if (active.current && current()) setBusy(false); }
  };
  const discard = () => { pending.current = null; setConfirmed(null); setNote(''); setStale(false); setError(''); guard.markClean({ confirmed: null, note: '' }); };
  return <Surface style={{ padding: 18, marginVertical: 12 }} elevation={1}><View style={{ gap: 12 }}>
    <Text variant="titleMedium">{row.worker_name} · {row.date}</Text>
    <Text>Scheduled end: {new Date(row.ended_at).toLocaleString('en-AU', { timeZone: row.timezone })} ({row.timezone})</Text>
    {row.expect_invoice ? <Text>If the work was completed, expect the contractor’s invoice.</Text> : null}
    {row.review ? <><Text>{row.review.confirmed_worked ? 'Manager confirmed the shift was worked.' : 'Manager marked the shift as needing review.'}</Text><Text>{row.review.note || 'No private note.'}</Text></> : <>
      <Text>Did this worker fill the shift?</Text>
      <RadioButton.Group value={confirmed === null ? '' : String(confirmed)} onValueChange={value => setConfirmed(value === 'true')}>
        <RadioButton.Item value="true" label="Yes, the shift was worked" disabled={busy || Boolean(pending.current) || stale} />
        <RadioButton.Item value="false" label="I cannot confirm it; review needed" disabled={busy || Boolean(pending.current) || stale} />
      </RadioButton.Group>
      <TextInput label="How did the shift go? (private note)" multiline value={note} onChangeText={setNote} maxLength={1000} disabled={busy || Boolean(pending.current) || stale} />
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      <Button disabled={busy || confirmed === null || stale} onPress={() => void save()}>Save shift review</Button>
      {dirty ? <Button disabled={busy} onPress={discard}>Discard review edits</Button> : null}
    </>}
  </View></Surface>;
}

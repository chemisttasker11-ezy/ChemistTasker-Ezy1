import React, { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { Button, Card, Text, TextInput } from 'react-native-paper';
import type * as Location from 'expo-location';
import { listWorkerShiftEvidence, type WorkerShiftEvidence } from '@chemisttasker/shared-core';
import { idempotencyKey } from '../parity/utils';
import { offlineActions, type QueueScope, type SafeOfflineAction } from './offlineActions';
import type { OfflineShift } from './nextShiftModel';
import { useOfflineActionScope } from './useOfflineActions';

function evidenceTarget(row: OfflineShift) {
  if (!Number.isSafeInteger(row.assignmentId) || row.assignmentId! <= 0) {
    throw new Error('Refresh this shift once while online before saving a personal note or arrival stamp.');
  }
  return { assignment_id: row.assignmentId!, shift_id: row.shiftId, slot_id: row.slotId,
    work_date: row.wallStart.slice(0, 10), expected_start: row.start, expected_end: row.end };
}

export function personalNoteAction(row: OfflineShift, note: string): SafeOfflineAction {
  return { kind: 'note', payload: { ...evidenceTarget(row), kind: 'note', note: note.trim(),
    request_id: idempotencyKey(), observed_at: new Date().toISOString() } };
}

/** One foreground fix, only after an explicit tap. Never substitutes the last known location. */
export async function captureArrivalAction(row: OfflineShift, isCurrent: () => boolean,
  location?: Pick<typeof Location, 'requestForegroundPermissionsAsync' | 'getCurrentPositionAsync' | 'Accuracy'>,
): Promise<SafeOfflineAction> {
  const target = evidenceTarget(row);
  if (!row.arrivalStampAvailable || Date.now() < Date.parse(row.start) - 2 * 3600000 || Date.now() > Date.parse(row.end)) {
    throw new Error('Arrival stamps are available near the start of a booked locum shift. Refresh the booking if its times changed.');
  }
  const guard = () => { if (!isCurrent()) throw new Error('This screen or account changed. No location was saved.'); };
  guard();
  // Existing installed binaries can still read their shifts before receiving a build
  // containing the new optional native module. An OTA must not crash the whole route.
  const provider = location || await import('expo-location').catch(() => {
    throw new Error('Update the installed ChemistTasker app to use the optional arrival stamp. Your shifts and notes are still available.');
  });
  guard();
  const permission = await provider.requestForegroundPermissionsAsync();
  guard();
  if (!permission.granted) throw new Error('Location permission was not granted. You can continue without an optional arrival stamp.');
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const fix = await Promise.race([
      provider.getCurrentPositionAsync({ accuracy: provider.Accuracy.Balanced }),
      new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error('A fresh location could not be found. Try again when your phone has a location signal.')), 25000); }),
    ]);
    guard();
    const { latitude, longitude, accuracy } = fix.coords;
    const age = Date.now() - fix.timestamp;
    if (fix.mocked || !Number.isFinite(age) || age > 120000 || age < -30000
      || !Number.isFinite(latitude) || !Number.isFinite(longitude) || accuracy === null
      || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 10000) {
      throw new Error('Your phone did not return a usable current location. No stamp was saved.');
    }
    return { kind: 'location', payload: { ...target, kind: 'location', request_id: idempotencyKey(),
      observed_at: new Date(fix.timestamp).toISOString(), latitude: latitude.toFixed(6),
      longitude: longitude.toFixed(6), accuracy_m: accuracy.toFixed(2) } };
  } finally { if (timeout !== undefined) clearTimeout(timeout); }
}

export function ShiftEvidenceActions({ row }: { row: OfflineShift }) {
  const scope = useOfflineActionScope();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const sequence = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => () => { sequence.current++; }, [row.assignmentId, row.start, row.end]);
  if (!scope || Platform.OS === 'web') return null;
  const save = async (kind: 'note' | 'location') => {
    if (inFlight.current) return;
    const token = ++sequence.current;
    const current = () => token === sequence.current && scope.isCurrent();
    // Carry the UI lifecycle guard all the way through durable storage writes.
    const guarded: QueueScope = { ...scope, isCurrent: current };
    inFlight.current = true; setBusy(true); setMessage('');
    try {
      const action = kind === 'note' ? personalNoteAction(row, note) : await captureArrivalAction(row, current);
      if (!current()) return;
      await offlineActions.enqueue(guarded, action);
      if (!current()) return;
      if (kind === 'note') { setNote(''); setEditing(false); }
      setMessage('Saved on this phone. Check Saved changes for sync status.');
    } catch (cause: any) { if (current()) setMessage(cause?.message || 'This draft could not be saved.'); }
    finally { if (current()) { inFlight.current = false; setBusy(false); } }
  };
  return <View style={{ gap: 8 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Button disabled={busy || !row.assignmentId} onPress={() => setEditing(value => !value)}>Personal note</Button>
      {row.arrivalStampAvailable ? <Button icon="map-marker-check-outline" disabled={busy} loading={busy && !editing}
        onPress={() => { void save('location'); }}>Stamp my arrival</Button> : null}
    </View>
    {editing ? <>
      <TextInput label="Personal shift note" value={note} onChangeText={setNote} maxLength={1000} multiline disabled={busy} />
      <Text>This note is private to your account. It does not change agreed booking terms.</Text>
      <Button mode="outlined" disabled={busy || !note.trim()} loading={busy} onPress={() => { void save('note'); }}>Save personal note</Button>
    </> : null}
    {row.arrivalStampAvailable ? <Text>An optional arrival stamp records your phone’s location and time with this booking. It does not approve attendance or payroll.</Text> : null}
    {!row.assignmentId ? <Text>Refresh online to enable personal notes for this saved shift.</Text> : null}
    {message ? <Text accessibilityRole="alert">{message}</Text> : null}
  </View>;
}

export function PrivateShiftEvidenceHistory() {
  const scope = useOfflineActionScope();
  const [rows, setRows] = useState<WorkerShiftEvidence[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const load = async () => {
    if (!scope || !scope.isCurrent()) return;
    const token = ++sequence.current;
    setBusy(true);
    try {
      const result = await listWorkerShiftEvidence();
      if (!scope.isCurrent() || token !== sequence.current) return;
      setRows(result); setMessage('');
    } catch { if (scope.isCurrent() && token === sequence.current) setMessage('Connect to view notes and arrival stamps already recorded in your account.'); }
    finally { if (scope.isCurrent() && token === sequence.current) setBusy(false); }
  };
  useEffect(() => { void load(); return () => { sequence.current++; }; }, [scope]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!scope) return null;
  return <View style={{ gap: 12 }}>
    <Text variant="titleMedium">My personal notes and arrival stamps</Text>
    {message ? <Text accessibilityRole="alert">{message}</Text> : null}
    {rows.slice(0, 20).map(row => <Card key={row.id} mode="outlined"><Card.Content style={{ gap: 6 }}>
      <Text variant="titleSmall">{row.work_date} · {row.kind === 'note' ? 'Personal note' : 'Arrival stamp'}</Text>
      {row.kind === 'note' ? <Text selectable>{row.note}</Text> : <Text>Device time: {new Date(row.observed_at).toLocaleString('en-AU')} · accuracy {row.accuracy_m} m</Text>}
      <Text>Recorded: {new Date(row.received_at).toLocaleString('en-AU')}</Text>
    </Card.Content></Card>)}
    {!rows.length && !busy && !message ? <Text>No personal notes or arrival stamps recorded yet.</Text> : null}
    <Button disabled={busy} loading={busy} onPress={() => { void load(); }}>Refresh recorded notes and stamps</Button>
  </View>;
}

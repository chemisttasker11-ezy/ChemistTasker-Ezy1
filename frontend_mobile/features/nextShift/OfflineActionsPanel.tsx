import React from 'react';
import { Alert, View } from 'react-native';
import { Button, Card, Text } from 'react-native-paper';
import { useOfflineActions } from './useOfflineActions';
import type { OfflineDraft } from './offlineActions';

export function draftLabel(draft: OfflineDraft): string {
  const action = draft.action;
  if (!action) return draft.state === 'recorded' ? 'Recorded change' : 'Unreadable saved draft';
  if (action.kind === 'availability') return `Availability ${action.payload.operation} · ${
    action.payload.operation === 'delete' ? `slot ${action.payload.id}` : action.payload.values.date || `slot ${'id' in action.payload ? action.payload.id : ''}`}`;
  return `${action.kind === 'note' ? 'Personal shift note' : 'Locum arrival stamp'} · ${action.payload.work_date}`;
}

export default function OfflineActionsPanel() {
  const { scope, drafts, busy, online, error, sync, discard } = useOfflineActions();
  if (!scope) return null;
  return <View style={{ gap: 12 }}>
    <Text variant="titleMedium">Saved changes on this phone</Text>
    <Text>These drafts sync when your connection returns. A saved draft does not confirm a booking or approve attendance. Signing out clears this phone’s drafts.</Text>
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    {!error && !drafts.length ? <Text>No changes waiting to sync.</Text> : null}
    {drafts.map(draft => <Card key={draft.id} mode="outlined"><Card.Content style={{ gap: 8 }}>
      <Text variant="titleSmall">{draftLabel(draft)}</Text>
      <Text accessibilityRole="alert">{draft.error || 'Waiting to sync. Keep this draft until the server acknowledges it.'}</Text>
      {draft.action?.kind === 'note' ? <Text selectable>{draft.action.payload.note}</Text> : null}
      {draft.action?.kind === 'availability' && draft.action.payload.operation !== 'delete'
        ? <Text selectable>{[
          draft.action.payload.values.date,
          draft.action.payload.values.start_time && draft.action.payload.values.end_time
            ? `${draft.action.payload.values.start_time}–${draft.action.payload.values.end_time}` : '',
          draft.action.payload.values.is_recurring ? 'Repeating availability' : '',
          draft.action.payload.values.notes,
        ].filter(Boolean).join(' · ')}</Text> : null}
      {draft.action?.kind === 'location' ? <Text selectable>
        Captured {new Date(draft.action.payload.observed_at).toLocaleString('en-AU')} · accuracy {draft.action.payload.accuracy_m} m
      </Text> : null}
      <Button disabled={busy} onPress={() => Alert.alert('Discard this phone’s draft?',
        'This removes the saved copy. A change already recorded by the server remains in your account.', [
          { text: 'Keep draft', style: 'cancel' },
          { text: 'Discard draft', style: 'destructive', onPress: () => { void discard(draft); } },
        ])}>Discard draft</Button>
    </Card.Content></Card>)}
    <Button mode="outlined" disabled={!online || busy || !drafts.length} loading={busy} onPress={() => { void sync(); }}>
      Retry pending changes
    </Button>
  </View>;
}

import React, { useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { getApiConfig, rosterV2, type RosterCoverReview, type RosterCoverVacancy } from '@chemisttasker/shared-core';
import { ActionButtons, ChoiceChips, Field, InfoNote } from './ParityUI';
import { errorMessage } from './utils';
import { buildOutsideCoverCommand, outsideCoverOptions, verifyOutsideCoverResult } from './rosterOutsideCoverCommand';

export function RosterOutsideCover({ review, pharmacyId, disabled, acquire, onCancel, onPrepared }: {
  review: RosterCoverReview;
  pharmacyId: number;
  disabled: boolean;
  acquire: () => (() => void) | null;
  onCancel: () => void;
  onPrepared: (result: RosterCoverVacancy) => Promise<void>;
}) {
  const [audience, setAudience] = useState('');
  const [region, setRegion] = useState('');
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  const pending = useRef(false);
  const config = getApiConfig();
  const origin = config.baseURL;
  const generation = config.getSessionGeneration?.();
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const isCurrent = () => mounted.current && getApiConfig().baseURL === origin && getApiConfig().getSessionGeneration?.() === generation;
  const options = outsideCoverOptions(review);
  let valid = false;
  try { buildOutsideCoverCommand(review, pharmacyId, audience, rate, region); valid = true; } catch { /* Show the field instructions until a valid command is ready. */ }
  const submit = async () => {
    if (!isCurrent() || pending.current || disabled || !valid) return;
    const release = acquire();
    if (!release) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const command = buildOutsideCoverCommand(review, pharmacyId, audience, rate, region);
      const result = verifyOutsideCoverResult(await rosterV2.openCover(command), review, command);
      if (!isCurrent()) return;
      release();
      await onPrepared(result);
    } catch (failure) {
      if (isCurrent()) setError(errorMessage(failure, 'Unable to prepare cover. Refresh the roster and review the assignment before retrying.'));
    } finally {
      pending.current = false; release();
      if (isCurrent()) setBusy(false);
    }
  };
  const clock = (value: string) => new Date(value).toLocaleString(undefined, { timeZone: review.timezone || 'UTC' });
  return <View style={{ gap: 12 }}>
    <Text variant="titleMedium">Review outside cover</Text>
    <Text>{review.worker_name} · {review.role?.replace(/_/g, ' ')}</Text>
    <Text>{clock(review.start_at)} – {clock(review.end_at)} ({review.timezone || 'UTC'})</Text>
    <InfoNote title="What happens next">The original assignment and pay history stay on the roster. This prepares cover on the same shift. Review and republish it before sharing, then use Shifts for offers and the normal booking or payment process.</InfoNote>
    <Text>Cover audience</Text>
    <ChoiceChips value={audience} options={options} onChange={value => { setAudience(value); setRegion(''); }} disabled={busy || disabled} />
    {audience === 'REGION' ? <>
      <Text>Region</Text>
      <ChoiceChips value={region} options={(review.cover_regions || []).map(value => ({ value, label: value }))} onChange={setRegion} disabled={busy || disabled} />
    </> : null}
    {review.role === 'PHARMACIST' ? <Field label="Outside hourly rate ($)" value={rate} onChangeText={setRate} keyboardType="decimal-pad" disabled={busy || disabled} /> : null}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    <ActionButtons>
      <Button disabled={busy || disabled} onPress={onCancel}>Cancel</Button>
      <Button mode="contained" disabled={busy || disabled || !valid} loading={busy} onPress={() => void submit()}>Prepare outside cover</Button>
    </ActionButtons>
  </View>;
}

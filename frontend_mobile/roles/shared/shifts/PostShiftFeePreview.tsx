import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { previewShiftPostingFee, type ShiftPostingFeePreview } from '@chemisttasker/shared-core';
import { space } from '@/constants/tokens';

type Props = { pharmacyId: number | ''; employmentType: string; dates: string[];
  editingShiftId?: number | string | null; scopeKey: string };

export default function PostShiftFeePreview(props: Props) {
  const { pharmacyId, employmentType, editingShiftId, scopeKey } = props;
  const dates = [...new Set(props.dates)].sort();
  const requestKey = JSON.stringify([scopeKey, pharmacyId, employmentType, dates, editingShiftId ?? null]);
  const [reply, setReply] = useState<{ key: string; value: ShiftPostingFeePreview } | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setReply(null); setError(null);
    if (pharmacyId) {
      void previewShiftPostingFee(pharmacyId, { employmentType, dates, editingShiftId }).then(value => {
        if (current) setReply({ key: requestKey, value });
      }).catch(err => {
        if (current) setError({ key: requestKey, message: err?.message || 'The fee estimate could not be loaded.' });
      });
    }
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, retry]);
  const value = reply?.key === requestKey ? reply.value : null;
  const message = error?.key === requestKey ? error.message : null;
  return <View style={{ gap: space.sm, paddingVertical: space.sm }} accessibilityLiveRegion="polite">
    <Text variant="titleMedium" accessibilityRole="header">Platform fee estimate</Text>
    {!pharmacyId ? <Text>Choose a pharmacy to review its current fees.</Text>
      : message ? <><Text accessibilityRole="alert">{message}</Text><Button onPress={() => setRetry(n => n + 1)}>Retry fee estimate</Button></>
      : !value ? <Text>Loading the current fee estimate…</Text>
      : value.lines.map((line, index) => <Text key={index}>{line}</Text>)}
  </View>;
}

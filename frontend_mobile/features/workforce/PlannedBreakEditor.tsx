import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import type { PlannedRosterBreakApi } from '@chemisttasker/shared-core';
import { Field, Section } from '@/features/parity/ParityUI';

export default function PlannedBreakEditor({ value = [], onChange, disabled = false, legacyUnpaidMinutes = 0 }: {
  value?: PlannedRosterBreakApi[];
  onChange: (value: PlannedRosterBreakApi[]) => void;
  disabled?: boolean;
  legacyUnpaidMinutes?: number;
}) {
  const add = (kind: 'PAID' | 'UNPAID') => onChange([...value, { kind, minutes: kind === 'PAID' ? 10 : 30, start_time: '' }]);
  return <Section title="Optional planned breaks" description="Choose the start in pharmacy local time. Workers record the actual break and its paid or unpaid type separately.">
    {!value.length && legacyUnpaidMinutes > 0 ? <Text>Existing unscheduled unpaid break: {legacyUnpaidMinutes} min. Adding a schedule replaces this plan; include any unpaid break you want to retain.</Text> : null}
    {value.map((row, index) => <View key={index} style={{ gap: 4 }}>
      <Field label={`${row.kind === 'PAID' ? 'Paid' : 'Unpaid'} ${row.minutes} min — break ${index + 1} start (HH:MM)`}
        value={row.start_time} disabled={disabled}
        onChangeText={(start_time) => onChange(value.map((item, i) => i === index ? { ...item, start_time } : item))} />
      <Button disabled={disabled} accessibilityLabel={`Remove break ${index + 1}`} onPress={() => onChange(value.filter((_item, i) => i !== index))}>Remove</Button>
    </View>)}
    <Button disabled={disabled || value.length >= 8} onPress={() => add('PAID')}>Add paid 10 min</Button>
    <Button disabled={disabled || value.length >= 8} onPress={() => add('UNPAID')}>Add unpaid 30 min</Button>
  </Section>;
}

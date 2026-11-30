import { Button, Stack, TextField, Typography } from '@mui/material';
import type { PlannedRosterBreak } from '@chemisttasker/shared-core';

export default function PlannedBreakEditor({ value = [], onChange, disabled = false, legacyUnpaidMinutes = 0 }: {
  value?: PlannedRosterBreak[];
  onChange: (value: PlannedRosterBreak[]) => void;
  disabled?: boolean;
  legacyUnpaidMinutes?: number;
}) {
  const add = (kind: 'PAID' | 'UNPAID') => onChange([...value, { kind, minutes: kind === 'PAID' ? 10 : 30, startTime: '' }]);
  return <Stack spacing={1}>
    <Typography variant="subtitle2">Optional planned breaks</Typography>
    <Typography variant="body2" color="text.secondary">Choose the start in pharmacy local time. Workers record the actual break and its paid or unpaid type separately.</Typography>
    {!value.length && legacyUnpaidMinutes > 0 && <Typography variant="body2">Existing unscheduled unpaid break: {legacyUnpaidMinutes} min. Adding a schedule replaces this plan; include any unpaid break you want to retain.</Typography>}
    {value.map((row, index) => <Stack key={index} direction="row" spacing={1} alignItems="center">
      <TextField type="time" fullWidth required disabled={disabled} InputLabelProps={{ shrink: true }}
        label={`${row.kind === 'PAID' ? 'Paid' : 'Unpaid'} ${row.minutes} min — break ${index + 1} start`}
        value={row.startTime} onChange={(event) => onChange(value.map((item, i) => i === index ? { ...item, startTime: event.target.value } : item))} />
      <Button disabled={disabled} aria-label={`Remove break ${index + 1}`} onClick={() => onChange(value.filter((_item, i) => i !== index))}>Remove</Button>
    </Stack>)}
    <Stack direction="row" spacing={1}>
      <Button disabled={disabled || value.length >= 8} onClick={() => add('PAID')}>Add paid 10 min</Button>
      <Button disabled={disabled || value.length >= 8} onClick={() => add('UNPAID')}>Add unpaid 30 min</Button>
    </Stack>
  </Stack>;
}

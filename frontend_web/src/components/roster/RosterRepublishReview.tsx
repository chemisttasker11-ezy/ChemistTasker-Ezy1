import { useState } from 'react';
import { Alert, Button, CircularProgress, FormControl, InputLabel, MenuItem, Select } from '@mui/material';
import type { RosterRepublishWarning } from '@chemisttasker/shared-core';

export type RepublishNotify = 'worker' | 'team' | 'none';

type Props = {
  busy: boolean;
  onRepublish: (notify: RepublishNotify, keys?: readonly string[]) => Promise<RosterRepublishWarning[] | undefined>;
};

export default function RosterRepublishReview({ busy, onRepublish }: Props) {
  const [notify, setNotify] = useState<RepublishNotify>('worker');
  const [warnings, setWarnings] = useState<RosterRepublishWarning[]>([]);
  const submit = async () => {
    const current = await onRepublish(notify, warnings.length ? warnings.map(row => row.warning_key) : undefined);
    setWarnings(current ?? []);
  };
  return (<>
    <FormControl fullWidth size="small">
      <InputLabel>Republish notification</InputLabel>
      <Select value={notify} label="Republish notification" disabled={busy}
        onChange={event => setNotify(event.target.value as RepublishNotify)}>
        <MenuItem value="worker">Assigned worker</MenuItem>
        <MenuItem value="team">Whole team</MenuItem>
        <MenuItem value="none">No notification</MenuItem>
      </Select>
    </FormControl>
    {warnings.length > 0 && <Alert severity="warning">
      {warnings.map(row => <div key={row.warning_key}>{row.message}</div>)}
    </Alert>}
    <Button variant="contained" color="success" disabled={busy} onClick={() => void submit()}>
      {busy ? <CircularProgress size={24} color="inherit" /> : warnings.length ? 'Acknowledge and republish' : 'Republish shift'}
    </Button>
  </>);
}

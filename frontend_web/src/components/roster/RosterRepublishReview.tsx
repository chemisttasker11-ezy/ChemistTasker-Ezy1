import { useEffect, useRef, useState } from 'react';
import { Alert, Button, CircularProgress, FormControl, InputLabel, MenuItem, Select } from '@mui/material';
import type { RosterRepublishWarning } from '@chemisttasker/shared-core';

export type RepublishNotify = 'worker' | 'team' | 'none';
export type RepublishRecovery = 'unconfirmed' | 'checking' | 'retry' | 'unavailable' | 'published';

type Props = {
  busy: boolean;
  initialNotify?: RepublishNotify;
  recovery?: RepublishRecovery;
  onCheckPublication: () => Promise<void>;
  onRepublish: (notify: RepublishNotify, keys?: readonly string[]) => Promise<RosterRepublishWarning[] | undefined>;
};

export default function RosterRepublishReview({ busy, initialNotify = 'worker', recovery, onCheckPublication, onRepublish }: Props) {
  const [notify, setNotify] = useState<RepublishNotify>(initialNotify);
  const [warnings, setWarnings] = useState<RosterRepublishWarning[]>([]);
  const recoveryTitle = useRef<HTMLDivElement>(null);
  useEffect(() => { if (recovery === 'unconfirmed') recoveryTitle.current?.focus(); }, [recovery]);
  const submit = async () => {
    const current = await onRepublish(notify, warnings.length ? warnings.map(row => row.warning_key) : undefined);
    setWarnings(current ?? []);
  };
  if (recovery) return <Alert severity={recovery === 'published' ? 'success' : 'warning'}>
    <div ref={recoveryTitle} tabIndex={-1}>
      {recovery === 'published' ? 'The roster confirms this shift is published.' : 'Publication not yet confirmed'}
    </div>
    {recovery === 'retry' && <p>We couldn’t verify this shift. Check it again rather than sending it again.</p>}
    {recovery === 'unavailable' && <p>You can’t verify this shift here. Close this review and check your pharmacy access.</p>}
    {recovery === 'unconfirmed' && <p>Check this shift before trying to publish it again.</p>}
    {recovery !== 'published' && recovery !== 'unavailable' && <Button
      size="small" sx={{ minHeight: 44 }} disabled={busy || recovery === 'checking'}
      onClick={() => void onCheckPublication()}>
      {recovery === 'checking' ? 'Checking shift status…' : 'Check shift status'}
    </Button>}
  </Alert>;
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

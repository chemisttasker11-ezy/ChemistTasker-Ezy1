import { useEffect, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Tooltip, Typography, type SxProps, type Theme } from '@mui/material';
import { ArchiveX, RotateCcw } from 'lucide-react';
import { postLifecycleReasonValid, type Shift } from '@chemisttasker/shared-core';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { usePostLifecycle } from './usePostLifecycle';

export function PostLifecycleControl({ shiftId, postingState, onChanged, iconSx }: {
  shiftId: number; postingState?: Shift['postingState']; onChanged: () => unknown; iconSx?: SxProps<Theme>;
}) {
  const [open, setOpen] = useState(false);
  const data = usePostLifecycle({ shiftId, active: open, onChanged });
  const withdrawn = (data.row?.state ?? postingState?.state) === 'WITHDRAWN';
  const label = data.pending ? 'Check previous post change' : withdrawn ? 'Reopen post' : 'Withdraw post';
  return <Box component="span" sx={{ display: 'inline-flex' }} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <Tooltip title={label}><span><IconButton aria-label={label} sx={iconSx} disabled={data.busy} onClick={() => setOpen(true)}>
      {withdrawn ? <RotateCcw /> : <ArchiveX />}
    </IconButton></span></Tooltip>
    {open ? <PostLifecycleDialog data={data} onClose={() => setOpen(false)} /> : null}
  </Box>;
}

function PostLifecycleDialog({ data, onClose }: { data: ReturnType<typeof usePostLifecycle>; onClose: () => void }) {
  // Register the existing navigation guard only while a real form is open.
  const guard = useUnsavedChangesGuard({ value: { reason: data.reason, pending: Boolean(data.pending) }, disabled: false,
    message: data.pending ? 'This post change is not confirmed. Stay to check the same request, or leave and review the post later.' : 'Leave without recording this post change?' });
  useEffect(() => { guard.markClean({ reason: '', pending: false }); }, [data.scope, data.row?.revision]);
  const close = () => { if (!data.busy) void guard.confirmDiscard(() => { if (data.discard()) onClose(); }); };
  const action = data.pending?.action ?? (data.row?.state === 'WITHDRAWN' ? 'reopen' : 'withdraw');
  return (
    <Dialog open onClose={data.busy ? undefined : close} fullWidth maxWidth="sm">
      <DialogTitle>Review post status</DialogTitle>
      <DialogContent dividers><Stack spacing={2}>
        {data.busy && <Typography role="status">Checking the current post…</Typography>}
        {data.error && <Alert severity="error">{data.error}</Alert>}
        {data.notice && <Alert severity="success">{data.notice}</Alert>}
        {data.pending && <Alert severity="warning">The previous result is not confirmed. Checking it uses the same recorded decision and note.</Alert>}
        {data.row && <>
          <Typography fontWeight={700}>Post #{data.row.shift_id} · {data.row.state === 'WITHDRAWN' ? 'Withdrawn' : 'Open'}</Typography>
          <Typography>{action === 'withdraw'
            ? 'Withdraw this unconfirmed post from discovery and close its pending applications and offers. It stays in Active Shifts for review or reopening.'
            : 'Reopen this same post with its existing identity. Workers must apply or accept again; previous consent is not restored.'}</Typography>
          <Typography variant="body2">Confirmed bookings, roster-linked work and a post owned by an active payment attempt use their existing change workflows.</Typography>
          <TextField label={action === 'withdraw' ? 'Optional withdrawal note' : 'Optional reopening note'} multiline minRows={3}
            value={data.reason} disabled={data.busy || Boolean(data.pending)} inputProps={{ maxLength: 1000 }}
            onChange={event => data.editReason(event.target.value)} helperText="Add a note of up to 1,000 characters for this recorded decision." />
        </>}
        <Button disabled={data.busy || Boolean(data.pending)} onClick={data.refresh}>Refresh post status</Button>
      </Stack></DialogContent>
      <DialogActions>
        <Button disabled={data.busy} onClick={close}>Close</Button>
        {(data.row || data.pending) && <Button variant="contained" color={action === 'withdraw' ? 'warning' : 'primary'}
          disabled={data.busy || (!data.pending && !postLifecycleReasonValid(data.reason))} onClick={() => void data.confirm()}>
          {data.pending ? 'Check previous request' : action === 'withdraw' ? 'Confirm withdrawal' : 'Confirm reopening'}
        </Button>}
      </DialogActions>
    </Dialog>
  );
}

import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import { useNavigate, useParams } from 'react-router-dom';
import type { OfferRequirementMode } from '@chemisttasker/shared-core';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { positiveOfferId, requirementModeLabel, requirementProfilePath } from './requirementPresentation';
import { useOfferRequirements } from './useOfferRequirements';

type Controller = ReturnType<typeof useOfferRequirements>;

function useRequirementsGuard(data: Controller, active: boolean) {
  const guard = useUnsavedChangesGuard({
    value: { choices: data.draft, pending: Boolean(data.pending) }, disabled: !active,
    message: data.pending ? 'This action’s result is not confirmed. Stay here to retry the same action, or leave and check the current offer later.'
      : 'Leave without saving these booking requirements?',
  });
  useEffect(() => {
    guard.markClean({ choices: data.baseline, pending: false });
  }, [data.scope, data.record?.offer_id, data.record?.version]);
  return guard;
}

function RequirementContents({ data, direct = false }: { data: Controller; direct?: boolean }) {
  const navigate = useNavigate();
  const [declining, setDeclining] = useState(false);
  useEffect(() => setDeclining(false), [data.record]);
  const row = data.record;
  const denied = direct && data.errorKind === 'denied';
  const error = denied ? 'This offer is no longer available to you.'
    : direct && data.errorKind === 'unavailable' ? 'Booking requirements could not be loaded. Try again.' : data.error;
  return <Stack spacing={2}>
    {data.busy && <Typography role="status">Checking the current offer…</Typography>}
    {error && <Alert severity="error">{error}</Alert>}
    {data.notice && <Alert severity="success">{data.notice}</Alert>}
    {data.pending && <Alert severity="warning">The previous result is not confirmed. Retrying uses the same offer, version and choices.</Alert>}
    {!row && (denied
      ? <Button onClick={() => navigate('/dashboard/alerts')}>Go to Alerts</Button>
      : <Button disabled={data.busy} onClick={data.refresh}>Refresh requirements</Button>)}
    {row && <>
      <Typography variant="h6">Offer #{row.offer_id} · {row.worker_name}</Typography>
      <Typography variant="body2">{row.version ? `Requirements version ${row.version}` : 'No additional requirements requested.'}
        {row.reviewed_at ? ' · Worker has reviewed this version.' : row.version ? ' · Worker review pending.' : ''}</Typography>
      <Typography>
        These conditions apply to this offer. The worker may accept and review the offer while evidence is missing.
        Requested evidence must be complete before the pharmacy can make the final booking confirmation.
      </Typography>
      {row.requirements.map(item => {
        const profile = !row.can_manage && item.profile_section ? requirementProfilePath(data.userRole, item.profile_section) : null;
        const hidden = item.state === 'profile_not_revealed';
        return <Box key={item.code} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
          <Typography fontWeight={700}>{item.label} · {requirementModeLabel[item.mode]}</Typography>
          <Chip size="small" color={hidden ? 'default' : item.met ? 'success' : 'warning'} label={hidden ? 'Profile not revealed' : item.met ? 'Ready' : 'Needs attention'} sx={{ my: 0.5 }} />
          <Typography variant="body2">{hidden ? 'Evidence is available after the existing profile reveal.' : item.state.replaceAll('_', ' ')}</Typography>
          {item.mode === 'SHOWN' && <Typography variant="caption">Cover shown records the supplied document and expiry. It is not an independent verification.</Typography>}
          {profile && <Button disabled={data.busy || Boolean(data.pending)} onClick={() => void data.openProfile(item.profile_section!, () => navigate(profile))}>Update {item.label}</Button>}
        </Box>;
      })}
      {row.can_manage && <>
        <Typography fontWeight={700}>Choose requirements for this offer</Typography>
        <Typography variant="body2">Choose only the evidence needed for this booking. “Shown in profile” accepts the worker’s declared skill; “Verified badge” requires its existing verification badge.</Typography>
        {row.options.map(option => {
          const selected = data.draft.find(item => item.code === option.code);
          const disabled = data.busy || Boolean(data.pending) || !row.can_edit;
          return <Stack key={option.code} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
            <FormControlLabel control={<Checkbox checked={Boolean(selected)} disabled={disabled}
              onChange={(_, value) => data.choose(option.code, value ? option.modes[0] : null)} />} label={option.label} />
            {selected && <TextField select size="small" label={`${option.label} evidence`} value={selected.mode} disabled={disabled}
              onChange={event => data.choose(option.code, event.target.value as OfferRequirementMode)} sx={{ minWidth: 195 }}>
              {option.modes.map(mode => <MenuItem key={mode} value={mode}>{requirementModeLabel[mode]}</MenuItem>)}
            </TextField>}
          </Stack>;
        })}
        {!data.draft.length && row.version > 0 && row.can_edit && <Alert severity="info">Saving with nothing selected removes the previous requested conditions.</Alert>}
        {row.edit_blocked_reason && <Alert severity="info">{row.edit_blocked_reason}</Alert>}
        <Button variant="contained" disabled={data.busy || (!data.pending && (!row.can_edit || JSON.stringify(data.draft) === JSON.stringify(data.baseline)))} onClick={() => void data.save()}>
          {data.pending?.action === 'request' ? 'Retry saving requirements' : 'Save requirements'}
        </Button>
      </>}
      {!row.can_manage && <>
        <Typography variant="body2">Reviewing acknowledges this version. Update your profile and refresh to check evidence, or decline the offer if you cannot meet the conditions. Your agreed rates and dates stay in the existing offer terms.</Typography>
        <Button variant="contained" disabled={data.busy || (data.pending ? data.pending.action !== 'review' : !row.can_review)} onClick={() => void data.review()}>
          {data.pending?.action === 'review' ? 'Retry review' : 'I have reviewed these requirements'}
        </Button>
        {(declining || data.pending?.action === 'decline') ? <Alert severity="warning"><Stack spacing={1}>
          <Typography>Decline this offer and its requested conditions?</Typography>
          <Button color="error" disabled={data.busy || (data.pending ? data.pending.action !== 'decline' : !row.can_decline)} onClick={() => void data.decline()}>
            {data.pending?.action === 'decline' ? 'Retry decline' : 'Confirm decline offer'}
          </Button>
          {!data.pending && <Button disabled={data.busy} onClick={() => setDeclining(false)}>Keep offer</Button>}
        </Stack></Alert> : <Button color="error" disabled={data.busy || Boolean(data.pending) || !row.can_decline} onClick={() => setDeclining(true)}>Decline offer</Button>}
      </>}
      <Button disabled={data.busy || Boolean(data.pending)} onClick={data.refresh}>Refresh evidence and status</Button>
    </>}
  </Stack>;
}

function RequirementsDialogContents({ manager, data, onClose }: { manager: boolean; data: Controller; onClose: () => void }) {
  // A closed card must not register a second router blocker beside the active form.
  const guard = useRequirementsGuard(data, true);
  const close = () => { if (!data.busy) void guard.confirmDiscard(() => { if (data.discardDraft()) onClose(); }); };
  return (
    <Dialog open onClose={data.busy ? undefined : close} fullWidth maxWidth="sm">
      <DialogTitle>{manager ? 'Set booking requirements' : 'Requested booking requirements'}</DialogTitle>
      <DialogContent dividers><Stack spacing={2}>
        {!data.record && <>
          <Typography>{manager ? 'Choose a worker’s unconfirmed offer to request ID, cover or skill evidence.' : 'Open an offer to review the pharmacy’s requested evidence.'}</Typography>
          {!data.busy && !data.error && !data.rows.length && !data.notice && <Typography>No offers with {manager ? 'editable' : 'requested'} conditions are currently available.</Typography>}
          {data.rows.map(row => <Button key={row.offer_id} disabled={data.busy} onClick={() => data.select(row.offer_id)}>
            {row.worker_name} · Offer #{row.offer_id} · {row.version ? `${row.requirements.length} requested` : 'No requirements'}
          </Button>)}
        </>}
        <RequirementContents data={data} />
      </Stack></DialogContent>
      <DialogActions>
        {(data.record || data.error) && <Button disabled={data.busy || Boolean(data.pending)} onClick={() => void guard.confirmDiscard(data.back)}>Back to offers</Button>}
        <Button disabled={data.busy} onClick={close}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

function RequirementsDialog({ manager, shiftId, onChanged }: { manager: boolean; shiftId?: number; onChanged?: () => unknown }) {
  const [open, setOpen] = useState(false);
  const data = useOfferRequirements({ active: open, shiftId, onChanged });
  return <>
    <Button onClick={() => setOpen(true)}>{manager ? 'Booking requirements' : 'Review requested booking requirements'}</Button>
    {open ? <RequirementsDialogContents manager={manager} data={data} onClose={() => setOpen(false)} /> : null}
  </>;
}

export const ManagerOfferRequirements = ({ shiftId, onChanged }: { shiftId: number; onChanged?: () => unknown }) =>
  <RequirementsDialog manager shiftId={shiftId} onChanged={onChanged} />;

export const WorkerOfferRequirementsInbox = () => <RequirementsDialog manager={false} />;

function RequirementsDetail({ offerId }: { offerId: number }) {
  const data = useOfferRequirements({ active: true, offerId });
  useRequirementsGuard(data, true);
  return <RequirementContents data={data} direct />;
}

export default function OfferRequirementsPage() {
  const params = useParams();
  const navigate = useNavigate();
  const id = positiveOfferId(params.id);
  return <Box sx={{ maxWidth: 800, mx: 'auto', p: { xs: 2, md: 4 } }}>
    <Typography variant="h4" component="h1" gutterBottom>Booking requirements</Typography>
    {id ? <RequirementsDetail key={id} offerId={id} /> : <Stack spacing={2}>
      <Alert severity="error">Open a current offer or its booking requirements alert.</Alert>
      <Button onClick={() => navigate('/dashboard/alerts')}>Go to Alerts</Button>
    </Stack>}
  </Box>;
}

import { useEffect, useRef, useState, type RefObject } from 'react';
import { Alert, Button, Stack, Typography } from '@mui/material';
import { createPrivateWorkerBlockController, initialPrivateWorkerBlockState } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

type Props = { pharmacyId: number; workerId: number; pharmacyName: string };

export default function PharmacyWorkerBlockControl(props: Props) {
  const { user, hasCapability } = useAuth();
  const session = getSessionGeneration();
  const allowed = Boolean(user?.id && Number.isSafeInteger(props.pharmacyId) && props.pharmacyId > 0
    && Number.isSafeInteger(props.workerId) && props.workerId > 0
    && hasCapability('MANAGE_ROSTER', props.pharmacyId));
  const scope = `${user?.id}:${session}:${props.pharmacyId}:${props.workerId}`;
  const live = useRef<string | null>(null);
  live.current = allowed ? scope : null;
  return allowed ? <PrivateControl key={scope} {...props} scope={scope} live={live} session={session} /> : null;
}

function PrivateControl({ pharmacyId, workerId, pharmacyName, scope, live, session }: Props & {
  scope: string; live: RefObject<string | null>; session: number;
}) {
  const [state, setState] = useState(initialPrivateWorkerBlockState);
  const controller = useRef<ReturnType<typeof createPrivateWorkerBlockController> | null>(null);
  useEffect(() => {
    const current = createPrivateWorkerBlockController({ pharmacyId, workerId,
      isCurrent: () => live.current === scope && session === getSessionGeneration(), onChange: setState,
    });
    controller.current = current;
    void current.load();
    return () => { current.dispose(); if (controller.current === current) controller.current = null; };
  }, [pharmacyId, workerId, live, scope, session]);
  const place = pharmacyName || `Pharmacy #${pharmacyId}`;
  return <Stack spacing={1.25} component="section" aria-label="Private pharmacy setting" sx={{ pt: 2, borderTop: '1px solid var(--ct-border-color)' }}>
    <Typography component="h4" fontWeight={600}>Private pharmacy setting</Typography>
    <Typography>Control whether this worker can see future shifts from {place}. Existing bookings and history stay available.</Typography>
    <Typography variant="body2">Only authorized managers can see this setting. The worker is not notified.</Typography>
    {state.loading || state.saving ? <Typography role="status">{state.saving ? 'Saving private setting…' : 'Loading private setting…'}</Typography> : null}
    {state.slow ? <Typography role="status">This is taking longer than usual. Keep this screen open while the current setting is confirmed.</Typography> : null}
    {state.success ? <Alert severity="success">{state.success}</Alert> : null}
    {state.error ? <>
      <Alert severity="error">{state.error}</Alert>
      <Button onClick={() => void controller.current?.load()}>Retry private setting</Button>
    </> : null}
    {!state.loading && !state.saving && state.blocked !== null && state.confirmation === null ? <>
      <Typography>{state.blocked ? `Blocked for ${place}` : `Not blocked for ${place}`}</Typography>
      <Button variant="outlined" onClick={() => controller.current?.requestChange()}>
        {state.blocked ? 'Unblock worker for this pharmacy' : 'Block worker for this pharmacy'}
      </Button>
    </> : null}
    {state.confirmation !== null ? <Stack spacing={1}>
      <Typography component="h5" fontWeight={600}>{state.confirmation ? `Block this worker for ${place}?` : `Unblock this worker for ${place}?`}</Typography>
      <Typography>{state.confirmation ? 'Future shifts from this pharmacy will be hidden from this worker.' : 'This worker can see future shifts from this pharmacy again when otherwise eligible.'}</Typography>
      <Button onClick={() => controller.current?.cancelConfirmation()}>Keep current setting</Button>
      <Button variant="contained" onClick={() => void controller.current?.confirm()}>
        {state.confirmation ? 'Confirm block' : 'Confirm unblock'}
      </Button>
    </Stack> : null}
  </Stack>;
}

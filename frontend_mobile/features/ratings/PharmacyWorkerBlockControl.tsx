import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { createPrivateWorkerBlockController, initialPrivateWorkerBlockState } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';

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
  scope: string; live: React.RefObject<string | null>; session: number;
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
  return <View style={{ gap: 10, paddingTop: 16 }}>
    <Text variant="titleMedium">Private pharmacy setting</Text>
    <Text>Control whether this worker can see future shifts from {place}. Existing bookings and history stay available.</Text>
    <Text variant="bodySmall">Only authorized managers can see this setting. The worker is not notified.</Text>
    {state.loading || state.saving ? <Text accessibilityRole="text">{state.saving ? 'Saving private setting…' : 'Loading private setting…'}</Text> : null}
    {state.slow ? <Text accessibilityLiveRegion="polite">This is taking longer than usual. Keep this screen open while the current setting is confirmed.</Text> : null}
    {state.success ? <Text accessibilityLiveRegion="polite">{state.success}</Text> : null}
    {state.error ? <>
      <Text accessibilityRole="alert">{state.error}</Text>
      <Button onPress={() => void controller.current?.load()}>Retry private setting</Button>
    </> : null}
    {!state.loading && !state.saving && state.blocked !== null && state.confirmation === null ? <>
      <Text>{state.blocked ? `Blocked for ${place}` : `Not blocked for ${place}`}</Text>
      <Button mode="outlined" onPress={() => controller.current?.requestChange()}>
        {state.blocked ? 'Unblock worker for this pharmacy' : 'Block worker for this pharmacy'}
      </Button>
    </> : null}
    {state.confirmation !== null ? <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">{state.confirmation ? `Block this worker for ${place}?` : `Unblock this worker for ${place}?`}</Text>
      <Text>{state.confirmation ? 'Future shifts from this pharmacy will be hidden from this worker.' : 'This worker can see future shifts from this pharmacy again when otherwise eligible.'}</Text>
      <Button onPress={() => controller.current?.cancelConfirmation()}>Keep current setting</Button>
      <Button mode="contained" onPress={() => void controller.current?.confirm()}>
        {state.confirmation ? 'Confirm block' : 'Confirm unblock'}
      </Button>
    </View> : null}
  </View>;
}

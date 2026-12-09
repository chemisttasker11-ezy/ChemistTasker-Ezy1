import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { fetchRatingsSummaryService } from '@chemisttasker/shared-core';
import { ContentState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { InfoNote, MetricGrid, ParityPage, ScreenLink } from '@/features/parity/ParityUI';

type SummaryState =
  | { kind: 'loading' | 'retry' | 'sign-in' | 'unavailable' }
  | { kind: 'ready'; average: number; count: number };
const title = 'My ratings';
const subtitle = 'See the feedback pharmacy teams have left about working with you.';

export default function RatingsSummaryScreen() {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  if (isLoading || (user && identityGeneration !== generation)) {
    return <ParityPage title={title} subtitle={subtitle} loading>{null}</ParityPage>;
  }
  const id = Number(user?.id);
  return Number.isSafeInteger(id) && id > 0
    ? <Summary key={JSON.stringify([id, generation])} id={id} generation={generation} />
    : <SummaryPage state={{ kind: 'sign-in' }} />;
}

function Summary({ id, generation }: { id: number; generation: number }) {
  const [state, setState] = useState<SummaryState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const current = () => active && generation === getSessionGeneration();
    if (!current()) return;
    void fetchRatingsSummaryService({ targetType: 'worker', targetId: id })
      .then(result => {
        if (!current()) return;
        if (!result || !Number.isFinite(result.average) || result.average < 0 || result.average > 5
          || !Number.isSafeInteger(result.count) || result.count < 0) {
          setState({ kind: 'retry' });
          return;
        }
        setState({ kind: 'ready', average: result.average, count: result.count });
      })
      .catch((error: unknown) => {
        if (!current()) return;
        const status = (error as { status?: number } | null)?.status;
        setState({ kind: status === 401 ? 'sign-in' : status === 403 || status === 404 || status === 410 ? 'unavailable' : 'retry' });
      });
    return () => { active = false; };
  }, [attempt, generation, id]);
  return <SummaryPage state={state} retry={() => {
    setState({ kind: 'loading' });
    setAttempt(value => value + 1);
  }} />;
}

function SummaryPage({ state, retry }: { state: SummaryState; retry?: () => void }) {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const history = () => router.push('/profile/ratings/history');
  return <ParityPage title={title} subtitle={subtitle} loading={state.kind === 'loading'}>
    {state.kind === 'ready' ? state.count > 0 ? <>
      <MetricGrid reflowText={width <= 340 || fontScale >= 1.4} items={[
        { label: 'Average', value: state.average.toFixed(1) + ' / 5', tone: 'success' },
        { label: 'Reviews', value: state.count },
      ]}/>
      <InfoNote title="Relationship ratings">Pharmacy teams can review their working relationship with you, rather than rate each shift.</InfoNote>
    </> : <ContentState kind="empty" compact title="No ratings yet"
      description="When a pharmacy team rates its experience working with you, it will appear here."
      actionLabel="Open rating history" onAction={history} /> : state.kind === 'retry' ? <ContentState kind="error" compact
        title="Couldn’t load ratings" description="Try again to check your current ratings."
        actionLabel="Try again" onAction={retry} /> : state.kind === 'sign-in' ? <ContentState kind="forbidden" compact
        title="Sign in to see ratings" description="Sign in to check your feedback."
        actionLabel="Sign in" onAction={() => router.replace('/login')} /> : state.kind === 'unavailable' ? <ContentState kind="forbidden" compact
        title="Ratings unavailable" description="This summary isn’t available to this account."
        actionLabel="Open your dashboard" onAction={() => router.replace('/')} /> : null}
    {(state.kind === 'ready' || state.kind === 'retry') ? <>
      {(state.kind === 'retry' || (state.kind === 'ready' && state.count > 0)) ?
        <ScreenLink title="Rating history" subtitle="Read feedback left by pharmacy teams." onPress={history} /> : null}
      <ScreenLink title="Pill rewards" subtitle="View reward balance and referral activity." onPress={() => router.push('/rewards/pills')} />
    </> : null}
  </ParityPage>;
}

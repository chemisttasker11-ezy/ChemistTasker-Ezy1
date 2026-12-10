import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Text } from 'react-native-paper';
import { fetchReceivedRatingsService, type ReceivedRatingsPage } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { dateLabel } from '@/features/parity/utils';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { colors, font, radius, space, touch } from '@/constants/tokens';

type Page = ReceivedRatingsPage;
type State = { kind: 'loading' | 'retry' | 'unavailable' | 'sign-in' | 'gone' }
  | { kind: 'ready'; result: Page };
const overview = '/profile/ratings';
const readPage = (value: unknown) => value === undefined ? 1
  : typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;

export default function RatingHistoryScreen() {
  const { user, isLoading } = useAuth();
  const { page } = useLocalSearchParams<{ page?: string }>();
  const initial = readPage(page);
  const session = getSessionGeneration();
  return <HistoryLayout>
    {isLoading ? <BrandActivityIndicator accessibilityLabel="Checking sign-in" />
      : user?.id ? <History key={JSON.stringify([user.id, session, initial])} accountId={Number(user.id)}
        session={session} initial={initial} /> : <Notice kind="sign-in" />}
  </HistoryLayout>;
}

function HistoryLayout({ children }: React.PropsWithChildren) {
  const router = useRouter();
  return <SafeAreaView style={styles.page}><ScrollView contentContainerStyle={styles.content}>
    <Button mode="text" style={styles.back} contentStyle={styles.touch} onPress={() => router.replace(overview)}>My ratings</Button>
    <Text variant="headlineMedium" accessibilityRole="header" style={styles.heading}>Rating history</Text>
    <Text variant="bodyMedium">Feedback pharmacy teams have left about working with you.</Text>
    {children}
  </ScrollView></SafeAreaView>;
}

type NoticeKind = 'retry' | 'unavailable' | 'sign-in' | 'gone';
const notices = {
  retry: ['Couldn’t load ratings', 'Reload to check this page again.', 'Reload ratings'],
  unavailable: ['Ratings unavailable', 'This feedback isn’t available to this account.', 'Back to my ratings'],
  'sign-in': ['Sign in to see ratings', 'Sign in to see the feedback you’ve received.', 'Sign in'],
  gone: ['Page unavailable', 'Start at the first page to find your current ratings.', 'First page'],
} as const;

function Notice({ kind, action }: { kind: NoticeKind; action?: () => void }) {
  const router = useRouter();
  const [title, body, label] = notices[kind];
  return <Card mode="outlined" style={styles.notice}><Card.Content style={styles.section} accessibilityLiveRegion="polite">
    <Text variant="titleLarge" accessibilityRole="header" style={styles.heading}>{title}</Text>
    <Text>{body}</Text>
    <Button mode="outlined" contentStyle={styles.touch}
      onPress={action ?? (() => router.replace(kind === 'sign-in' ? '/login' : overview))}>{label}</Button>
  </Card.Content></Card>;
}

function History({ accountId, session, initial }: { accountId: number; session: number; initial: number | null }) {
  const router = useRouter();
  const [page, setPage] = useState(initial);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const active = useRef(false);
  const request = useRef(0);
  const load = useCallback(async () => {
    const sequence = ++request.current;
    const applies = () => active.current && sequence === request.current && session === getSessionGeneration();
    if (!applies()) return;
    if (page === null) { setState({ kind: 'gone' }); return; }
    setState({ kind: 'loading' });
    try {
      const result = await fetchReceivedRatingsService({ page });
      if (!applies()) return;
      if (result?.targetType !== 'worker' || result.targetId !== accountId) {
        setState({ kind: 'unavailable' }); return;
      }
      if (!Array.isArray(result.results) || !Number.isSafeInteger(result.count) || result.count < 0) throw new Error();
      if (result.results.some(row => !row || row.rateeUserId !== accountId || row.direction !== 'OWNER_TO_WORKER'
        || !Number.isSafeInteger(row.id) || row.id < 1)) {
        setState({ kind: 'unavailable' }); return;
      }
      if (!result.results.length && page > 1) { setState({ kind: 'gone' }); return; }
      if (result.count < result.results.length || (!result.results.length && result.count > 0)) throw new Error();
      setState({ kind: 'ready', result });
    } catch (error) {
      if (!applies()) return;
      const status = (error as { status?: number } | null)?.status;
      setState({ kind: status === 401 ? 'sign-in' : status === 403 || status === 410 ? 'unavailable'
        : status === 404 ? (page > 1 ? 'gone' : 'unavailable') : 'retry' });
    }
  }, [accountId, page, session]);

  useEffect(() => {
    active.current = true;
    void load();
    return () => { active.current = false; request.current++; };
  }, [load]);

  const changePage = (next: number) => {
    request.current++;
    setState({ kind: 'loading' });
    setPage(next);
  };

  if (state.kind === 'loading') return <BrandActivityIndicator accessibilityLabel="Loading rating history" />;
  if (state.kind !== 'ready') return <Notice kind={state.kind} action={state.kind === 'retry'
    ? () => void load() : state.kind === 'gone' ? () => page === 1 ? void load() : changePage(1) : undefined} />;
  const { result } = state;
  if (page === null) return null;
  if (result.results.length === 0) return <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
    <Text variant="titleLarge" accessibilityRole="header" style={styles.heading}>No ratings yet</Text>
    <Text>When a pharmacy team rates its experience working with you, the feedback will appear here.</Text>
    <Button mode="outlined" contentStyle={styles.touch} onPress={() => void load()}>Check again</Button>
  </Card.Content></Card>;

  return <>
    <Text variant="titleMedium" accessibilityRole="header" style={styles.heading} accessibilityLiveRegion="polite">Reviews · Page {page}</Text>
    {result.results.map(rating => <Card key={rating.id} mode="outlined" style={styles.card}><Card.Content style={styles.section}>
      <Text variant="titleLarge" accessibilityRole="header" style={[styles.heading, styles.score]}>{rating.stars} out of 5</Text>
      <Text>{rating.comment || 'No written comment.'}</Text>
      {rating.updatedAt ? <Text variant="bodySmall">{dateLabel(rating.updatedAt)}</Text> : null}
      <Button mode="outlined" contentStyle={styles.touch} onPress={() => router.push({
        pathname: '/profile/ratings/[id]/report', params: { id: String(rating.id), page: String(page) },
      })}>Report rating</Button>
    </Card.Content></Card>)}
    <View style={styles.pagination}>
      {page > 1 ? <Button mode="outlined" contentStyle={styles.touch} onPress={() => changePage(page - 1)}>Previous</Button> : null}
      {result.next && page < Number.MAX_SAFE_INTEGER ? <Button mode="outlined" contentStyle={styles.touch} onPress={() => changePage(page + 1)}>Next</Button> : null}
    </View>
  </>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  back: { alignSelf: 'flex-start' },
  heading: { color: colors.textPrimary, fontFamily: font.outfit.semiBold },
  score: { alignSelf: 'flex-start', paddingHorizontal: space.sm, paddingVertical: space.xs,
    backgroundColor: colors.tone.violet.bg, color: colors.tone.violet.fg, borderRadius: radius.card },
  card: { backgroundColor: colors.surfaceBg, borderColor: colors.border, borderRadius: radius.card },
  notice: { backgroundColor: colors.subtleBg, borderColor: colors.border, borderRadius: radius.card },
  section: { gap: space.md },
  touch: { minHeight: touch.min },
  pagination: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});

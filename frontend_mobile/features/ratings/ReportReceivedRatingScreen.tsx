import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Text, TextInput } from 'react-native-paper';
import { fetchReceivedRatingsService, reportRatingService, type ReceivedRatingsPage } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { colors, font, radius, space, touch } from '@/constants/tokens';

type Rating = ReceivedRatingsPage['results'][number];
type Issue = 'retry' | 'unavailable' | 'sign-in' | 'invalid';
const numeric = (raw: unknown) => typeof raw === 'string' && /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
const classify = (failure: unknown): Issue => {
  const status = (failure as { status?: number } | null)?.status;
  return status === 401 ? 'sign-in' : status === 403 || status === 404 || status === 410 ? 'unavailable' : 'retry';
};
const history = '/profile/ratings/history';
const historyPage = (page: number) => page === 1 ? history : { pathname: history, params: { page: String(page) } } as const;

export default function ReportReceivedRatingScreen() {
  const { user, isLoading } = useAuth();
  const { id, page } = useLocalSearchParams<{ id?: string; page?: string }>();
  const ratingId = numeric(id);
  const listingPage = page === undefined ? 1 : numeric(page);
  const session = getSessionGeneration();
  if (isLoading) return <SafeAreaView style={styles.page}><BrandActivityIndicator accessibilityLabel="Checking sign-in" /></SafeAreaView>;
  if (!user?.id || !ratingId || !listingPage) return (
    <SafeAreaView style={styles.page}><ScrollView contentContainerStyle={styles.content}>
      <ReportNotice issue={user?.id ? 'invalid' : 'sign-in'} />
    </ScrollView></SafeAreaView>
  );
  return <ReportForm key={JSON.stringify([user.id, session, ratingId, listingPage])}
    accountId={Number(user.id)} session={session} ratingId={ratingId} page={listingPage} />;
}

function ReportNotice({ issue, onRetry }: { issue: Issue; onRetry?: () => void }) {
  const router = useRouter();
  return <Card mode="outlined" style={styles.notice}><Card.Content style={styles.section} accessibilityLiveRegion="polite">
    <Text variant="titleLarge" accessibilityRole="header" style={styles.heading}>{
      issue === 'sign-in' ? 'Sign in to continue' : issue === 'retry' ? 'Couldn’t load this rating' : 'Rating unavailable'
    }</Text>
    <Text>{issue === 'sign-in' ? 'Sign in to review ratings you’ve received.' : issue === 'invalid' ? 'This rating link isn’t valid.'
      : issue === 'retry' ? 'Reload to check the same rating.' : 'This rating isn’t in your current list. Open rating history to find your reviews.'}</Text>
    <Button mode="outlined" contentStyle={styles.touch} onPress={issue === 'retry' ? onRetry : () => router.replace(issue === 'sign-in' ? '/login' : history)}>
      {issue === 'retry' ? 'Reload rating' : issue === 'sign-in' ? 'Sign in' : 'Open rating history'}
    </Button>
  </Card.Content></Card>;
}

function ReportForm({ accountId, session, ratingId, page }: { accountId: number; session: number; ratingId: number; page: number }) {
  const router = useRouter();
  const [rating, setRating] = useState<Rating | null>(null);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState('');
  const [reference, setReference] = useState('');
  const alive = useRef(false);
  const request = useRef(0);
  const writeInFlight = useRef(false);
  const current = useCallback(() => alive.current && session === getSessionGeneration(), [session]);
  const load = useCallback(async () => {
    if (!current()) return;
    const sequence = ++request.current;
    const applies = () => current() && request.current === sequence;
    setRating(null); setLoading(true); setIssue(null);
    try {
      const result = await fetchReceivedRatingsService({ page });
      if (!applies()) return;
      if (result?.targetType !== 'worker' || result.targetId !== accountId) {
        setIssue('unavailable'); return;
      }
      if (!Array.isArray(result.results)) throw new Error();
      const matched = result.results.find(row => row.id === ratingId && row.rateeUserId === accountId && row.direction === 'OWNER_TO_WORKER');
      if (matched) setRating(matched); else setIssue('unavailable');
    } catch (failure) {
      if (applies()) setIssue(classify(failure));
    } finally { if (applies()) setLoading(false); }
  }, [accountId, current, page, ratingId]);
  useEffect(() => {
    alive.current = true; void load();
    return () => { alive.current = false; request.current++; };
  }, [load]);

  const submit = async () => {
    const message = reason.trim();
    if (!current() || !rating || rating.id !== ratingId || writeInFlight.current || message.length < 10 || message.length > 2000) return;
    writeInFlight.current = true; setBusy(true); setSendError('');
    try {
      const result = await reportRatingService(ratingId, message) as { reference?: unknown };
      if (!current()) return;
      if (typeof result?.reference !== 'string' || !/^RAT-\d+$/.test(result.reference)) throw new Error();
      setReference(result.reference);
    } catch (failure) {
      if (!current()) return;
      const status = classify(failure);
      if (status === 'sign-in' || status === 'unavailable') { setRating(null); setIssue(status); }
      else setSendError('We couldn’t confirm your report. Your reason is still here. You can try again.');
    } finally {
      writeInFlight.current = false;
      if (current()) setBusy(false);
    }
  };

  return <SafeAreaView style={styles.page}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Button mode="text" style={styles.back} contentStyle={styles.touch} disabled={busy}
      onPress={() => router.canGoBack?.() ? router.back() : router.replace(historyPage(page))}>Back to ratings</Button>
    <Text variant="headlineMedium" accessibilityRole="header" style={styles.heading}>Report a rating</Text>
    <Text variant="bodyMedium">Ask ChemistTasker to review feedback you received. Reporting does not remove the rating.</Text>
    {loading ? <BrandActivityIndicator accessibilityLabel="Loading rating" /> : null}
    {issue ? <ReportNotice issue={issue} onRetry={() => void load()} /> : null}
    {reference ? <Card mode="outlined" style={styles.notice}><Card.Content style={styles.section} accessibilityLiveRegion="polite">
      <Text variant="titleLarge" accessibilityRole="header" style={styles.heading}>Report submitted</Text>
      <Text>Reference {reference}. The rating stays visible unless moderation changes it.</Text>
      <Button mode="outlined" contentStyle={styles.touch} onPress={() => router.replace(historyPage(page))}>Return to ratings</Button>
    </Card.Content></Card> : rating && !issue && !loading ? <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
      <Text variant="titleLarge" accessibilityRole="header" style={styles.heading}>{rating.stars} out of 5</Text>
      <Text>{rating.comment || 'No written comment.'}</Text>
      <TextInput mode="outlined" multiline maxLength={2000} label="Reason for report" accessibilityLabel="Reason for report" value={reason} onChangeText={setReason} editable={!busy} />
      <Text variant="bodySmall">Use at least 10 characters to explain what needs review.</Text>
      {sendError ? <Text accessibilityRole="alert" style={styles.error}>{sendError}</Text> : null}
      <Button mode="contained" contentStyle={styles.touch} loading={busy} disabled={busy || reason.trim().length < 10 || reason.trim().length > 2000}
        onPress={() => void submit()}>Send report</Button>
    </Card.Content></Card> : null}
  </ScrollView></SafeAreaView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  back: { alignSelf: 'flex-start' },
  heading: { color: colors.textPrimary, fontFamily: font.outfit.semiBold },
  card: { backgroundColor: colors.surfaceBg, borderColor: colors.border, borderRadius: radius.card },
  notice: { backgroundColor: colors.subtleBg, borderColor: colors.border, borderRadius: radius.card },
  section: { gap: space.md },
  touch: { minHeight: touch.min },
  error: { color: colors.status.red.fg },
});

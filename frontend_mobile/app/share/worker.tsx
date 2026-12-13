import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Share, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Text } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { ShareQr } from '@/features/parity/ShareQr';
import { getPublicTalentFeed, type ExplorerPostApi } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { colors, radius, space } from '@/constants/tokens';
import { publicWebOrigin } from '@/features/explore/webLinks';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { getRoleHome } from '@/utils/mobilePersona';

function nextPageUrl(next: string | null | undefined): number | null {
  const match = /[?&]page=(\d+)(?:[&#]|$)/.exec(next || '');
  return match && Number(match[1]) > 1 ? Number(match[1]) : null;
}

const workerDestinations = {
  PHARMACIST: { profile: '/pharmacist/profile', talent: '/pharmacist/talent-board', publish: '/pharmacist/publish-availability' },
  OTHER_STAFF: { profile: '/otherstaff/profile', talent: '/otherstaff/talent-board', publish: '/otherstaff/publish-availability' },
  EXPLORER: { profile: '/explorer/profile', talent: '/explorer/talent-board', publish: '/explorer/talent-board' },
} as const;

function workerDestination(role?: string) {
  return Object.prototype.hasOwnProperty.call(workerDestinations, role ?? '')
    ? workerDestinations[role as keyof typeof workerDestinations] : null;
}

export default function ShareWorkerQr() {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const pending = isLoading || Boolean(user && identityGeneration !== generation);
  return <WorkerQrBody key={JSON.stringify([user?.id, pending, generation])}
    userId={Number(user?.id)} role={user?.role} pending={pending} generation={generation} />;
}

function WorkerQrBody({ userId, role, pending, generation }: { userId: number; role?: string; pending: boolean; generation: number }) {
  const router = useRouter();
  const [post, setPost] = useState<ExplorerPostApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showQr, setShowQr] = useState(false);
  const requestRef = useRef(0);
  const signedIn = Number.isSafeInteger(userId) && userId > 0;
  const destination = workerDestination(role);
  const signIn = () => router.push({ pathname: '/login', params: { returnTo: '/share/worker' } });
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else if (destination) router.replace(destination.profile);
    else router.replace(signedIn ? getRoleHome(role) : '/explore');
  };
  const load = useCallback(async () => {
    if (!signedIn || pending || !destination || generation !== getSessionGeneration()) return;
    const request = ++requestRef.current;
    const current = () => request === requestRef.current && generation === getSessionGeneration();
    setLoading(true); setError(''); setPost(null); setShowQr(false); setNotice('');
    try {
      // Only data already present in the *public* talent feed may be QR-shared.
      // Private onboarding and identity documents are never exported.
      let page: number | null = 1;
      let found: ExplorerPostApi | null = null;
      for (let index = 0; index < 10 && page !== null && !found; index++) {
        if (!current()) return;
        const response = await getPublicTalentFeed({ page, page_size: 100 }) as { results?: ExplorerPostApi[]; next?: string | null } | ExplorerPostApi[];
        if (!current()) return;
        const rows = Array.isArray(response) ? response : response?.results;
        if (!Array.isArray(rows)) throw new Error('Unconfirmed public talent feed');
        found = rows.find(row => row && Number(row.author_user_id) === userId && typeof row.reference_code === 'string' && /^[A-Za-z0-9_-]{4,100}$/.test(row.reference_code)) || null;
        page = Array.isArray(response) ? null : nextPageUrl(response.next);
      }
      if (!found && page !== null) throw new Error('Public talent feed search incomplete');
      if (current()) setPost(found);
    } catch {
      if (current()) setError('We couldn’t check your public listing right now. Try again or open the Talent Board.');
    } finally { if (current()) setLoading(false); }
  }, [userId, signedIn, pending, destination, generation]);
  useEffect(() => { void load(); return () => { requestRef.current += 1; }; }, [load]);

  const code = post?.reference_code || '';
  const profileLink = code ? publicWebOrigin() + '/talent/public-board?reference_code=' + encodeURIComponent(code) : '';
  const share = async () => {
    if (!profileLink || generation !== getSessionGeneration()) return;
    try { await Share.share({ message: profileLink }); }
    catch { setNotice('Sharing is not available on this device.'); }
  };

  return <SafeAreaView style={styles.page} edges={['top','left','right','bottom']}>
    <ScrollView contentContainerStyle={styles.content}>
      <Button icon="arrow-left" mode="text" onPress={goBack} contentStyle={styles.action}>{destination ? 'Back to profile' : 'Back'}</Button>
      <Text variant="headlineMedium" style={styles.title}>Share my public worker card</Text>
      <Text style={styles.muted}>Only a listing already published to the public talent board may be shared. Private AHPRA, ID, payment and referee details are never included.</Text>
      {pending ? <ActivityIndicator accessibilityLabel="Checking your account" /> :
       !signedIn ? <><Text style={styles.muted}>Sign in to share your public Talent Board listing.</Text>
        <Button mode="contained" contentStyle={styles.action} onPress={signIn}>Sign in</Button></> :
       !destination ? <><Text style={styles.muted}>This account doesn’t have a worker profile to share.</Text>
        <Button mode="outlined" contentStyle={styles.action} onPress={() => router.replace(getRoleHome(role))}>Open your dashboard</Button></> :
       loading ? <ActivityIndicator accessibilityLabel="Checking published talent listing" /> :
       error ? <><Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Button mode="contained" contentStyle={styles.action} onPress={() => void load()}>Try again</Button>
        <Button mode="outlined" contentStyle={styles.action} onPress={() => router.push(destination.talent)}>Open Talent Board</Button></> :
       post ? <Card mode="outlined" style={styles.card}><Card.Content style={styles.group}>
        <Text variant="titleMedium">{post.role_title || post.headline || 'Pharmacy worker'}</Text>
        <Text style={styles.muted}>{[post.location_suburb,post.location_state].filter(Boolean).join(', ')}</Text>
        <Text selectable style={styles.muted}>{profileLink}</Text>
        <Button mode="contained" icon="qrcode" accessibilityLabel={showQr ? 'Hide my QR code' : 'Show my QR code'} contentStyle={{ minHeight: 44 }} onPress={() => setShowQr(!showQr)}>{showQr ? 'Hide my QR code' : 'Show my QR code'}</Button>
        {showQr ? <ShareQr kind="worker" value={code} origin={publicWebOrigin()} /> : null}
        <Button mode="outlined" icon="share-variant" contentStyle={styles.action} onPress={() => void share()}>Share public link</Button>
      </Card.Content></Card> : <>
        <Text style={styles.muted}>You don’t have a public listing to share yet. Publish your availability to create one. Anonymous and unpublished listings can’t be shared by QR.</Text>
        <Button mode="contained" contentStyle={styles.action} onPress={() => router.push(destination.publish)}>Publish availability</Button>
        <Button mode="outlined" contentStyle={styles.action} onPress={() => void load()}>Check again</Button>
      </>}
      {notice ? <Text accessibilityRole="alert" style={styles.error}>{notice}</Text> : null}
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  title: { color: colors.textPrimary, fontWeight: '700' },
  muted: { color: colors.textSecondary, lineHeight: 22 },
  card: { backgroundColor: colors.surfaceBg, borderColor: colors.border, borderRadius: radius.card },
  group: { gap: space.md },
  action: { minHeight: 44 },
  error: { color: colors.status.red.fg },
});

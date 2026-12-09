import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Text } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getPublicOrganization } from '@chemisttasker/shared-core';
import { ShareQr } from '@/features/parity/ShareQr';
import { colors, radius, space } from '@/constants/tokens';
import { publicWebOrigin, publicWebUrl, safePublicUrl } from '@/features/explore/webLinks';

type PublicOrganization = { id: number; name: string; slug: string; about?: string | null; cover_image_url?: string | null };
type ProfileRead = { slug: string; state: 'loading' | 'temporary' | 'unavailable' }
  | { slug: string; state: 'ready'; organization: PublicOrganization };

export default function PublicOrganizationScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ slug: string }>();
  const slug = String(params.slug || '');
  const generation = useRef(0);
  const pendingSlug = useRef<string | null>(null);
  const [read, setRead] = useState<ProfileRead | null>(null);
  const [showQr, setShowQr] = useState(false);
  const current = read?.slug === slug ? read : null;
  const organization = current?.state === 'ready' ? current.organization : null;
  const loading = !current || current.state === 'loading';
  const temporary = current?.state === 'temporary';

  const load = useCallback(async () => {
    if (pendingSlug.current === slug) return;
    const request = ++generation.current;
    pendingSlug.current = slug;
    setRead({ slug, state: 'loading' });
    try {
      const result = slug ? await getPublicOrganization(slug) as PublicOrganization : null;
      if (request === generation.current) {
        setRead(result ? { slug, state: 'ready', organization: result } : { slug, state: 'unavailable' });
      }
    } catch (failure: unknown) {
      if (request === generation.current) {
        const status = (failure as { status?: number } | null)?.status;
        setRead({ slug, state: status === 404 || status === 410 ? 'unavailable' : 'temporary' });
      }
    } finally {
      if (request === generation.current) pendingSlug.current = null;
    }
  }, [slug]);
  useEffect(() => {
    let active = true;
    // Defer initial load until after effects subscribe; stale generations cannot overwrite state.
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; generation.current += 1; pendingSlug.current = null; };
  }, [load]);

  const photo = safePublicUrl(organization?.cover_image_url, true);
  return <SafeAreaView style={styles.page} edges={['top','left','right','bottom']}>
    <ScrollView contentContainerStyle={styles.content}>
      <Button mode="text" icon="arrow-left" contentStyle={!loading && !organization ? styles.touchTarget : undefined}
        onPress={() => router.canGoBack() ? router.back() : router.replace('/explore' as any)}>Explore</Button>
      {loading ? <ActivityIndicator /> : !organization ? <View style={styles.block}>
        <Text accessibilityRole="alert" style={styles.error}>{temporary
          ? 'This organisation profile couldn’t load.'
          : 'This organisation profile is unavailable.'}</Text>
        {temporary ? <Button contentStyle={styles.touchTarget} onPress={() => void load()}>Try again</Button> : null}
      </View> : <>
        {photo ? <Image source={{ uri: photo }} accessibilityLabel={organization.name} resizeMode="cover" style={styles.cover} /> : null}
        <Text variant="headlineMedium" style={styles.title}>{organization.name}</Text>
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.block}>
          <Text variant="titleLarge" style={styles.title}>About {organization.name}</Text>
          <Text style={styles.body}>{organization.about || 'This organisation will share more details soon.'}</Text>
        </Card.Content></Card>
        <Button mode="contained" onPress={() => router.push({ pathname: '/shifts/public-board', params: { organization: String(organization.id) } } as any)}>See public shifts</Button>
        <Button mode="outlined" accessibilityLabel={showQr ? 'Hide organisation QR code' : 'Show organisation QR code'} contentStyle={{ minHeight: 44 }} onPress={() => setShowQr(!showQr)}>{showQr ? 'Hide organisation QR code' : 'Show organisation QR code'}</Button>
        {showQr ? <ShareQr kind="organization" value={organization.slug} origin={publicWebOrigin()} /> : null}
        <Button mode="outlined" onPress={() => void Share.share({ message: publicWebUrl('/organization/' + encodeURIComponent(organization.slug)) }).catch(() => {})}>Share organisation profile</Button>
      </>}
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  title: { color: colors.textPrimary, fontWeight: '700' },
  card: { borderColor: colors.border, backgroundColor: colors.surfaceBg, borderRadius: radius.card },
  cover: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.card },
  block: { gap: space.md },
  body: { color: colors.textSecondary, lineHeight: 24, fontSize: 16 },
  error: { color: colors.status.red.fg },
  touchTarget: { minHeight: 44 },
});

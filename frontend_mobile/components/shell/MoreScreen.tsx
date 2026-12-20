import React, { Fragment, type ReactNode, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Switch } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HERO_BAR } from './ShellTabBar';
import { reloadAppAsync } from 'expo';
import { useRouter } from 'expo-router';
import {
  BookOpen,
  CalendarDays,
  CalendarCheck2,
  Newspaper,
  PenLine,
  Settings2,
  ScanLine,
  Users,
  ChevronRight,
  Clock,
  Gift,
  HardHat,
  LogOut,
  Moon,
  type LucideIcon,
  ShieldCheck,
  ShoppingBag,
  Star,
  Wallet,
} from 'lucide-react-native';
import DestinationSpot, { destinationSpotName } from '@/components/ui/DestinationSpot';
import { ConfirmDialog, IconTile, ScalePressable, SectionCard, type Tone } from '@/components/ui';
import { usePlatformTools } from '@/components/ParityToolsCard';
import { chemistTaskerApi } from '@/config/api';
import { openWebPage } from '@/features/explore/webLinks';
import { useLegalAgreementPrompt } from '@/components/LegalAgreementsPanel';
import { useAuth } from '@/context/AuthContext';
import { colorScheme, colors, font, radius, saveColorScheme, space, type } from '@/constants/tokens';
import { type MoreItem, useShell } from './ShellContext';
import { useRegisterMoreOrigin } from './SharedMoreFooter';

const toolIcons: Record<string, LucideIcon> = {
  '/workforce/employment-engagements': HardHat,
  '/manager/roster': CalendarDays,
  '/attendance': Clock,
  '/finance': Wallet,
  '/marketplace': ShoppingBag,
  '/marketplace/ethical/access': ShieldCheck,
  '/rewards/pills': Gift,
  '/profile/ratings': Star,
};

const TILE = 36;

const exploreItems: MoreItem[] = [
  { label: 'Public learning library', icon: BookOpen, route: '/explore/learning' },
  { label: 'Blog and news', icon: Newspaper, route: '/explore/blog' },
  { label: 'Public community', icon: Users, route: '/explore/hubs' },
];

function Row({
  item,
  tone,
  onPress,
  danger = false,
}: {
  item: MoreItem;
  tone: Tone;
  onPress: () => void;
  danger?: boolean;
}) {
  const Icon = item.icon;
  const spot = destinationSpotName(item.route ?? '');
  return (
    <ScalePressable static pressBg onPress={onPress} accessibilityLabel={item.label} style={styles.row}>
      {danger ? (
        <View style={styles.dangerTile} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Icon size={18} color={colors.status.red.fg} strokeWidth={1.75} />
        </View>
      ) : (
        <IconTile icon={spot ? <DestinationSpot name={spot} /> : <Icon />} tone={tone} size={TILE} />
      )}
      <Text style={[styles.label, danger ? styles.dangerLabel : null]}>
        {item.label}
      </Text>
      {danger ? null : <ChevronRight size={18} color={colors.textMuted} strokeWidth={1.75} />}
    </ScalePressable>
  );
}

function Rows({ items, tone, onItem }: { items: MoreItem[]; tone: Tone; onItem: (item: MoreItem) => void }) {
  return (
    <>
      {items.map((item, index) => (
        <Fragment key={`${item.label}-${item.route ?? index}`}>
          {index > 0 ? <View style={styles.divider} /> : null}
          <Row item={item} tone={tone} onPress={() => onItem(item)} />
        </Fragment>
      ))}
    </>
  );
}

function DarkModeRow() {
  const [on, setOn] = useState(colorScheme === 'dark');
  const [error, setError] = useState('');
  const change = async (next: boolean) => {
    setError('');
    try {
      saveColorScheme(next ? 'dark' : 'light');
    } catch {
      setError('Dark mode could not be saved. Try again.');
      return;
    }
    setOn(next);
    try {
      // Styles read the palette once at load, so the app restarts to apply the saved choice.
      // reloadAppAsync restarts the same bundle in release and dev builds; DevSettings.reload does nothing in release.
      await reloadAppAsync('Dark mode changed');
      // A working restart ends this screen first; if it is still here, the restart did nothing.
      setTimeout(() => setError('Close and reopen the app to apply this.'), 3000);
    } catch {
      setError('Close and reopen the app to apply this.');
    }
  };
  return (
    <>
      <ScalePressable static pressBg onPress={() => void change(!on)} accessibilityRole="switch" accessibilityState={{ checked: on }}
        accessibilityLabel="Dark mode" accessibilityHint="The app restarts to apply this." style={styles.row}>
        <IconTile icon={<Moon />} tone="blue" size={TILE} />
        <Text style={styles.label}>Dark mode</Text>
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Switch value={on} />
        </View>
      </ScalePressable>
      <Text accessibilityLiveRegion="polite" style={error ? styles.publisherError : styles.helper}>
        {error || 'The app restarts to apply this.'}
      </Text>
    </>
  );
}

/**
 * The More tab: every route the persona reaches outside the tab bar, by how often a phone user needs it.
 * `children` render after the groups, above Account (e.g. the manager activity feed).
 */
export function MoreScreen({ children }: { children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const shell = useShell();
  const registerMoreOrigin = useRegisterMoreOrigin();
  const tools = usePlatformTools();
  const router = useRouter();
  const { logout, user } = useAuth();
  const legalReview = useLegalAgreementPrompt(user?.id);
  const publisherId = user?.id == null ? null : String(user.id);
  const [publisherAccess, setPublisherAccess] = useState<{ id: string; allowed: boolean } | null>(null);
  const canPublish = publisherId !== null && publisherAccess?.id === publisherId && publisherAccess.allowed;
  const [publisherError, setPublisherError] = useState('');
  useEffect(() => {
    let active = true;
    if (publisherId === null) return () => { active = false; };
    // Results are scoped to the account ID; a previous account never reveals its editor link.
    void chemistTaskerApi.contentManagement.getMe().then(response => {
      if (active) setPublisherAccess({ id: publisherId, allowed: Boolean(response.administrator || Object.keys(response.areas || {}).length) });
    }).catch(() => { if (active) setPublisherAccess({ id: publisherId, allowed: false }); });
    return () => { active = false; };
  }, [publisherId]);
  // Sign out sits just above the tab bar, so a stray tap asks first.
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const open = (item: MoreItem) => {
    if (item.onPress) return item.onPress();
    if (!item.route) return;
    registerMoreOrigin?.(item.route, shell.tabs);
    shell.navigate(item.route);
  };

  const signOut = async () => {
    setSigningOut(true);
    try {
      await logout();
      router.replace('/login' as any);
    } finally {
      setSigningOut(false);
      setConfirmSignOut(false);
    }
  };

  const groups = shell.more
    .map((group) => ({
      ...group,
      items: group.tools
        ? tools.map((tool) => ({ label: tool.title, icon: toolIcons[tool.route] ?? Star, route: tool.route }))
        : (group.items ?? []).filter((item) => !item.hidden),
    }))
    .filter((group) => group.items.length > 0);
  const account = shell.account.filter((item) => !item.hidden);

  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + HERO_BAR + space.lg }]}>
      <Text accessibilityRole="header" style={styles.pageTitle}>More</Text>
      {groups.map((group) => (
        <SectionCard key={group.title} title={group.title} flush dense>
          <Rows items={group.items} tone={group.tone} onItem={open} />
        </SectionCard>
      ))}
      <SectionCard title="Explore" flush dense>
        <Rows items={exploreItems} tone="blue" onItem={open} />
      </SectionCard>
      {canPublish ? <SectionCard title="Publishing" flush dense>
        <Rows items={[{ label: 'Publishing workspace (web sign-in required)', icon: PenLine, onPress: () => {
          setPublisherError('');
          void openWebPage('/content').catch(() => setPublisherError('Publishing workspace could not open. Try again.'));
        } }]} tone="blue" onItem={open} />
        {publisherError ? <Text accessibilityRole="alert" style={styles.publisherError}>{publisherError}</Text> : null}
      </SectionCard> : null}
      {children}
      <SectionCard title="Mobile tools" flush dense>
        <Rows items={[
          { label: 'Scan a pharmacy or worker code', icon: ScanLine, route: '/share/scan' },
          { label: 'Saved QR contacts', icon: BookOpen, route: '/share/saved' },
          ...(['PHARMACIST', 'OTHER_STAFF'].includes(String(user?.role || '').toUpperCase()) ? [{ label: 'My next shifts and calendar', icon: CalendarCheck2, route: '/next-shifts' }] : []),
          { label: 'Security, notifications and permissions', icon: Settings2, route: '/settings/mobile' },
        ]} tone="blue" onItem={open} />
        <View style={styles.divider} />
        <DarkModeRow />
      </SectionCard>
      <SectionCard title="Account" flush dense>
        <Rows items={account} tone="violet" onItem={open} />
        {user?.id != null && <>
          <Row item={{ label: 'Legal agreements', icon: ShieldCheck, route: '/settings/mobile' }} tone="violet"
            onPress={() => open({ label: 'Legal agreements', icon: ShieldCheck, route: '/settings/mobile' })} />
          {legalReview ? <Text accessibilityLiveRegion="polite" style={styles.legalReview}>Please review your Terms of Service and Privacy Policy.</Text> : null}
        </>}
        {account.length || user?.id != null ? <View style={styles.divider} /> : null}
        <Row item={{ label: 'Sign out', icon: LogOut }} tone="violet" danger onPress={() => setConfirmSignOut(true)} />
      </SectionCard>
      <ConfirmDialog
        open={confirmSignOut}
        title="Sign out of ChemistTasker?"
        body="You will need to sign in again to see your shifts and messages."
        confirmLabel="Sign out"
        busyLabel="Signing out…"
        busy={signingOut}
        onConfirm={() => void signOut()}
        onClose={() => setConfirmSignOut(false)}
      />
    </ScrollView>
  );
}

/** Route file body for `app/<persona>/more.tsx`. */
export default MoreScreen;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  pageTitle: { color: colors.textNavy, fontFamily: font.outfit.medium, fontSize: type.headlineMedium.fontSize, lineHeight: type.headlineMedium.lineHeight, letterSpacing: type.headlineMedium.letterSpacing },
  content: { padding: space.lg, gap: space.lg,  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 56,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  label: {
    flex: 1,
    minWidth: 0,
    color: colors.textPrimary,
    fontFamily: font.inter.medium,
    fontSize: type.bodyLarge.fontSize,
    lineHeight: 20,
  },
  dangerTile: {
    width: TILE,
    height: TILE,
    borderRadius: radius.tileSm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.status.red.bg,
  },
  dangerLabel: { color: colors.status.red.fg },
  publisherError: { padding: space.md, color: colors.status.red.fg },
  legalReview: { color: colors.textSecondary, paddingHorizontal: space.md, paddingBottom: space.sm },
  helper: { color: colors.textSecondary, paddingHorizontal: space.lg, paddingBottom: space.md, marginLeft: TILE + space.md },
  // Inset to the label edge so each row's tile stays one column.
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: space.lg + TILE + space.md,
    backgroundColor: colors.border,
  },
});

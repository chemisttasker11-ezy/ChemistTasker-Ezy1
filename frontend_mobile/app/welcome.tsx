import React, { useLayoutEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { openWebPage } from '@/features/explore/webLinks';
import { useIsFocused, useNavigation, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, { FadeIn, FadeInUp, useReducedMotion } from 'react-native-reanimated';
import { ArrowRight, BookOpen, Building2, Check, LogIn, ShieldCheck, Smartphone, UserPlus, Users } from 'lucide-react-native';
import { Button, IconTile, ScalePressable, type Tone } from '@/components/ui';
import { AuthLink } from '@/components/AuthLayout';
import { colors, font, radius, space, tokens, touch, type } from '@/constants/tokens';
import { durations, easings } from '@/constants/motion';
import type { RegisterRole } from '@/utils/registerRole';

// Bundled mobile derivative of landing_next/public/assets/personas/pharmacy-team.png.
const heroPhoto = require('../assets/images/landing/pharmacy-team.webp');
// Full-colour public lockup, kept local for offline welcome screens.
const welcomeLogo = require('../assets/images/landing/chemisttasker-logo.png');
// The light sheet rides up over the band by this much (same as AuthLayout).
const SHEET_OVERLAP = 24;

// Web landing personas (landing_next persona-data.ts: each group's first entry; "New to pharmacy" = Pharmacy Student).
// Dot = the web accent in tokens; text, checks and the chosen border use the AA shade of the same hue.
const PERSONAS: {
    label: string;
    role: RegisterRole;
    dot: string;
    fg: string;
    bg: string;
    heading: string;
    benefits: string[];
}[] = [
    {
        label: 'Owner',
        role: 'OWNER',
        dot: colors.textNavy,
        fg: colors.textNavy,
        bg: colors.tone.blue.bg,
        heading: 'See the gap. Keep the pharmacy moving.',
        benefits: [
            'See open roster gaps alongside your team and pharmacy context.',
            'Offer work to your own people before widening the search.',
            'Keep attendance and invoices connected to the shift.',
        ],
    },
    {
        label: 'Pharmacist',
        role: 'PHARMACIST',
        dot: colors.primary,
        fg: colors.tone.violet.fg,
        bg: colors.tone.violet.bg,
        heading: 'Keep your next shift within reach.',
        benefits: [
            'Browse shifts by place and timing.',
            'Keep your availability and professional profile ready.',
            'Follow confirmed work through to its details and invoice.',
        ],
    },
    {
        label: 'Pharmacy team',
        role: 'OTHER_STAFF',
        dot: colors.secondary,
        fg: colors.tone.magenta.fg,
        bg: colors.tone.magenta.bg,
        heading: 'Know what your day looks like.',
        benefits: [
            'Check where and when you are rostered.',
            'Keep your availability current.',
            'Follow team conversations in Pharmacy Hub.',
        ],
    },
    {
        label: 'New to pharmacy',
        role: 'EXPLORER',
        dot: colors.tone.cyan.fg,
        fg: colors.tone.cyan.fg,
        bg: colors.tone.cyan.bg,
        heading: 'Find a starting point in pharmacy.',
        benefits: [
            'See what pharmacy opportunities are available.',
            'Explore learning and shared resources.',
            'Build a profile that can grow with you.',
        ],
    },
];

const VALUES: { icon: React.ReactElement; tone: Tone; title: string; line: string }[] = [
    { icon: <Building2 />, tone: 'violet', title: 'Pharmacy-first', line: 'Built around pharmacy work' },
    { icon: <Users />, tone: 'blue', title: 'One connected workforce', line: 'From your team to wider talent' },
    { icon: <Smartphone />, tone: 'magenta', title: 'Web & mobile', line: 'Wherever work takes you' },
    { icon: <ShieldCheck />, tone: 'cyan', title: 'Role-aware access', line: 'The right tools for each person' },
];

/** Match the public page hero’s white base with its cyan and pink washes. */
function WelcomeBackdrop() {
    return (
        <View accessible={false} pointerEvents="none" style={StyleSheet.absoluteFill}>
            <LinearGradient colors={['#FFFFFF', '#FBFCFF']} style={StyleSheet.absoluteFill} />
            <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
                <Defs>
                    <RadialGradient id="welcomeRose" cx="32%" cy="72%" rx="48%" ry="48%">
                        <Stop offset="0" stopColor="#FCEFFC" />
                        <Stop offset="1" stopColor="#FCEFFC" stopOpacity={0} />
                    </RadialGradient>
                    <RadialGradient id="welcomeCyan" cx="88%" cy="35%" rx="52%" ry="52%">
                        <Stop offset="0" stopColor="#E7FAFF" />
                        <Stop offset="1" stopColor="#E7FAFF" stopOpacity={0} />
                    </RadialGradient>
                </Defs>
                <Rect width="100%" height="100%" fill="url(#welcomeRose)" />
                <Rect width="100%" height="100%" fill="url(#welcomeCyan)" />
            </Svg>
        </View>
    );
}

/** Signed-out landing. Keep the whole team visible and the account actions easy to reach. */
export default function WelcomeScreen() {
    const router = useRouter();
    const navigation = useNavigation();
    const isFocused = useIsFocused();
    const { width, height, fontScale } = useWindowDimensions();
    const { bottom, left, right, top } = useSafeAreaInsets();
    const reduceMotion = useReducedMotion();
    const [role, setRole] = useState<RegisterRole | null>(null);
    useLayoutEffect(() => {
        if (Platform.OS !== 'ios' || !isFocused) return;
        navigation.setOptions({ statusBarStyle: 'dark' });
        return () => navigation.setOptions({ statusBarStyle: undefined });
    }, [isFocused, navigation]);
    const availableWidth = width - left - right;
    const compact = availableWidth < 380;
    const oneColumn = compact || fontScale >= 1.3;
    const pairAccounts = availableWidth >= 360 && fontScale < 1.25;
    // In landscape or at larger type sizes, let the actions scroll with the role chooser
    // rather than pinning a tall footer over the welcome content.
    const dockActions = height - top - bottom >= 580 && fontScale < 1.5;
    const persona = PERSONAS.find((item) => item.role === role);
    const welcomeActions = (
        <View style={styles.actions}>
            <View style={[styles.accountActions, pairAccounts && styles.accountActionsRow]}>
                <Button
                    label="Create account"
                    icon={<UserPlus />}
                    haptic="medium"
                    style={pairAccounts ? styles.createButton : undefined}
                    onPress={() => router.push(role ? { pathname: '/register', params: { role } } : '/register')}
                />
                <Button variant="outlined" label="Sign in" icon={<LogIn />} style={pairAccounts ? styles.signInButton : undefined}
                    onPress={() => router.push('/login')} />
            </View>
            <ScalePressable
                pressBg
                accessibilityRole="button"
                accessibilityLabel="Browse shifts"
                onPress={() => router.push('/shifts/public-board')}
                style={styles.browseShifts}
            >
                <Text style={styles.browseShiftsText}>Browse shifts</Text>
                <ArrowRight size={16} color={colors.accentStrong} />
            </ScalePressable>
        </View>
    );

    return (
        <View style={styles.container}>
            {isFocused ? <StatusBar style="dark" /> : null}
            <View style={{ height: top }} />
            <SafeAreaView style={styles.flex} edges={['left', 'right']}>
                <ScrollView contentContainerStyle={[styles.scrollContent, !dockActions && { paddingBottom: bottom }]} showsVerticalScrollIndicator={false}>
                    <View style={[styles.band, compact ? styles.gutterCompact : null]}>
                        <WelcomeBackdrop />
                        <View style={styles.column}>
                            <Animated.View
                                entering={reduceMotion ? undefined : FadeIn.duration(durations.slow).easing(easings.smoothOut)}
                                style={styles.pitch}
                            >
                                <Image
                                    source={welcomeLogo}
                                    style={styles.brandLogo}
                                    contentFit="contain"
                                    priority="high"
                                    accessible
                                    accessibilityLabel="ChemistTasker"
                                />
                                <Text accessibilityRole="header" style={[styles.headline, compact && styles.headlineCompact]} maxFontSizeMultiplier={1.6}>
                                    {'Locum shifts.\nPharmacy teams.\n'}
                                    <Text style={styles.headlineAccent}>Better together.</Text>
                                </Text>
                                <Text style={styles.lede} maxFontSizeMultiplier={1.6}>
                                    Find pharmacy work, discover talent and keep your team connected.
                                </Text>
                            </Animated.View>

                            <Animated.View
                                entering={
                                    reduceMotion
                                        ? undefined
                                        : FadeInUp.duration(durations.slow).delay(durations.micro).easing(easings.smoothOut)
                                }
                                style={styles.photoGroup}
                            >
                                <LinearGradient
                                    colors={['#F3F5FC', '#ECF6FC', '#EAE6F7']}
                                    start={{ x: 0, y: 0 }}
                                    end={{ x: 1, y: 1 }}
                                    style={styles.photo}
                                >
                                    <Image
                                        source={heroPhoto}
                                        style={StyleSheet.absoluteFill}
                                        contentFit="contain"
                                        contentPosition="bottom center"
                                        priority="high"
                                        accessible
                                        accessibilityLabel="A ChemistTasker pharmacy team"
                                    />
                                </LinearGradient>
                                <Text style={styles.captionText} maxFontSizeMultiplier={1.6}>
                                    People at the heart of pharmacy.
                                </Text>
                            </Animated.View>
                        </View>
                    </View>

                    <View style={[styles.sheet, compact ? styles.gutterCompact : null]}>
                        <View style={[styles.column, styles.sheetColumn]}>
                            <View style={styles.section}>
                                <Text accessibilityRole="header" style={styles.sectionTitle}>
                                    Find your workspace
                                </Text>
                                <Text style={styles.sectionIntro}>Choose your role to see what you can do.</Text>
                                <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Choose your role">
                                    {PERSONAS.map((item) => {
                                        const selected = item.role === role;
                                        return (
                                            <ScalePressable
                                                key={item.role}
                                                pressBg
                                                haptic="selection"
                                                // Tapping the chosen chip again clears it, so Create account opens with no role.
                                                onPress={() => setRole(selected ? null : item.role)}
                                                accessibilityRole="radio"
                                                aria-checked={selected}
                                                accessibilityState={{ checked: selected }}
                                                accessibilityLabel={item.label}
                                                style={[
                                                    styles.chip,
                                                    selected ? { borderColor: item.fg, backgroundColor: item.bg } : null,
                                                ]}
                                            >
                                                <View style={[styles.chipDot, { backgroundColor: item.dot }]} />
                                                <Text style={[styles.chipText, selected ? { color: item.fg } : null]}>
                                                    {item.label}
                                                </Text>
                                            </ScalePressable>
                                        );
                                    })}
                                </View>

                                {persona ? (
                                    <Animated.View
                                        key={persona.role}
                                        entering={reduceMotion ? undefined : FadeIn.duration(durations.quick)}
                                        accessibilityLiveRegion="polite"
                                        style={[styles.personaCard, { backgroundColor: persona.bg }]}
                                    >
                                        <Text style={styles.personaHeading}>{persona.heading}</Text>
                                        {persona.benefits.map((benefit) => (
                                            <View key={benefit} style={styles.benefit}>
                                                <Check size={18} color={persona.fg} strokeWidth={2} style={styles.benefitIcon} />
                                                <Text style={styles.benefitText}>{benefit}</Text>
                                            </View>
                                        ))}
                                    </Animated.View>
                                ) : null}
                            </View>

                            {!dockActions ? welcomeActions : null}

                            <Text accessibilityRole="header" style={styles.sectionTitle}>Built around pharmacy work</Text>
                            <View style={styles.values}>
                                {VALUES.map((value) => (
                                    <View
                                        key={value.title}
                                        accessible
                                        style={[styles.value, oneColumn ? styles.valueRow : styles.valueCell]}
                                    >
                                        <IconTile icon={value.icon} tone={value.tone} size={36} />
                                        <View style={styles.valueText}>
                                            <Text style={styles.valueTitle} maxFontSizeMultiplier={1.4}>
                                                {value.title}
                                            </Text>
                                            <Text style={styles.valueLine} maxFontSizeMultiplier={1.4}>
                                                {value.line}
                                            </Text>
                                        </View>
                                    </View>
                                ))}
                            </View>

                            <View style={styles.section}>
                                <Text accessibilityRole="header" style={styles.sectionTitle}>Explore ChemistTasker</Text>
                                <ScalePressable pressBg onPress={() => router.push('/explore' as any)} accessibilityRole="button" accessibilityLabel="Explore learning, community, blog and news" style={styles.exploreLink}>
                                    <BookOpen size={22} color={colors.primary} />
                                    <Text style={styles.exploreText}>Learning, community, blog and news</Text>
                                </ScalePressable>
                            </View>
                            {/* Links are 44pt AuthLinks on their own row; inline Text links are too small to tap. */}
                            <Text style={styles.footerText}>By continuing, you agree to our</Text>
                            <View style={styles.legalLinks}>
                                <AuthLink label="Terms of Service" onPress={() => void openWebPage('/terms-of-service').catch(() => {})} />
                                <AuthLink label="Privacy Policy" onPress={() => void openWebPage('/privacy-policy').catch(() => {})} />
                            </View>
                        </View>
                    </View>
                </ScrollView>

                {dockActions ? <View
                    style={[
                        styles.bar,
                        compact ? styles.gutterCompact : null,
                        { paddingBottom: bottom + space.xs },
                    ]}
                >
                    <View style={styles.column}>{welcomeActions}</View>
                </View> : null}
            </SafeAreaView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#FFFFFF' },
    flex: { flex: 1 },
    scrollContent: { flexGrow: 1 },
    band: {
        backgroundColor: '#FBFCFF',
        paddingHorizontal: space.xl,
        paddingTop: space.lg,
        paddingBottom: space.lg + SHEET_OVERLAP,
    },
    gutterCompact: { paddingHorizontal: space.lg },
    column: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: space.lg },
    pitch: { gap: space.sm },
    brandLogo: { width: 120, height: 50, marginBottom: space.xs },
    headlineCompact: { fontSize: 32, lineHeight: 36 },
    headline: {
        color: tokens.light.textNavy,
        fontFamily: type.displayLarge.fontFamily,
        fontSize: type.displayLarge.fontSize,
        lineHeight: type.displayLarge.lineHeight,
        letterSpacing: type.displayLarge.letterSpacing,
    },
    headlineAccent: { color: tokens.light.accentStrong },
    lede: {
        color: tokens.light.textSecondary,
        fontFamily: font.inter.regular,
        fontSize: type.bodyLarge.fontSize,
        lineHeight: type.bodyLarge.lineHeight,
        maxWidth: 420,
    },
    photoGroup: { gap: space.sm },
    photo: {
        width: '100%',
        aspectRatio: 1672 / 941,
        overflow: 'hidden',
        borderRadius: radius.card,
        borderCurve: 'continuous',
        backgroundColor: '#ECF6FC',
    },
    captionText: {
        color: tokens.light.textSecondary,
        fontFamily: font.inter.semiBold,
        fontSize: type.labelMedium.fontSize,
        lineHeight: type.labelMedium.lineHeight,
        paddingHorizontal: space.xs,
    },
    sheet: {
        flexGrow: 1,
        marginTop: -SHEET_OVERLAP,
        paddingHorizontal: space.xl,
        paddingTop: space['2xl'],
        paddingBottom: space['2xl'],
        borderTopLeftRadius: radius.sheet,
        borderTopRightRadius: radius.sheet,
        borderCurve: 'continuous',
        backgroundColor: colors.pageBg,
    },
    sheetColumn: { gap: space['2xl'] },
    section: { gap: space.md },
    sectionIntro: {
        color: colors.textSecondary,
        fontFamily: font.inter.regular,
        fontSize: type.bodyLarge.fontSize,
        lineHeight: type.bodyLarge.lineHeight,
        marginTop: -space.xs,
    },
    exploreLink: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: colors.surfaceBg, borderColor: colors.border, borderWidth: 1 },
    exploreText: { flex: 1, flexShrink: 1, color: colors.textPrimary, fontFamily: font.inter.semiBold, fontSize: 15 },
    sectionTitle: {
        color: colors.textPrimary,
        fontFamily: type.titleMedium.fontFamily,
        fontSize: type.titleMedium.fontSize,
        lineHeight: type.titleMedium.lineHeight,
        letterSpacing: type.titleMedium.letterSpacing,
    },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    chip: {
        minHeight: touch.min,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingHorizontal: space.lg,
        borderRadius: radius.pill,
        borderWidth: 1.5,
        borderColor: colors.inputBorder,
        backgroundColor: colors.surfaceBg,
    },
    chipDot: { width: 8, height: 8, borderRadius: radius.pill },
    chipText: {
        flexShrink: 1,
        color: colors.textPrimary,
        fontFamily: font.inter.semiBold,
        fontSize: type.labelLarge.fontSize,
        lineHeight: type.labelLarge.lineHeight,
    },
    personaCard: {
        gap: space.md,
        padding: space.xl,
        borderRadius: radius.card,
        borderCurve: 'continuous',
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceBg,
    },
    personaHeading: {
        color: colors.textPrimary,
        fontFamily: type.titleMedium.fontFamily,
        fontSize: type.titleMedium.fontSize,
        lineHeight: type.titleMedium.lineHeight,
        letterSpacing: type.titleMedium.letterSpacing,
    },
    benefit: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
    benefitIcon: { marginTop: 2 },
    benefitText: {
        flex: 1,
        color: colors.textSecondary,
        fontFamily: font.inter.regular,
        fontSize: type.bodyMedium.fontSize,
        lineHeight: type.bodyMedium.lineHeight,
    },
    values: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        rowGap: space.xl,
        columnGap: space.lg,
        padding: space.xl,
        borderRadius: radius.card,
        borderCurve: 'continuous',
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceBg,
    },
    value: { gap: space.md },
    // Two per row: the gap is taken out of the basis before the cells grow into the line.
    valueCell: { flexBasis: '40%', flexGrow: 1 },
    valueRow: { width: '100%', flexDirection: 'row', alignItems: 'center' },
    valueText: { flexShrink: 1, gap: space.xxs },
    valueTitle: {
        color: colors.textPrimary,
        fontFamily: font.inter.semiBold,
        fontSize: type.labelLarge.fontSize,
        lineHeight: type.labelLarge.lineHeight,
    },
    valueLine: {
        color: colors.textSecondary,
        fontFamily: font.inter.regular,
        fontSize: type.bodySmall.fontSize,
        lineHeight: type.bodySmall.lineHeight,
    },
    footerText: {
        color: colors.textSecondary,
        fontFamily: font.inter.regular,
        fontSize: type.bodySmall.fontSize,
        lineHeight: type.bodySmall.lineHeight,
        textAlign: 'center',
        paddingHorizontal: space.sm,
    },
    legalLinks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, justifyContent: 'center', marginTop: -space.sm },
    bar: {
        paddingHorizontal: space.xl,
        paddingTop: space.md,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.border,
        backgroundColor: colors.surfaceBg,
    },
    actions: { gap: space.xs },
    accountActions: { gap: space.sm },
    accountActionsRow: { flexDirection: 'row' },
    createButton: { flex: 1.35 },
    signInButton: { flex: 1 },
    browseShifts: {
        minHeight: touch.min,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.sm,
        padding: space.sm,
        borderRadius: radius.control,
    },
    browseShiftsText: {
        flexShrink: 1,
        color: colors.accentStrong,
        fontFamily: font.inter.semiBold,
        fontSize: type.labelLarge.fontSize,
        lineHeight: type.labelLarge.lineHeight,
        textAlign: 'center',
    },
});

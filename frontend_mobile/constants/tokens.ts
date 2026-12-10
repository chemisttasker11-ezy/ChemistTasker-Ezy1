import { Platform } from 'react-native';

export type ColorScheme = 'light' | 'dark';
const COLOR_SCHEME_KEY = 'ct-theme-mode';

// About 230 module-level StyleSheets read `colors` once, so the scheme is read synchronously here and is fixed
// for the JS run; changing it saves the choice and reloads the app. Any read failure (tests, web, locked keychain) => light.
function readColorScheme(): ColorScheme {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-secure-store').getItem(COLOR_SCHEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export const colorScheme: ColorScheme = readColorScheme();
export const isDark = colorScheme === 'dark';

export function saveColorScheme(scheme: ColorScheme) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SecureStore = require('expo-secure-store');
  SecureStore.setItem(COLOR_SCHEME_KEY, scheme, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
}

/** A rare legacy colour: light keeps it exactly, dark uses the given semantic token. */
export function themed(light: string, dark: string): string {
  return isDark ? dark : light;
}

export const font = {
  outfit: {
    medium: Platform.OS === 'ios' ? 'Outfit-Medium' : 'Outfit_500Medium',
    semiBold: Platform.OS === 'ios' ? 'Outfit-SemiBold' : 'Outfit_600SemiBold',
  },
  inter: {
    regular: Platform.OS === 'ios' ? 'Inter-Regular' : 'Inter_400Regular',
    medium: Platform.OS === 'ios' ? 'Inter-Medium' : 'Inter_500Medium',
    semiBold: Platform.OS === 'ios' ? 'Inter-SemiBold' : 'Inter_600SemiBold',
  },
} as const;

export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  '2xl': 24,
  '3xl': 32,
} as const;

export const radius = {
  sheet: 24,
  card: 20,
  banner: 20,
  nested: 14,
  control: 12,
  tileSm: 9,
  pill: 999,
} as const;

export const elevation = {
  floating: {
    shadowColor: '#021F4C',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 8,
  },
} as const;

export const touch = {
  min: Platform.OS === 'android' ? 48 : 44,
} as const;

// Web signed-out brand panel (landing_next AuthLayout): 145deg navy -> deep violet (67%) -> deep magenta. White text >= 7.41:1 on every stop.
export const gradient = {
  brand: { colors: ['#021F4C', '#421CAD', '#9D028E'], locations: [0, 0.67, 1] },
} as const;

export const type = {
  displayLarge: {
    fontFamily: font.outfit.medium,
    family: font.outfit.medium,
    fontSize: 36,
    size: 36,
    fontWeight: '500' as const,
    weight: '500' as const,
    lineHeight: 40,
    letterSpacing: -0.9,
  },
  displayMedium: {
    fontFamily: font.outfit.medium,
    family: font.outfit.medium,
    fontSize: 28,
    size: 28,
    fontWeight: '500' as const,
    weight: '500' as const,
    lineHeight: 32,
    letterSpacing: -0.7,
  },
  displaySmall: {
    fontFamily: font.outfit.medium,
    family: font.outfit.medium,
    fontSize: 26,
    size: 26,
    fontWeight: '500' as const,
    weight: '500' as const,
    lineHeight: 30,
    letterSpacing: -0.65,
  },
  headlineLarge: {
    fontFamily: font.outfit.medium,
    family: font.outfit.medium,
    fontSize: 26,
    size: 26,
    fontWeight: '500' as const,
    weight: '500' as const,
    lineHeight: 30,
    letterSpacing: -0.65,
  },
  headlineMedium: {
    fontFamily: font.outfit.medium,
    family: font.outfit.medium,
    fontSize: 24,
    size: 24,
    fontWeight: '500' as const,
    weight: '500' as const,
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  headlineSmall: {
    fontFamily: font.outfit.medium,
    family: font.outfit.medium,
    fontSize: 22,
    size: 22,
    fontWeight: '500' as const,
    weight: '500' as const,
    lineHeight: 26,
    letterSpacing: -0.3,
  },
  titleLarge: {
    fontFamily: font.outfit.medium,
    family: font.outfit.medium,
    fontSize: 20,
    size: 20,
    fontWeight: '500' as const,
    weight: '500' as const,
    lineHeight: 25,
    letterSpacing: -0.3,
  },
  titleMedium: {
    fontFamily: font.outfit.medium,
    family: font.outfit.medium,
    fontSize: 18,
    size: 18,
    fontWeight: '500' as const,
    weight: '500' as const,
    lineHeight: 23,
    letterSpacing: -0.27,
  },
  titleSmall: {
    fontFamily: font.outfit.medium,
    family: font.outfit.medium,
    fontSize: 16,
    size: 16,
    fontWeight: '500' as const,
    weight: '500' as const,
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  bodyLarge: {
    fontFamily: font.inter.regular,
    family: font.inter.regular,
    fontSize: 15,
    size: 15,
    fontWeight: '400' as const,
    weight: '400' as const,
    lineHeight: 23,
    letterSpacing: 0,
  },
  bodyMedium: {
    fontFamily: font.inter.regular,
    family: font.inter.regular,
    fontSize: 14,
    size: 14,
    fontWeight: '400' as const,
    weight: '400' as const,
    lineHeight: 21,
    letterSpacing: 0,
  },
  bodySmall: {
    fontFamily: font.inter.regular,
    family: font.inter.regular,
    fontSize: 13,
    size: 13,
    fontWeight: '400' as const,
    weight: '400' as const,
    lineHeight: 19,
    letterSpacing: 0,
  },
  labelLarge: {
    fontFamily: font.inter.semiBold,
    family: font.inter.semiBold,
    fontSize: 14,
    size: 14,
    fontWeight: '600' as const,
    weight: '600' as const,
    lineHeight: 20,
    letterSpacing: 0,
  },
  labelMedium: {
    fontFamily: font.inter.semiBold,
    family: font.inter.semiBold,
    fontSize: 12.5,
    size: 12.5,
    fontWeight: '600' as const,
    weight: '600' as const,
    lineHeight: 16,
    letterSpacing: 0,
  },
  labelSmall: {
    fontFamily: font.inter.medium,
    family: font.inter.medium,
    fontSize: 11.5,
    size: 11.5,
    fontWeight: '500' as const,
    weight: '500' as const,
    lineHeight: 16,
    letterSpacing: 0,
  },
} as const;

export const tokens = {
  light: {
    brandNavy: '#021F4C',
    primary: '#421CAD',
    primaryPressed: '#1D0A56',
    primarySoft: '#E4E5FF',
    accentStrong: '#421CAD',
    secondary: '#C000B4',
    pageBg: '#F7F9FC',
    surfaceBg: '#FFFFFF',
    elevatedBg: '#FFFFFF',
    subtleBg: '#F7F8FC',
    inputBg: '#FFFFFF',
    pressBg: 'rgba(226,232,240,0.50)',
    border: '#E5ECF7',
    inputBorder: '#D9E0EC',
    textPrimary: '#06123A',
    textSecondary: '#3D4766',
    textMuted: '#525D7A',
    disabledBg: '#F1F5F9',
    disabledFg: '#94A3B8',
    scrim: 'rgba(6,18,58,0.48)',
    onPrimary: '#FFFFFF',
    // Legacy hard-coded shades, kept exact in light; dark maps each to its semantic tier.
    textStrong: '#111827',
    textBody: '#4B5563',
    textSubtle: '#6B7280',
    textFaint: '#9CA3AF',
    textNavy: '#021F4C',
    divider: '#E5E7EB',
    surfaceMuted: '#F9FAFB',
    accent: '#421CAD',
    accentText: '#421CAD',
    accentSoftBg: '#F4F4FE',
    danger: '#DC2626',
    dangerText: '#B91C1C',
    dangerSoftBg: '#FEF2F2',
    // Profile screens' header: pastel gradient, glass chips and the avatar ring.
    profileHero: ['#D7E8FF', '#E9D5FF', '#F9C2DE'],
    heroGlass: 'rgba(255,255,255,0.86)',
    heroRing: 'rgba(255,255,255,0.96)',
    tone: {
      violet: { bg: '#EFE9FD', fg: '#3C18A8', border: '#D5C8FA' },
      blue: { bg: '#E6F1FC', fg: '#0063A8' },
      cyan: { bg: '#DFF7F9', fg: '#007486' },
      magenta: { bg: '#FCE6F8', fg: '#A3008F' },
    },
    status: {
      green: { solid: '#117A50', bg: '#E4F5EA', fg: '#17663A' },
      amber: { solid: '#A15C07', bg: '#FDF0D9', fg: '#8A4B00' },
      red: { solid: '#C9364A', bg: '#FDE8E7', fg: '#B42318' },
    },
    // Owner's palette mapping: owner/admin violet, pharmacist blue, other staff cyan, explorer magenta, organization navy.
    persona: {
      owner: { softBg: '#F4F4FE', accentFill: '#421CAD', textAA: '#421CAD' },
      pharmacist: { softBg: '#EEF6FE', accentFill: '#028DE0', textAA: '#0369A1' },
      otherStaff: { softBg: '#E2FAFF', accentFill: '#068291', textAA: '#007486' },
      explorer: { softBg: '#FEF0FB', accentFill: '#CD06BA', textAA: '#9D028E' },
      organization: { softBg: '#F0F6FE', accentFill: '#021F4C', textAA: '#021F4C' },
      admin: { softBg: '#F4F4FE', accentFill: '#421CAD', textAA: '#421CAD' },
    },
  },
  dark: {
    brandNavy: '#021F4C',
    primary: '#AA81E9',
    primaryPressed: '#9A6EE2',
    primarySoft: 'rgba(170,129,233,0.18)',
    accentStrong: '#B9A5F5',
    secondary: '#F09BE4',
    pageBg: '#08111F',
    surfaceBg: '#101A2D',
    elevatedBg: '#142036',
    subtleBg: 'rgba(255,255,255,0.03)',
    inputBg: '#0C1628',
    pressBg: 'rgba(255,255,255,0.06)',
    border: 'rgba(148,163,184,0.24)',
    inputBorder: 'rgba(148,163,184,0.24)',
    textPrimary: '#EAF1FF',
    textSecondary: '#A9B8D3',
    textMuted: '#8E9BB5',
    disabledBg: 'rgba(255,255,255,0.08)',
    disabledFg: 'rgba(234,241,255,0.38)',
    scrim: 'rgba(2,8,23,0.68)',
    onPrimary: '#101A2D',
    textStrong: '#EAF1FF',
    textBody: '#A9B8D3',
    textSubtle: '#8E9BB5',
    textFaint: '#8E9BB5',
    textNavy: '#EAF1FF',
    divider: 'rgba(148,163,184,0.24)',
    surfaceMuted: '#0C1628',
    accent: '#AA81E9',
    accentText: '#AA81E9',
    accentSoftBg: 'rgba(66,28,173,0.18)',
    danger: '#F7A39B',
    dangerText: '#F7A39B',
    dangerSoftBg: 'rgba(240,106,94,0.18)',
    profileHero: ['#132A4D', '#26194F', '#3B1841'],
    heroGlass: 'rgba(16,26,45,0.86)',
    heroRing: 'rgba(16,26,45,0.96)',
    tone: {
      violet: { bg: 'rgba(139,108,240,0.18)', fg: '#C6B6F7', border: '#C6B6F7' },
      blue: { bg: 'rgba(63,155,232,0.18)', fg: '#8CC6F5' },
      cyan: { bg: 'rgba(34,184,201,0.18)', fg: '#7FDCE6' },
      magenta: { bg: 'rgba(214,59,196,0.18)', fg: '#F09BE4' },
    },
    status: {
      green: { solid: '#34C27A', bg: 'rgba(52,194,122,0.18)', fg: '#8EE0B3' },
      amber: { solid: '#F5B85A', bg: 'rgba(240,168,58,0.18)', fg: '#F6C77E' },
      red: { solid: '#FF8A97', bg: 'rgba(240,106,94,0.18)', fg: '#F7A39B' },
    },
    persona: {
      owner: { softBg: 'rgba(66,28,173,0.18)', accentFill: '#421CAD', textAA: '#AAAAFE' },
      pharmacist: { softBg: 'rgba(2,141,224,0.18)', accentFill: '#028DE0', textAA: '#6CBCFF' },
      otherStaff: { softBg: 'rgba(1,194,217,0.18)', accentFill: '#068291', textAA: '#53E7FE' },
      explorer: { softBg: 'rgba(205,6,186,0.18)', accentFill: '#CD06BA', textAA: '#FF7AEA' },
      organization: { softBg: 'rgba(115,150,205,0.18)', accentFill: '#7396CD', textAA: '#B6D3FF' },
      admin: { softBg: 'rgba(66,28,173,0.18)', accentFill: '#421CAD', textAA: '#AAAAFE' },
    },
  },
  space,
  radius,
  elevation,
  font,
  type,
  touch,
  gradient,
} as const;

export const colors = isDark ? tokens.dark : tokens.light;
export const tone = colors.tone;
export const status = colors.status;
export const persona = colors.persona;
export const spacing = space;

export type Tokens = typeof tokens;
export type ColorTokens = typeof tokens.light;
export type SpaceTokens = typeof space;
export type RadiusTokens = typeof radius;
export type TypeTokens = typeof type;

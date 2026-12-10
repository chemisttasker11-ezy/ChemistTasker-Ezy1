import { MD3DarkTheme, MD3LightTheme, configureFonts } from 'react-native-paper';
import { colors, isDark, tokens, spacing as tokenSpacing } from './tokens';

const paperBase = isDark ? MD3DarkTheme : MD3LightTheme;
const inverse = isDark ? tokens.light : tokens.dark;

export const brandColors = {
  navy: colors.brandNavy,
  purple: colors.primary,
  magenta: colors.secondary,
  cyan: colors.tone.cyan.fg,
  blue: colors.tone.blue.fg,
  mist: colors.pageBg,
  white: colors.surfaceBg,
  text: colors.textPrimary,
  primary: colors.primary,
  secondary: colors.secondary,
  info: colors.tone.blue.fg,
  background: colors.pageBg,
  surface: colors.surfaceBg,
  surfaceMuted: colors.subtleBg,
  body: colors.textSecondary,
  border: colors.border,
  borderSoft: colors.subtleBg,
  success: colors.status.green.solid,
  successSoft: colors.status.green.bg,
  warning: colors.status.amber.solid,
  warningSoft: colors.status.amber.bg,
  danger: colors.status.red.solid,
  dangerSoft: colors.status.red.bg,
} as const;

export const personaPalettes = {
  owner: {
    accent: colors.persona.owner.accentFill,
    soft: colors.persona.owner.softBg,
    textAA: colors.persona.owner.textAA,
  },
  pharmacist: {
    accent: colors.persona.pharmacist.accentFill,
    soft: colors.persona.pharmacist.softBg,
    textAA: colors.persona.pharmacist.textAA,
  },
  otherStaff: {
    accent: colors.persona.otherStaff.accentFill,
    soft: colors.persona.otherStaff.softBg,
    textAA: colors.persona.otherStaff.textAA,
  },
  explorer: {
    accent: colors.persona.explorer.accentFill,
    soft: colors.persona.explorer.softBg,
    textAA: colors.persona.explorer.textAA,
  },
  organization: {
    accent: colors.persona.organization.accentFill,
    soft: colors.persona.organization.softBg,
    textAA: colors.persona.organization.textAA,
  },
  admin: {
    accent: colors.persona.admin.accentFill,
    soft: colors.persona.admin.softBg,
    textAA: colors.persona.admin.textAA,
  },
} as const;

export type PersonaPalette = (typeof personaPalettes)[keyof typeof personaPalettes];

export function getPersonaPalette(role?: string | null): PersonaPalette {
  const normalized = String(role || '').toUpperCase();
  if (['ORGANIZATION', 'ORG_ADMIN', 'ORG_OWNER', 'ORG_STAFF', 'CHIEF_ADMIN', 'REGION_ADMIN'].includes(normalized)) {
    return personaPalettes.organization;
  }
  if (normalized === 'PHARMACIST') return personaPalettes.pharmacist;
  if (normalized === 'OTHER_STAFF') return personaPalettes.otherStaff;
  if (normalized === 'EXPLORER') return personaPalettes.explorer;
  if (normalized === 'ADMIN') return personaPalettes.admin;
  return personaPalettes.owner;
}

export const spacing = {
  xs: tokenSpacing.xs,
  sm: tokenSpacing.sm,
  md: tokenSpacing.lg, // 16
  lg: tokenSpacing['2xl'], // 24
  xl: tokenSpacing['3xl'], // 32
} as const;

export const statusColors = {
  confirmed: colors.status.green.solid,
  pending: colors.status.amber.solid,
  cancelled: colors.status.red.solid,
  completed: colors.primary,
} as const;

const paperFontConfig = {
  displayLarge: {
    fontFamily: tokens.type.displayLarge.fontFamily,
    fontSize: tokens.type.displayLarge.fontSize,
    lineHeight: tokens.type.displayLarge.lineHeight,
    letterSpacing: tokens.type.displayLarge.letterSpacing,
    fontWeight: '500' as const,
  },
  displayMedium: {
    fontFamily: tokens.type.displayMedium.fontFamily,
    fontSize: tokens.type.displayMedium.fontSize,
    lineHeight: tokens.type.displayMedium.lineHeight,
    letterSpacing: tokens.type.displayMedium.letterSpacing,
    fontWeight: '500' as const,
  },
  displaySmall: {
    fontFamily: tokens.type.displaySmall.fontFamily,
    fontSize: tokens.type.displaySmall.fontSize,
    lineHeight: tokens.type.displaySmall.lineHeight,
    letterSpacing: tokens.type.displaySmall.letterSpacing,
    fontWeight: '500' as const,
  },
  headlineLarge: {
    fontFamily: tokens.type.headlineLarge.fontFamily,
    fontSize: tokens.type.headlineLarge.fontSize,
    lineHeight: tokens.type.headlineLarge.lineHeight,
    letterSpacing: tokens.type.headlineLarge.letterSpacing,
    fontWeight: '500' as const,
  },
  headlineMedium: {
    fontFamily: tokens.type.headlineMedium.fontFamily,
    fontSize: tokens.type.headlineMedium.fontSize,
    lineHeight: tokens.type.headlineMedium.lineHeight,
    letterSpacing: tokens.type.headlineMedium.letterSpacing,
    fontWeight: '500' as const,
  },
  headlineSmall: {
    fontFamily: tokens.type.headlineSmall.fontFamily,
    fontSize: tokens.type.headlineSmall.fontSize,
    lineHeight: tokens.type.headlineSmall.lineHeight,
    letterSpacing: tokens.type.headlineSmall.letterSpacing,
    fontWeight: '500' as const,
  },
  titleLarge: {
    fontFamily: tokens.type.titleLarge.fontFamily,
    fontSize: tokens.type.titleLarge.fontSize,
    lineHeight: tokens.type.titleLarge.lineHeight,
    letterSpacing: tokens.type.titleLarge.letterSpacing,
    fontWeight: '500' as const,
  },
  titleMedium: {
    fontFamily: tokens.type.titleMedium.fontFamily,
    fontSize: tokens.type.titleMedium.fontSize,
    lineHeight: tokens.type.titleMedium.lineHeight,
    letterSpacing: tokens.type.titleMedium.letterSpacing,
    fontWeight: '500' as const,
  },
  titleSmall: {
    fontFamily: tokens.type.titleSmall.fontFamily,
    fontSize: tokens.type.titleSmall.fontSize,
    lineHeight: tokens.type.titleSmall.lineHeight,
    letterSpacing: tokens.type.titleSmall.letterSpacing,
    fontWeight: '500' as const,
  },
  bodyLarge: {
    fontFamily: tokens.type.bodyLarge.fontFamily,
    fontSize: tokens.type.bodyLarge.fontSize,
    lineHeight: tokens.type.bodyLarge.lineHeight,
    letterSpacing: tokens.type.bodyLarge.letterSpacing,
    fontWeight: '400' as const,
  },
  bodyMedium: {
    fontFamily: tokens.type.bodyMedium.fontFamily,
    fontSize: tokens.type.bodyMedium.fontSize,
    lineHeight: tokens.type.bodyMedium.lineHeight,
    letterSpacing: tokens.type.bodyMedium.letterSpacing,
    fontWeight: '400' as const,
  },
  bodySmall: {
    fontFamily: tokens.type.bodySmall.fontFamily,
    fontSize: tokens.type.bodySmall.fontSize,
    lineHeight: tokens.type.bodySmall.lineHeight,
    letterSpacing: tokens.type.bodySmall.letterSpacing,
    fontWeight: '400' as const,
  },
  labelLarge: {
    fontFamily: tokens.type.labelLarge.fontFamily,
    fontSize: tokens.type.labelLarge.fontSize,
    lineHeight: tokens.type.labelLarge.lineHeight,
    letterSpacing: tokens.type.labelLarge.letterSpacing,
    fontWeight: '600' as const,
  },
  labelMedium: {
    fontFamily: tokens.type.labelMedium.fontFamily,
    fontSize: tokens.type.labelMedium.fontSize,
    lineHeight: tokens.type.labelMedium.lineHeight,
    letterSpacing: tokens.type.labelMedium.letterSpacing,
    fontWeight: '600' as const,
  },
  labelSmall: {
    fontFamily: tokens.type.labelSmall.fontFamily,
    fontSize: tokens.type.labelSmall.fontSize,
    lineHeight: tokens.type.labelSmall.lineHeight,
    letterSpacing: tokens.type.labelSmall.letterSpacing,
    fontWeight: '500' as const,
  },
  default: {
    fontFamily: tokens.type.bodyMedium.fontFamily,
    letterSpacing: tokens.type.bodyMedium.letterSpacing,
    fontWeight: '400' as const,
  },
};

// ChemistTasker Purple Theme built from tokens
export const theme = {
  ...paperBase,
  colors: {
    ...paperBase.colors,
    primary: colors.primary,
    primaryContainer: colors.primarySoft,
    secondary: colors.secondary,
    secondaryContainer: colors.tone.violet.bg,
    tertiary: colors.status.green.solid,
    tertiaryContainer: colors.status.green.bg,
    error: colors.status.red.solid,
    errorContainer: colors.status.red.bg,
    background: colors.pageBg,
    surface: colors.surfaceBg,
    surfaceVariant: colors.subtleBg,
    onPrimary: colors.onPrimary,
    onPrimaryContainer: colors.accentStrong,
    onSecondary: colors.surfaceBg,
    onSecondaryContainer: colors.tone.violet.fg,
    onTertiary: colors.surfaceBg,
    onTertiaryContainer: colors.status.green.fg,
    onError: colors.surfaceBg,
    onErrorContainer: colors.status.red.fg,
    onBackground: colors.textPrimary,
    onSurface: colors.textPrimary,
    onSurfaceVariant: colors.textSecondary,
    outline: colors.inputBorder,
    outlineVariant: colors.border,
    inverseSurface: inverse.surfaceBg,
    inverseOnSurface: inverse.textPrimary,
    inversePrimary: inverse.primary,
    scrim: colors.scrim,
    elevation: {
      level0: 'transparent',
      level1: colors.surfaceBg,
      level2: colors.surfaceBg,
      level3: colors.surfaceBg,
      level4: colors.surfaceBg,
      level5: colors.surfaceBg,
    },
  },
  roundness: tokens.radius.control,
  fonts: configureFonts({ config: paperFontConfig }),
  spacing,
};

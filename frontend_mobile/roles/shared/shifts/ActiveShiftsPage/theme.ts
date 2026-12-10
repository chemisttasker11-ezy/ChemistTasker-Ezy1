import { colors, themed } from '@/constants/tokens';
// ActiveShiftsPage Theme
// Custom theme colors and styles

export const customTheme = {
    colors: {
        primary: '#7C3AED',
        primaryLight: themed('#F3E8FF', colors.tone.violet.bg),
        success: '#10B981',
        successLight: themed('#D1FAE5', colors.status.green.bg),
        warning: '#F59E0B',
        warningLight: themed('#FEF3C7', colors.status.amber.bg),
        error: '#EF4444',
        errorLight: themed('#FEE2E2', colors.status.red.bg),
        info: '#3B82F6',
        infoLight: themed('#DBEAFE', colors.tone.blue.bg),
        grey: '#6B7280',
        greyLight: themed('#F3F4F6', colors.surfaceMuted),
        border: colors.divider,
        text: colors.textStrong,
        textMuted: colors.textFaint,
    },
    spacing: {
        xs: 4,
        sm: 8,
        md: 12,
        lg: 16,
        xl: 24,
    },
};

export const levelColors: Record<string, string> = {
    FULL_PART_TIME: customTheme.colors.success,
    LOCUM_CASUAL: customTheme.colors.info,
    OWNER_CHAIN: customTheme.colors.warning,
    ORG_CHAIN: customTheme.colors.primary,
    PLATFORM: customTheme.colors.grey,
};

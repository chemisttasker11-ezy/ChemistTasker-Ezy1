import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Square, SquareCheck } from 'lucide-react-native';
import type { ShiftEngagementTerms } from '@chemisttasker/shared-core';
import { ScalePressable } from '@/components/ui';
import { colors, font, radius, space, touch, type } from '@/constants/tokens';

export type CancellationPolicy = NonNullable<ShiftEngagementTerms['cancellationCompensation']>;
export const cancellationConsentLabel = 'I have reviewed and agree to the cancellation pay policy.';

export function isCancellationPolicy(value: CancellationPolicy | null | undefined): value is CancellationPolicy {
    const percent = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
    return Boolean(value && typeof value.policyVersion === 'string' && value.policyVersion.trim()
        && Array.isArray(value.noticeBands) && value.noticeBands.length
        && value.noticeBands.every((row, index) => row && Number.isFinite(row.minimumNoticeHours)
            && row.minimumNoticeHours > 0 && percent(row.percent)
            && (index === 0 || row.minimumNoticeHours < value.noticeBands[index - 1].minimumNoticeHours))
        && percent(value.beforeStartPercent) && percent(value.atOrAfterStartPercent));
}

export function currentCancellationTerms(value: { termsVersion?: string; cancellationCompensation?: CancellationPolicy | null } | null | undefined) {
    return typeof value?.termsVersion === 'string' && value.termsVersion.trim() && isCancellationPolicy(value.cancellationCompensation)
        ? value.termsVersion : null;
}

export function CancellationPolicyReview({ policy, label = 'Cancellation pay', manager = false }: {
    policy: CancellationPolicy; label?: string; manager?: boolean;
}) {
    const bands = policy.noticeBands;
    return (
        <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.heading}>{label}</Text>
            <Text style={styles.notice}>{manager
                ? 'If you cancel a confirmed shift and cancellation pay applies, it is based on the worker’s agreed pay for the cancelled work. This is separate from platform booking fees.'
                : 'If the pharmacy cancels a confirmed shift and cancellation pay applies, it is based on your agreed pay for the cancelled work. This is separate from platform booking fees.'}</Text>
            {bands.map(({ minimumNoticeHours: hours, percent }, index) => (
                <Text key={hours} style={styles.row}>{index === 0
                    ? hours + ' hours or more before start: ' + percent + '%'
                    : hours + ' to under ' + bands[index - 1].minimumNoticeHours + ' hours before start: ' + percent + '%'}</Text>
            ))}
            <Text style={styles.row}>{'Under ' + bands[bands.length - 1].minimumNoticeHours + ' hours before start: ' + policy.beforeStartPercent + '%'}</Text>
            <Text style={styles.row}>{'At or after start: ' + policy.atOrAfterStartPercent + '%'}</Text>
        </View>
    );
}

export function CancellationPolicyConsent({ checked, onToggle, disabled = false, label = cancellationConsentLabel }: {
    checked: boolean; onToggle: () => void; disabled?: boolean; label?: string;
}) {
    const Icon = checked ? SquareCheck : Square;
    return <ScalePressable static pressBg haptic="selection" disabled={disabled}
        onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }}
        accessibilityLabel={label} style={styles.checkbox}>
        <Icon size={22} color={checked ? colors.accentStrong : colors.textSecondary} strokeWidth={2} />
        <Text style={styles.label}>{label}</Text>
    </ScalePressable>;
}

const styles = StyleSheet.create({
    section: { gap: space.sm, padding: space.md, borderRadius: radius.nested, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.subtleBg },
    heading: { fontFamily: font.outfit.medium, fontSize: type.titleSmall.fontSize, color: colors.textPrimary },
    notice: { fontFamily: font.inter.regular, fontSize: type.bodyMedium.fontSize, lineHeight: type.bodyMedium.lineHeight, color: colors.textSecondary },
    row: { fontFamily: font.inter.medium, fontSize: type.bodyMedium.fontSize, lineHeight: type.bodyMedium.lineHeight, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    checkbox: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, minHeight: touch.min, paddingVertical: space.xs },
    label: { flex: 1, fontFamily: font.inter.regular, fontSize: type.bodySmall.fontSize, lineHeight: type.bodySmall.lineHeight, color: colors.textPrimary },
});

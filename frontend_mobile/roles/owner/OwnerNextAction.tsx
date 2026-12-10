import React from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Rect } from 'react-native-svg';
import { ScalePressable } from '@/components/ui';
import { sizeIcon } from '@/components/ui/icon';
import { font, gradient, radius, space, tokens, touch, type } from '@/constants/tokens';
import type { NextStep } from '@/roles/shared/dashboard/ManagerHome';

// A fixed navy brand card: it keeps the light palette in both modes.
const colors = tokens.light;

/**
 * Owner's lead action, not another dashboard header. content, priority and
 * destinations belong to the caller. Keep the engraving decorative.
 */
export default function OwnerNextAction({ step }: { step: NextStep }) {
  const { fontScale } = useWindowDimensions();
  if (step.key === 'setup') return (
    <LinearGradient colors={gradient.brand.colors as [string, string, string]} locations={gradient.brand.locations as [number, number, number]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} testID="owner-home-next-action" style={[styles.compact, fontScale >= 1.2 && styles.compactStacked]}>
      <Text style={styles.compactTitle}>{step.title}</Text>
      <ScalePressable onPress={step.onPress} accessibilityRole="button" accessibilityLabel={step.action} style={[styles.action, styles.primary]}>
        <Text style={[styles.actionLabel, styles.primaryLabel]}>{step.action}</Text>
      </ScalePressable>
    </LinearGradient>
  );
  return (
    <View testID="owner-home-next-action" style={styles.frame}>
      <LinearGradient
        colors={[colors.brandNavy, '#29245d', '#492e86']}
        locations={[0, 0.53, 1]}
        start={{ x: 0, y: 0.18 }}
        end={{ x: 1, y: 0.84 }}
        style={styles.stage}
      >
        <View
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={styles.engraving}
        >
          <Svg width="100%" height="100%" viewBox="0 0 152 91" accessible={false} fill="none">
            <Path d="M5 83h144M11 76h135M16 38v38M140 31v45M12 42h132M18 30h122" stroke="#e2d4ff" strokeWidth={1} opacity={0.45} />
            <Path d="M25 14v72M54 14v72M83 14v72M112 14v72M141 14v72" stroke="#e2d4ff" strokeWidth={1} opacity={0.18} strokeDasharray="1 5" />
            <Rect x={29} y={55} width={20} height={20} rx={2} fill="#9e77e5" fillOpacity={0.13} stroke="#cab6f7" strokeOpacity={0.6} />
            <Path d="M32 54v-6h14v6m-17 10h20m-14 4h8m10 7V60a2 2 0 0 1 2-2h20a2 2 0 0 1 2 2v15M53 65h24m-19 4h11" stroke="#cab6f7" strokeWidth={1} opacity={0.6} />
            <Rect x={89} y={55} width={39} height={20} rx={2} stroke="#cab6f7" strokeOpacity={0.54} />
            <Path d="M94 61h17m-17 4h10m15 10V55m4 20V55M23 40V34h18v6m6 0v-6h24v6" stroke="#cab6f7" strokeWidth={1} opacity={0.54} />
            <Rect x={84} y={24} width={42} height={15} rx={2.5} fill="#7de2d8" fillOpacity={0.14} stroke="#8ce4da" strokeOpacity={0.72} />
            <Path d="M88.5 31.5h8m-4-4v8m9-6h18m-18 4h12M65 19h9m-4.5-4.5v9M132 51h9m-4.5-4.5v9" stroke="#8ce4da" strokeWidth={1} opacity={0.6} />
          </Svg>
        </View>
        <Text accessibilityRole="header" style={styles.title}>{step.title}</Text>
        <Text style={styles.context}>{step.body}</Text>
        <View style={styles.actions}>
          <ScalePressable
            onPress={step.onPress}
            accessibilityLabel={step.action}
            haptic="medium"
            pressBg={colors.tone.violet.bg}
            style={[styles.action, styles.primary]}
          >
            {sizeIcon(step.icon, 17, colors.accentStrong, 2)}
            <Text style={[styles.actionLabel, styles.primaryLabel]}>{step.action}</Text>
          </ScalePressable>
          {step.secondary && (
            <ScalePressable
              onPress={step.secondary.onPress}
              accessibilityLabel={step.secondary.label}
              pressBg="rgba(255,255,255,0.18)"
              style={[styles.action, styles.secondary]}
            >
              {sizeIcon(step.secondary.icon, 17, colors.surfaceBg, 2)}
              <Text style={[styles.actionLabel, styles.secondaryLabel]}>{step.secondary.label}</Text>
            </ScalePressable>
          )}
        </View>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  compact: { borderRadius: radius.banner, padding: space.md, gap: space.sm, flexDirection: 'row', alignItems: 'center' },
  compactStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  compactTitle: { color: colors.surfaceBg, fontFamily: font.inter.semiBold, fontSize: type.bodyMedium.fontSize, flexShrink: 1, flexGrow: 1 },
  frame: {
    borderRadius: radius.banner,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#6754a3',
    backgroundColor: colors.brandNavy,
  },
  stage: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  engraving: { position: 'absolute', width: 144, height: 84, right: -2, bottom: 0, opacity: 0.68 },
  title: {
    fontFamily: font.outfit.medium,
    color: colors.surfaceBg,
    fontSize: type.headlineMedium.fontSize,
    lineHeight: type.headlineMedium.lineHeight,
    letterSpacing: type.headlineMedium.letterSpacing,
  },
  context: {
    fontFamily: font.inter.regular,
    color: '#eee7fa',
    fontSize: type.bodyMedium.fontSize,
    lineHeight: type.bodyMedium.lineHeight,
    maxWidth: 530,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
  action: {
    minHeight: touch.min,
    maxWidth: '100%',
    borderRadius: radius.control,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    gap: space.sm,
  },
  primary: { backgroundColor: colors.surfaceBg },
  secondary: { backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)' },
  actionLabel: {
    fontFamily: font.inter.semiBold,
    fontSize: type.labelLarge.fontSize,
    lineHeight: type.labelLarge.lineHeight,
    flexShrink: 1,
  },
  primaryLabel: { color: colors.accentStrong },
  secondaryLabel: { color: colors.surfaceBg },
});

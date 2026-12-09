import React, { type ReactNode } from 'react';
import { type StyleProp, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { ArrowRight } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { colors, font, radius, space, touch, type } from '@/constants/tokens';
import { durations, easings } from '@/constants/motion';
import { sizeIcon } from './icon';
import { ScalePressable } from './ScalePressable';

export type ViewAllLinkProps = {
  children: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

/** "View all shifts ->" link: deep-violet Inter 600, the arrow nudges 2pt while pressed. */
export function ViewAllLink({ children, onPress, disabled = false, accessibilityLabel, style }: ViewAllLinkProps) {
  const reducedMotion = useReducedMotion();
  const nudge = useSharedValue(0);
  const arrowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: nudge.value }] }));
  const moveArrow = (to: number) => {
    if (!reducedMotion) nudge.value = withTiming(to, { duration: durations.quick, easing: easings.smoothOut });
  };
  const fg = disabled ? colors.textMuted : colors.accentStrong;

  return (
    <ScalePressable
      static
      onPress={onPress}
      onPressIn={() => moveArrow(2)}
      onPressOut={() => moveArrow(0)}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel ?? children}
      style={[styles.link, style]}
    >
      <Text style={[styles.linkText, { color: fg }]}>{children}</Text>
      <Animated.View style={arrowStyle}>
        <ArrowRight size={16} color={fg} strokeWidth={2} />
      </Animated.View>
    </ScalePressable>
  );
}

export type SectionCardProps = {
  title?: ReactNode;
  /** Lucide element shown before the title in deep violet. */
  icon?: ReactNode;
  subtitle?: ReactNode;
  /** Right-hand header slot, usually a ViewAllLink or a CountBadge. */
  action?: ReactNode;
  /** Keep room for long titles; `stack` puts the action below at compact readability sizes. */
  wrapHeaderAction?: boolean | 'stack';
  children?: ReactNode;
  dense?: boolean;
  /** Body runs edge to edge (lists with their own row padding); the header keeps the card padding. */
  flush?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Flat 20pt card: 1pt hairline border, no shadow, Outfit title with an optional outline icon. */
export function SectionCard({
  title,
  icon,
  subtitle,
  action,
  wrapHeaderAction = false,
  children,
  dense = false,
  flush = false,
  style,
}: SectionCardProps) {
  const { width, fontScale } = useWindowDimensions();
  const pad = dense ? space.lg : width >= 768 ? space['2xl'] : space.xl;
  const hasHeader = Boolean(title || subtitle || action);
  const wrapAction = Boolean(wrapHeaderAction && action && (title || subtitle));
  // The icon and gap stay fixed while the reserved title space follows the user's text scale.
  // Flex wrap uses the card's actual width, including split-window and web zoom, not a device breakpoint.
  const headingBasis = wrapHeaderAction === 'stack' ? '100%' : space['3xl'] + type.titleMedium.fontSize * 4 * Math.max(1, fontScale);

  return (
    <View style={[styles.card, flush ? styles.flush : { padding: pad }, style]}>
      {hasHeader ? (
        <View
          style={[
            styles.header,
            wrapAction ? styles.wrappingHeader : null,
            { marginBottom: subtitle ? space.lg : action ? space.xs : space.md },
            flush ? { paddingHorizontal: pad, paddingTop: pad } : null,
          ]}
        >
          <View style={wrapAction ? [styles.wrappingHeading, { flexBasis: headingBasis }] : styles.heading}>
            {title ? (
              <View style={styles.titleRow}>
                {icon ? (
                  <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                    {sizeIcon(icon, 20, colors.accentStrong)}
                  </View>
                ) : null}
                <Text accessibilityRole="header" style={styles.title}>
                  {title}
                </Text>
              </View>
            ) : null}
            {subtitle ? <Text style={[styles.subtitle, title ? styles.subtitleUnder : null]}>{subtitle}</Text> : null}
          </View>
          {action ? <View style={[styles.action, wrapAction ? styles.wrappingAction : null]}>{action}</View> : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceBg,
    minWidth: 0,
  },
  flush: { overflow: 'hidden' },
  // Title and subtitle stay together on the left, centred as one block against the action's touch box.
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  wrappingHeader: { flexWrap: 'wrap', rowGap: 0 },
  heading: { flex: 1, minWidth: 0 },
  wrappingHeading: { flexGrow: 1, flexShrink: 1, minWidth: 0, maxWidth: '100%' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: {
    flex: 1,
    minWidth: 0,
    color: colors.textPrimary,
    fontFamily: font.outfit.medium,
    fontSize: type.titleMedium.fontSize,
    lineHeight: type.titleMedium.lineHeight,
    letterSpacing: type.titleMedium.letterSpacing,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: font.inter.regular,
    fontSize: type.bodySmall.fontSize,
    lineHeight: type.bodySmall.lineHeight,
  },
  subtitleUnder: { marginTop: space.xs },
  // Reserves the full touch.min box, so the link's target is laid out (never overlaps or clips); the
  // box already adds air under a centred title, so an action-only header keeps just 4pt below it.
  action: { flexShrink: 0, minHeight: touch.min, justifyContent: 'center' },
  wrappingAction: { maxWidth: '100%' },
  link: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minWidth: touch.min,
    minHeight: touch.min,
    paddingHorizontal: space.xxs,
    borderRadius: radius.tileSm,
  },
  linkText: {
    fontFamily: font.inter.semiBold,
    fontSize: type.bodySmall.fontSize,
    lineHeight: type.bodySmall.lineHeight,
  },
});

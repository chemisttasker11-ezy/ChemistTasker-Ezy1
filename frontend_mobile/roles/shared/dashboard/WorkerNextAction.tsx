import React, { memo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Button as PaperButton } from 'react-native-paper';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { Button } from '@/components/ui/Button';
import { alpha } from '@/components/ui/tone';
import { colors, font, radius, space, type } from '@/constants/tokens';
import { type NextStep } from './ManagerHome';

const palettes = {
  commitment: { ink: colors.accentStrong, wash: colors.tone.violet.bg, edge: colors.tone.violet.border, paper: colors.tone.blue.bg },
  attendance: { ink: colors.tone.cyan.fg, wash: colors.tone.cyan.bg, edge: alpha(colors.tone.cyan.fg, 0.23), paper: colors.tone.blue.bg },
  payment: { ink: colors.status.amber.fg, wash: colors.status.amber.bg, edge: alpha(colors.status.amber.fg, 0.25), paper: colors.status.amber.bg },
  readiness: { ink: colors.tone.blue.fg, wash: colors.tone.blue.bg, edge: alpha(colors.tone.blue.fg, 0.24), paper: colors.tone.violet.bg },
};

function appearance(key: string): keyof typeof palettes {
  switch (key) {
    case 'upcoming':
    case 'soon': return 'commitment';
    case 'clockedIn': return 'attendance';
    case 'payment': return 'payment';
    default: return 'readiness';
  }
}

/**
 * Compact editorial calendar: paper, binding and the task's own marking.
 * Decorative — no numbers or status only communicated by the drawing.
 */
const PlannerArt = memo(function PlannerArt({ kind }: { kind: keyof typeof palettes }) {
  const { ink, wash, edge, paper } = palettes[kind];
  return (
    <Svg width="100%" height="100%" viewBox="0 0 98 83" accessible={false}>
      <Path d="M62 8c18 2 33 21 30 39-3 17-19 28-35 27-20-1-41-14-40-33C18 23 42 5 62 8Z" fill={paper} />
      <Path d="M43 73c17 6 39-2 46-14" fill="none" stroke={edge} strokeWidth="1.7" strokeLinecap="round" />
      <Path d="M9 59C15 37 23 25 48 24c23-1 29-16 40-15" stroke={edge} strokeWidth={1.1} fill="none" />
      <Path d="M13 66c17 8 34 11 50 3 10-5 16-16 23-20" stroke={edge} strokeWidth={1.1} fill="none" />
      <G transform="rotate(-12 46 40)">
        <Rect x="25" y="14" width="46" height="53" rx="10" fill={wash} stroke={edge} strokeWidth="1.3" />
      </G>
      <G transform="rotate(9 52 41)">
        <Rect x="32" y="19" width="42" height="46" rx="9" fill={colors.surfaceBg} stroke={edge} strokeWidth="1.3" />
        <Path d="M32 32h42M43 16v8m20-8v8" stroke={ink} strokeWidth="1.6" strokeLinecap="round" />
        <Path d="M41 40h5m6 0h5m6 0h3m-25 8h5m6 0h5m-16 8h5" stroke={alpha(ink, 0.32)} strokeWidth="1.3" strokeLinecap="round" />
      </G>
      <Circle cx="75" cy="59" r="13" fill={ink} />
      {kind === 'commitment' ? (
        <Path d="m69 59 4 4 7-8" fill="none" stroke={colors.surfaceBg} strokeWidth="2.05" strokeLinecap="round" strokeLinejoin="round" />
      ) : kind === 'attendance' ? (
        <Path d="M75 53v6l4 2" fill="none" stroke={colors.surfaceBg} strokeWidth="2.05" strokeLinecap="round" strokeLinejoin="round" />
      ) : kind === 'payment' ? (
        <Path d="M71 53h8m-8 12h8m-8-12c0 4 2 5 4 6-2 1-4 2-4 6m8-12c0 4-2 5-4 6 2 1 4 2 4 6" fill="none" stroke={colors.surfaceBg} strokeWidth="1.55" strokeLinecap="round" />
      ) : (
        <Path d="M75 54v10m-5-5h10" fill="none" stroke={colors.surfaceBg} strokeWidth="2.05" strokeLinecap="round" />
      )}
      <Path d="M78 8h8m-4-4v8M14 33h5m-2.5-2.5v5" stroke={ink} strokeWidth="1.4" strokeLinecap="round" />
    </Svg>
  );
});

export function WorkerNextAction({ step, onNextShifts }: { step: NextStep; onNextShifts?: () => void }) {
  const { width, fontScale } = useWindowDimensions();
  const [panelWidth, setPanelWidth] = useState(0);
  const kind = appearance(step.key);
  const { wash, edge } = palettes[kind];
  // Reserve artwork space only when the heading and type size can afford it.
  const keepsAside = (panelWidth || width - 2 * space.lg) >= 340 && fontScale < 1.2;
  return (
    <LinearGradient
      colors={[colors.surfaceBg, wash]}
      start={{ x: 0.28, y: 0.1 }}
      end={{ x: 1, y: 1 }}
      style={[styles.card, { borderColor: edge }]}
      testID="worker-next-action-card"
      onLayout={({ nativeEvent: { layout } }) => setPanelWidth(layout.width)}
    >
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.title}>{step.title}</Text>
        {keepsAside ? (
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.artAside}
          >
            <PlannerArt kind={kind} />
          </View>
        ) : null}
      </View>
      {step.body?.trim() ? <Text style={styles.body}>{step.body}</Text> : null}
      <View style={styles.actions}>
        <Button label={step.action} icon={step.icon} onPress={step.onPress} haptic="medium" />
        {step.secondary ? (
          <Button variant="outlined" label={step.secondary.label} icon={step.secondary.icon} onPress={step.secondary.onPress} />
        ) : null}
        {onNextShifts ? (
          <PaperButton
            mode="text"
            icon="calendar-check"
            accessibilityRole="link"
            accessibilityLabel="View my confirmed shifts"
            textColor={colors.primary}
            onPress={onNextShifts}
            style={styles.tertiaryAction}
            contentStyle={styles.tertiaryActionContent}
          >
            My next shifts
          </PaperButton>
        ) : null}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    borderRadius: radius.banner,
    borderWidth: 1,
    paddingHorizontal: space.lg,
    paddingVertical: space.lg,
    gap: space.sm,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  title: {
    color: colors.textNavy,
    fontFamily: font.outfit.semiBold,
    fontSize: type.headlineMedium.fontSize,
    lineHeight: type.headlineMedium.lineHeight,
    letterSpacing: type.headlineMedium.letterSpacing,
    flex: 1,
    minWidth: 0,
  },
  body: {
    color: colors.textSecondary,
    fontFamily: font.inter.regular,
    fontSize: type.bodyMedium.fontSize,
    lineHeight: type.bodyMedium.lineHeight,
    maxWidth: 500,
  },
  actions: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    marginTop: space.xs,
  },
  tertiaryAction: {
    minHeight: 48,
    justifyContent: 'center',
  },
  tertiaryActionContent: {
    minHeight: 48,
  },
  artAside: {
    flexShrink: 0,
    width: 80,
    height: 64,
  },
});

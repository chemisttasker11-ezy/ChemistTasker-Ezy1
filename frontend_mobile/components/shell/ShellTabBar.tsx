import React from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScalePressable } from '@/components/ui';
import DestinationSpot, { destinationSpotName } from '@/components/ui/DestinationSpot';
import { colors, font, radius, space, touch } from '@/constants/tokens';
import { isTabRoute, type ShellTab } from './ShellContext';

const BAR = 60;
/** Only personas with a centre hero tab (Post shift, or Pharmacies for organization) get the taller bar (DD1). */
export const HERO_BAR = 68;
const HERO = 56;
const LABEL_LINE = 14;
const HERO_PAD = space.sm;
const TAB_ROW_MAX_WIDTH = 640;
/** Leave a comfortable column for the wider "Pharmacies" label and the raised 56pt control. */
const HERO_MIN_COLUMN = 72;
const FLEX_LABEL_BASE = 6;
const MAX_LABEL_WEIGHT = 1.75;
/** The hero column (circle, gap, label, bottom pad) minus the bar: how far the circle rises above the bar's top edge. */
const HERO_LIFT = HERO + space.xxs + LABEL_LINE + HERO_PAD - HERO_BAR;

export type ShellTabBarProps = {
  tabs: ShellTab[];
  /** Route name of the focused screen. */
  currentName: string;
  /** Default navigation for tabs without their own onPress. */
  onNavigate: (tab: ShellTab) => void;
};

/**
 * Max five tabs: Lucide icons (1.75 stroke, 2 when active), the active one in a violet pill.
 * Hidden routes stay routable; only `tabs` render. Owns the bottom safe-area inset.
 */
export function ShellTabBar({ tabs, currentName, onNavigate }: ShellTabBarProps) {
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  // Routes outside every tab were opened from More, so More stays lit.
  const activeName = tabs.find((tab) => isTabRoute(tab, currentName))?.name ?? 'more';
  // Keep the raised circle only where every label has room. A flat bar can grow with system text size.
  const rowWidth = Math.min(width - insets.left - insets.right, TAB_ROW_MAX_WIDTH);
  const hasHero = tabs.length === 5 && Boolean(tabs[2]?.hero) && rowWidth / tabs.length >= HERO_MIN_COLUMN && fontScale <= 1.05;
  const lift = hasHero ? HERO_LIFT : 0;
  const itemStyle = hasHero ? styles.raisedItem : styles.flatItem;

  return (
    // The lift strip is transparent and overlaps the scene, so only the circle rises over the content.
    <View accessibilityRole="tablist" pointerEvents="box-none" style={{ marginTop: -lift }}>
      <View style={[styles.surface, { top: lift }]} />
      <View
        pointerEvents="box-none"
        style={{
          paddingLeft: insets.left,
          paddingRight: insets.right,
          paddingBottom: insets.bottom,
        }}
      >
        <View pointerEvents="box-none" style={[styles.row, { minHeight: hasHero ? HERO_BAR + lift : BAR }]}>
          {tabs.map((tab) => {
            const active = tab.name === activeName;
            // Give longer flat labels a little more room without reducing the shorter tabs to icon-only targets.
            const flexGrow = !hasHero && (rowWidth < 420 || fontScale >= 1.2)
              ? Math.min(MAX_LABEL_WEIGHT, Math.max(1, tab.label.length / FLEX_LABEL_BASE))
              : 1;
            const onPress = () => {
              // Re-pressing the screen you are on does nothing (no duplicate Post shift pushes).
              if ([tab.name, ...(tab.match ?? [])].includes(currentName)) return;
              if (tab.onPress) tab.onPress();
              else onNavigate(tab);
            };
            const Icon = tab.icon;
            const spot = destinationSpotName(tab.name);

            if (tab.hero && hasHero) {
              return (
                <ScalePressable
                  key={tab.name}
                  haptic="medium"
                  onPress={onPress}
                  accessibilityRole="tab"
                  accessibilityLabel={tab.accessibilityLabel}
                  aria-selected={active}
                  accessibilityState={{ selected: active }}
                  style={[styles.item, itemStyle]}
                >
                  <View style={[styles.heroCircle, active ? styles.heroCircleActive : null]}>
                    {spot ? <DestinationSpot name={spot} size={26} onStrong selected={active} />
                      : <Icon size={26} color={colors.surfaceBg} strokeWidth={2} />}
                  </View>
                  <Text style={[styles.label, styles.heroLabel, active ? styles.labelActive : null]}>
                    {tab.label}
                  </Text>
                </ScalePressable>
              );
            }

            return (
              <ScalePressable
                key={tab.name}
                static
                haptic="selection"
                onPress={onPress}
                accessibilityRole="tab"
                accessibilityLabel={tab.accessibilityLabel}
                aria-selected={active}
                accessibilityState={{ selected: active }}
                // Regular tabs start at the bar's edge; the strip above them passes touches to the scene.
                style={[styles.item, itemStyle, { marginTop: lift, flexGrow }]}
              >
                <View style={[styles.iconPill, active ? styles.iconPillActive : null]}>
                  {spot ? <DestinationSpot name={spot} size={22} selected={active} /> : <Icon
                    size={22}
                    color={active ? colors.accentStrong : colors.textSecondary}
                    strokeWidth={active ? 2 : 1.75}
                  />}
                </View>
                <Text style={[styles.label, active ? styles.labelActive : null]}>
                  {tab.label}
                </Text>
              </ScalePressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  surface: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surfaceBg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  row: { width: '100%', maxWidth: TAB_ROW_MAX_WIDTH, alignSelf: 'center', flexDirection: 'row', alignItems: 'stretch' },
  // Labels share one baseline; icons sit above them, so the taller hero column rises instead of shifting labels.
  item: { flex: 1, minWidth: 0, minHeight: touch.min, alignItems: 'center', paddingHorizontal: space.xxs },
  raisedItem: { justifyContent: 'flex-end', paddingBottom: HERO_PAD },
  // Flat labels grow naturally with system text size. Keep icons aligned even when a label wraps.
  flatItem: { paddingTop: space.xs, paddingBottom: space.xs },
  iconPill: {
    width: 56,
    maxWidth: '100%',
    height: 30,
    marginBottom: space.xs,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPillActive: { backgroundColor: colors.tone.violet.bg },
  // A 2pt surface ring cuts the circle out of the bar's top border instead of sitting on it.
  heroCircle: {
    width: HERO,
    height: HERO,
    marginBottom: space.xxs,
    borderRadius: HERO / 2,
    borderWidth: 2,
    borderColor: colors.surfaceBg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    shadowColor: colors.brandNavy,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 4,
  },
  heroCircleActive: { backgroundColor: colors.primaryPressed },
  label: {
    color: colors.textSecondary,
    fontFamily: font.inter.medium,
    fontSize: 11.5,
    lineHeight: LABEL_LINE,
    textAlign: 'center',
    maxWidth: '100%',
  },
  heroLabel: { color: colors.textPrimary, fontFamily: font.inter.semiBold },
  labelActive: { color: colors.accentStrong, fontFamily: font.inter.semiBold },
});

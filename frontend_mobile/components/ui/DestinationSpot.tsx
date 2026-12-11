import React from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { colors } from '@/constants/tokens';
import { destinationSpotName, destinationSpots, type DestinationSpotName, type DestinationSpotShape } from './destinationSpots.generated';
export { destinationSpotName } from './destinationSpots.generated';

const accentTone = { violet: 'cyan', cyan: 'blue', blue: 'violet', magenta: 'violet' } as const;

export default function DestinationSpot({ route, name, size = 22, onStrong = false, selected = false }: {
  route?: string; name?: DestinationSpotName; size?: number; onStrong?: boolean; selected?: boolean;
}) {
  const key = name ?? destinationSpotName(route ?? '');
  if (!key) return null;
  const { tone, shapes } = destinationSpots[key];
  const ink = onStrong ? colors.surfaceBg : colors.textPrimary;
  return <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" accessible={false}>
    <G fill="none" stroke={ink} strokeWidth={selected ? 2.25 : 2} strokeLinecap="round" strokeLinejoin="round">
      {(shapes as readonly DestinationSpotShape[]).map(([tag, props], index) => {
        const { fill, ...shape } = props;
        const fillProps = fill === 'base' || fill === 'accent'
          ? { fill: onStrong ? ink : colors.tone[fill === 'base' ? tone : accentTone[tone]].fg, fillOpacity: fill === 'base' ? 0.23 : 0.39 }
          : {};
        if (tag === 'rect') return <Rect key={index} {...shape} {...fillProps} />;
        if (tag === 'circle') return <Circle key={index} {...shape} {...fillProps} />;
        return <Path key={index} d={String(shape.d ?? '')} {...shape} {...fillProps} />;
      })}
    </G>
  </Svg>;
}

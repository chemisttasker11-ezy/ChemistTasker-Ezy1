import { createElement } from "react";
import { destinationSpotName, destinationSpots, type DestinationSpotName, type DestinationSpotShape } from "./destinationSpots.generated";
export { destinationSpotName } from "./destinationSpots.generated";

const accentTone = { violet: "cyan", cyan: "blue", blue: "violet", magenta: "violet" } as const;

/** Decorative destination artwork; callers retain their existing accessible link or button label. */
export default function DestinationSpot({ route, name, size = 21, inheritInk = false }: {
  route?: string; name?: DestinationSpotName; size?: number; inheritInk?: boolean;
}) {
  const key = name ?? destinationSpotName(route ?? "");
  if (!key) return null;
  const { tone, shapes } = destinationSpots[key];
  const palette = {
    base: `color-mix(in srgb, var(--ct-tone-${tone}-fg) 24%, var(--ct-tone-${tone}-bg))`,
    accent: `color-mix(in srgb, var(--ct-tone-${accentTone[tone]}-fg) 43%, var(--ct-tone-${tone}-bg))`,
  };
  return (
    <svg data-destination-spot={key} width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke={inheritInk ? "currentColor" : "var(--ct-text-heading, currentColor)"} strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {(shapes as readonly DestinationSpotShape[]).map(([tag, props], index) => {
        const { fill, ...geometry } = props;
        return createElement(tag, {
          ...geometry, key: index,
          ...(fill === "base" || fill === "accent" ? {
            fill: `var(--ct-sidebar-spot-${fill}, ${palette[fill]})`,
          } : {}),
        });
      })}
    </svg>
  );
}

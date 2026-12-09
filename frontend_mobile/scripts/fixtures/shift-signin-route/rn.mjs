import { AccessibilityInfo as webAccessibilityInfo, useWindowDimensions as useWebWindowDimensions } from 'react-native-web';
export * from '../post-shift-route/rn.mjs';

// Native controls restore focus via a native handle. In this browser-only
// fixture, restore DOM focus through the corresponding RNW host element.
export const findNodeHandle = element => element;
export const AccessibilityInfo = {
  ...webAccessibilityInfo,
  setAccessibilityFocus: element => element?.focus?.(),
};

// Match the simulated Text scaling in the fixture so responsive thresholds use
// the same font scale as the rendered text. Real devices supply this via RN.
const fontScale = Number(new URLSearchParams(location.search).get('scale') ?? 1);
export const useWindowDimensions = () => ({ ...useWebWindowDimensions(), fontScale });

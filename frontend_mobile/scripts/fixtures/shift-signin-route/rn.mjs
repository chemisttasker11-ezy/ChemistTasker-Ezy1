import { AccessibilityInfo as webAccessibilityInfo } from 'react-native-web';
export * from '../post-shift-route/rn.mjs';

// Native controls restore focus via a native handle. In this browser-only
// fixture, restore DOM focus through the corresponding RNW host element.
export const findNodeHandle = element => element;
export const AccessibilityInfo = {
  ...webAccessibilityInfo,
  setAccessibilityFocus: element => element?.focus?.(),
};

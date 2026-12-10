import { Platform as BrowserPlatform } from 'react-native-web';
export * from '../attendance-review-route/rn.mjs';
const simulateNative = new URLSearchParams(location.search).get('platform') === 'android';
export const Platform = { ...BrowserPlatform, OS: simulateNative ? 'android' : 'web',
  select: spec => spec[simulateNative ? 'android' : 'web'] ?? spec.default };

import { useWindowDimensions as useWebDimensions } from 'react-native-web';
export * from 'react-native-web';
export { Text } from '../post-shift-route/platform.jsx';

const scale = Number(new URLSearchParams(location.search).get('scale') ?? 1);
export function useWindowDimensions() {
  const dimensions = useWebDimensions();
  return { ...dimensions, fontScale: scale };
}

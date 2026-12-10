import { View } from 'react-native';
import { TextInput } from 'react-native-paper';
export const noop = () => {};
export const usePreventRemove = noop;
export const openBrowserAsync = noop;
export const MediaTypeOptions = { Images: 'images' };
export const expoConfig = { version: 'fixture' };
function NativeFixture({ label, value }) {
  return label ? <TextInput label={label} value={value} editable={false} /> : null;
}
NativeFixture.expoConfig = expoConfig;
export default NativeFixture;
export const LinearGradient = ({ colors, locations, start, end, style, ...props }) => (
  <View style={[style, { backgroundImage: `linear-gradient(130deg, ${colors.map((color, i) => `${color} ${Math.round((locations?.[i] ?? i / (colors.length - 1)) * 100)}%`).join(', ')})` }]} {...props} />
);
export { default as MaterialCommunityIcons } from '../post-shift-route/papericons.jsx';
export const BADGE_SYMBOLS = {};

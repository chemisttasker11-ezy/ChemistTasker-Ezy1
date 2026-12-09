import { forwardRef, useCallback, useEffect } from 'react';
import { StyleSheet, Text as WebText, View } from 'react-native-web';
export function useFocusEffect(effect) { useEffect(effect, [effect]); }
const search = new URLSearchParams(location.search);
const nestedAdmin = /^\/admin\/([^/]+)\/post-shift$/.exec(location.pathname);
const params = { ...Object.fromEntries(search), ...(nestedAdmin ? { pharmacyId: nestedAdmin[1] } : {}) };
const routes = window.fixtureRoutes = [];
const router = { canGoBack: () => search.get('scenario') === 'denied-history', back: () => routes.push('back'), push: (path) => routes.push(path), replace: (path) => routes.push(path) };
export const useLocalSearchParams = () => params;
export function Redirect({ href }) {
    useEffect(() => {
        const destination = new URL(href.pathname, location.origin);
        for (const [key, value] of Object.entries(href.params ?? {})) destination.searchParams.set(key, value);
        // Preserve only the fixture profile during replacement, not the source route’s parameters.
        for (const key of ['scenario','scale']) if (search.has(key)) destination.searchParams.set(key, search.get(key));
        location.replace(destination);
    }, [href]);
    return null;
}
export const useRouter = () => router;
export const usePathname = () => location.pathname;
export const useIsFocused = () => true;
export function useUnsavedChangesGuard() {
    const markClean = useCallback(() => { }, []);
    return { markClean, isDirty: false, allowNavigation: () => { } };
}
export const GuardedDatePickerModal = () => null;
export const GuardedTimePickerModal = () => null;
export const SafeAreaView = ({ edges, ...props }) => <View {...props}/>;
export const BrandLoader = () => null;
export const SkillIcon = () => null;
export const useSafeAreaInsets = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
export const impactAsync = async () => { };
export const ImpactFeedbackStyle = {};
const storage = new Map();
const storageWrites = window.fixtureStorageWrites = [];
export default { getItem: async (key) => storage.get(key) ?? null,
    setItem: async (key, value) => { storageWrites.push('set'); storage.set(key, value); },
    removeItem: async (key) => { storageWrites.push('remove'); storage.delete(key); } };
const scale = Number(search.get('scale') ?? 1);
export const Text = forwardRef(function ScaleText({ style, maxFontSizeMultiplier = 0, allowFontScaling = true, adjustsFontSizeToFit, minimumFontScale, ...rest }, ref) {
    const computed = StyleSheet.flatten(style);
    const factor = allowFontScaling ? (maxFontSizeMultiplier > 0 ? Math.min(scale, maxFontSizeMultiplier) : scale) : 1;
    return <WebText {...rest} ref={ref} style={[style, factor === 1 ? null : {
                ...(typeof computed?.fontSize === 'number' ? { fontSize: computed.fontSize * factor } : {}),
                ...(typeof computed?.lineHeight === 'number' ? { lineHeight: computed.lineHeight * factor } : {}),
            }]}/>;
});
export const SafeAreaProvider = ({ children }) => children;
export const useSafeAreaFrame = () => ({ x: 0, y: 0, width: innerWidth, height: innerHeight });
export { createContext } from 'react';
import { createContext } from 'react';
export const SafeAreaInsetsContext = createContext({ top: 0, bottom: 0, left: 0, right: 0 });
export const SafeAreaFrameContext = createContext({ x: 0, y: 0, width: 320, height: 900 });
export const initialWindowMetrics = null;
export const GuardedModal = () => null;
export { Image } from 'react-native-web';
export const LinearGradient = ({ colors, start, end, locations, ...props }) => <View {...props}/>;

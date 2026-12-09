import { useSyncExternalStore } from 'react';
export { useFocusEffect } from '../post-shift-route/platform';
const listeners = new Set();
const read = () => location.pathname + location.search;
const subscribe = fn => {listeners.add(fn);return () => listeners.delete(fn);};
window.addEventListener('popstate', () => listeners.forEach(fn => fn()));
window.fixtureRoutes = [];
function open(destination, method) {
  const next = typeof destination === 'string' ? destination : destination.pathname
    + (destination.params ? '?' + new URLSearchParams(destination.params) : '');
  const safe = new URL(next, location.origin);
  if (safe.origin !== location.origin) throw Error('External navigation in roster fixture');
  window.fixtureRoutes.push(safe.pathname + safe.search);
  history[method]({}, '', safe.pathname + safe.search);
  listeners.forEach(fn => fn());
}
export const router = { push: path => open(path, 'pushState'), replace: path => open(path, 'replaceState'),
    setParams: params => {
        const url = new URL(location.href);
        for (const [key, value] of Object.entries(params)) {
            if (value == null) url.searchParams.delete(key);
            else url.searchParams.set(key, value);
        }
        open(url.pathname + url.search, 'replaceState');
    },
    canGoBack: () => history.length > 1, back: () => history.back() };
export const useRouter = () => router;
export const usePathname = () => useSyncExternalStore(subscribe, read).split('?')[0];
export function useLocalSearchParams() {
  const url = useSyncExternalStore(subscribe, read);
  return Object.fromEntries(new URL(url, location.origin).searchParams);
}

// Only navigator chrome is seamed; navigation changes the actual fixture route.
const Screen = () => null;
export const Stack = { Screen };
export const Tabs = { Screen };
export const useIsFocused = () => true;
export const useSegments = () => usePathname().split('/').filter(Boolean);
export const useNavigation = () => router;
export const Redirect = () => null;

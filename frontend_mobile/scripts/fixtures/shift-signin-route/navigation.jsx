import { cloneElement, useMemo, useSyncExternalStore } from 'react';

const listeners = new Set();
const read = () => location.pathname + location.search;
const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
const notify = () => listeners.forEach(listener => listener());
window.addEventListener('popstate', notify);
const allowed = /^\/(?:shifts\/(?:link|public-board)|login|mobile-verify|(?:pharmacist|otherstaff|explorer)\/(?:dashboard|profile|shifts(?:\/[1-9]\d*)?))$/;
function open(destination, method) {
  const target = new URL(typeof destination === 'string' ? destination : destination.pathname, location.origin);
  if (target.origin !== location.origin || !allowed.test(target.pathname)) throw new Error('Unexpected fixture navigation: ' + target.pathname);
  if (typeof destination !== 'string') for (const [key, value] of Object.entries(destination.params ?? {})) target.searchParams.set(key, value);
  window.navigationReceipts.push([method, target.pathname, Object.fromEntries(target.searchParams)]);
  history[method]({}, '', target.href);
  notify();
}
window.navigationReceipts = [];
const router = { push: path => open(path, 'pushState'), replace: path => open(path, 'replaceState'),
  canGoBack: () => history.length > 1, back: () => history.back() };
export const useRouter = () => router;
export const usePathname = () => useSyncExternalStore(subscribe, read).split('?')[0];
export const useLocalSearchParams = () => {
  const route = useSyncExternalStore(subscribe, read);
  return useMemo(() => {
    const url = new URL(route, location.origin);
    const id = /^\/(?:pharmacist|otherstaff|explorer)\/shifts\/([1-9]\d*)$/.exec(url.pathname)?.[1];
    return { ...Object.fromEntries(url.searchParams), ...(id ? { id } : {}) };
  }, [route]);
};
export const useIsFocused = () => true;
export const useFocusEffect = () => {};
// Transfer the href to the real child; let the browser decide whether Enter
// activates its anchor. Only intercept the click to perform in-memory routing.
export function Link({ href, asChild, children }) {
  if (!asChild) return null;
  return cloneElement(children, { href, onPress: event => {
    event.preventDefault();
    open(href, 'pushState');
  } });
}

export const useNavigation = () => ({setOptions: () => {}});
export const Redirect = () => null;
export const Stack = { Screen: () => null }; // Route shell only; this fixture mounts the requested screen.
export const useSegments = () => usePathname().split('/').filter(Boolean);

import { cloneElement, useEffect, useMemo, useSyncExternalStore } from 'react';

const listeners = new Set();
const read = () => location.pathname + location.search;
const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
const notify = () => listeners.forEach(listener => listener());
window.addEventListener('popstate', notify);
const allowed = /^\/(?:next-shifts|attendance\/location)$/;
const config = Object.fromEntries(new URLSearchParams(location.search));
const targetFor = destination => {
  const url = new URL(typeof destination === 'string' ? destination : destination.pathname, location.origin);
  if (url.origin !== location.origin || !allowed.test(url.pathname)) throw new Error('Unexpected fixture navigation: ' + url.pathname);
  for (const key of ['platform', 'scenario', 'scale']) if (config[key]) url.searchParams.set(key, config[key]);
  if (typeof destination !== 'string') for (const [key, value] of Object.entries(destination.params ?? {})) url.searchParams.set(key, value);
  return url;
};
function open(destination, method) {
  const url = targetFor(destination);
  window.navigationReceipts.push([method, url.pathname, Object.fromEntries(url.searchParams)]);
  history[method]({}, '', url.href);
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
    const params = new URL(route, location.origin).searchParams;
    const assignment = params.getAll('assignment_id');
    return { assignment_id: assignment.length > 1 ? assignment : assignment[0] };
  }, [route]);
};
export const useFocusEffect = effect => useEffect(effect, [effect]);
export const useNavigation = () => ({ setOptions: () => {} });
export const useSegments = () => usePathname().split('/').filter(Boolean);
export const Stack = { Screen: () => null };
export const Redirect = () => null; // An unexpected fixture destination will fail the rendered view assertions.
export function Link({ href, asChild, children }) {
  if (!asChild) return null;
  return cloneElement(children, { href: targetFor(href).href, onPress: event => {
    event?.preventDefault?.(); event?.nativeEvent?.preventDefault?.();
    open(href, 'pushState');
  } });
}

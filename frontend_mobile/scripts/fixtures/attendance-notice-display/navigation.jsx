import { useEffect, useMemo, useSyncExternalStore } from 'react';

const listeners = new Set();
const read = () => location.pathname + location.search;
const config = Object.fromEntries(new URLSearchParams(location.search));
const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
const notify = () => listeners.forEach(listener => listener());
addEventListener('popstate', notify);
window.navigationReceipts = [];
function navigate(path, replace = false) {
  if (!['/kiosk-link', '/attendance-pin'].includes(path)) throw new Error('Unexpected fixture path: ' + path);
  const url = new URL(path, location.origin);
  for (const key of ['platform', 'scenario', 'scale']) if (config[key]) url.searchParams.set(key, config[key]);
  window.navigationReceipts.push(path);
  history[replace ? 'replaceState' : 'pushState']({}, '', url.href);
  notify();
}
export const router = { push: navigate, replace: path => navigate(path, true),
  back: () => history.back(), canGoBack: () => history.length > 1 };
export const useRouter = () => router;
export const usePathname = () => useSyncExternalStore(subscribe, read).split('?')[0];
export const useLocalSearchParams = () => {
  const route = useSyncExternalStore(subscribe, read);
  return useMemo(() => Object.fromEntries(new URL(route, location.origin).searchParams), [route]);
};
export const useFocusEffect = effect => useEffect(effect, [effect]);
export const Stack = { Screen: () => null };
export function Redirect({ href }) {
  useEffect(() => { router.replace(href); }, [href]);
  return null;
}

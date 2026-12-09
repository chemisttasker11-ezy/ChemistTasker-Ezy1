import { useEffect, useSyncExternalStore } from 'react';

const listeners = new Set();
const read = () => location.pathname;
const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
const notify = () => listeners.forEach(listener => listener());
addEventListener('popstate', notify);
window.navigationReceipts = [];
function navigate(path, replace = false) {
  if (!['/', '/offline-changes'].includes(path)) throw new Error('Unexpected fixture path: ' + path);
  window.navigationReceipts.push(path);
  history[replace ? 'replaceState' : 'pushState']({}, '', path + location.search);
  notify();
}
export const router = { push: navigate, replace: path => navigate(path, true),
  back: () => history.back(), canGoBack: () => history.length > 1 };
export const useRouter = () => router;
export const usePathname = () => useSyncExternalStore(subscribe, read);
export const useFocusEffect = effect => useEffect(effect, [effect]);
export const Stack = { Screen: () => null };
export function Redirect({ href }) {
  useEffect(() => { router.replace(href); }, [href]);
  return null;
}

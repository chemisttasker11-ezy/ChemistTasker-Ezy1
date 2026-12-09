import { useSyncExternalStore } from 'react';
export { useFocusEffect } from '../post-shift-route/platform';
const subscribe = listener => {
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
};
window.contactNavigation = [];
const router = {
  canGoBack: () => false,
  replace: path => window.contactNavigation.push(path),
  push: ({ pathname, params }) => {
    if (pathname !== '/contact') throw Error('Unexpected navigation in the no-submit contact fixture');
    window.contactNavigation.push(pathname);
    history.pushState(null, '', pathname + '?' + new URLSearchParams(params));
    dispatchEvent(new PopStateEvent('popstate'));
  },
};
export const usePathname = () => useSyncExternalStore(subscribe, () => location.pathname);
export const useLocalSearchParams = () => Object.fromEntries(new URLSearchParams(useSyncExternalStore(subscribe, () => location.search)));
export const useRouter = () => router;
// Render the configured affordance without pretending unseen fallback destinations are mounted.
export const Stack = { Screen: ({ options }) => <header>{options.headerLeft()}</header> };

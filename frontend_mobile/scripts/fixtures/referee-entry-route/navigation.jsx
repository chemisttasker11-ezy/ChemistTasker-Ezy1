import { useSyncExternalStore } from 'react';
export { useFocusEffect } from '../post-shift-route/platform';
const listeners = new Set();
const read = () => location.pathname + location.search;
const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
const accountControl = '/login';
window.fixtureMoves = [];
function navigate(destination, method) {
  const path = typeof destination === 'string' ? destination : destination.pathname;
  const params = typeof destination === 'string' ? undefined : destination.params;
  if (path !== '/contact' && path !== accountControl && path !== '/referee/questionnaire/[token]') {
    throw Error('Unexpected fixture navigation');
  }
  const resolved = path.replace('[token]', encodeURIComponent(params?.token ?? ''));
  const url = new URL(resolved, location.origin);
  if (params && path === accountControl) url.search = new URLSearchParams(params).toString();
  window.fixtureMoves.push(url.pathname + url.search);
  history[method]({}, '', url.pathname + url.search);
  listeners.forEach(listener => listener());
}
const router = {
  replace: to => navigate(to, 'replaceState'),
  push: to => navigate(to, 'pushState'),
  canGoBack: () => false,
};
export const useRouter = () => router;
export const usePathname = () => useSyncExternalStore(subscribe, read).split('?')[0];
export function useLocalSearchParams() {
  const href = useSyncExternalStore(subscribe, read);
  const url = new URL(href, location.origin);
  const tail = url.pathname.split('/').at(-1);
  return /^\/(?:referee\/questionnaire|onboarding\/referee-reject)\//.test(url.pathname)
    ? { token:decodeURIComponent(tail) }
    : Object.fromEntries(url.searchParams);
}
export const Stack = { Screen:({options}) => <header>{options.headerLeft()}</header> };

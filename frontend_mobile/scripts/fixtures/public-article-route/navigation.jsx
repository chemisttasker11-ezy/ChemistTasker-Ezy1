import { useSyncExternalStore } from 'react';

const listeners = new Set();
const read = () => location.pathname + location.search;
const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
const notify = () => listeners.forEach(listener => listener());
window.addEventListener('popstate', notify);

function open(destination, method) {
  let next = typeof destination === 'string' ? destination : destination.pathname;
  if (typeof destination !== 'string' && next === '/explore/article/[slug]') {
    next = next.replace('[slug]', encodeURIComponent(destination.params.slug));
  }
  const target = new URL(next, location.origin);
  if (target.origin !== location.origin || !target.pathname.startsWith('/explore')) {
    throw new Error('Unexpected navigation in the public article fixture');
  }
  history[method]({}, '', target.href);
  notify();
}
const router = { push: path => open(path, 'pushState'), replace: path => open(path, 'replaceState'),
  canGoBack: () => history.length > 1, back: () => history.back() };
export const useRouter = () => router;
export const usePathname = () => useSyncExternalStore(subscribe, read).split('?')[0];
export function useLocalSearchParams() {
  const path = usePathname();
  return { slug: decodeURIComponent(path.split('/').at(-1)) };
}

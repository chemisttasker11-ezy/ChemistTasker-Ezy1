import { useSyncExternalStore } from 'react';
export { useRouter, usePathname, useFocusEffect, useIsFocused, useSegments, useNavigation,
  Redirect, Stack, Tabs } from '../manager-roster-route/navigation';
const subscribe = (notify) => {
  addEventListener('popstate', notify);
  return () => removeEventListener('popstate', notify);
};
const snapshot = () => location.pathname + location.search;
export function useLocalSearchParams() {
  const url = new URL(useSyncExternalStore(subscribe, snapshot), location.origin);
  const [, id] = url.pathname.match(/^\/attendance\/reviews\/([^/]+)(?:\/decision)?$/)
    ?? url.pathname.match(/^\/attendance\/exceptions\/([^/]+)$/) ?? [];
  return { ...Object.fromEntries(url.searchParams), id };
}

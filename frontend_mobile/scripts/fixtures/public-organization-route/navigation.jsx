import { router, usePathname } from '../manager-roster-route/navigation';
export * from '../manager-roster-route/navigation';
export function useLocalSearchParams() {
  return { slug: decodeURIComponent(usePathname().split('/').at(-1)) };
}
// A cold app entry has no prior in-app route, regardless of Chromium's about:blank entry.
export const useRouter = () => ({ ...router, canGoBack: () => false });

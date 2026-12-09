export * from '../manager-roster-route/navigation';
import { usePathname, useLocalSearchParams as useParams } from '../manager-roster-route/navigation';
export function useLocalSearchParams() {
  const path = usePathname();
  const params = useParams();
  const match = /^\/[^/]+\/messages\/([^/]+)$/.exec(path);
  return match ? { ...params, id:decodeURIComponent(match[1]) } : params;
}

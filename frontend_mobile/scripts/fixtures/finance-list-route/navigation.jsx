import { useLocalSearchParams as useQuery, usePathname } from '../manager-roster-route/navigation.jsx';
export * from '../manager-roster-route/navigation.jsx';

export function useLocalSearchParams() {
  const params=useQuery();
  const id=/^\/finance\/received\/([^/]+)$/.exec(usePathname())?.[1];
  return id ? {...params,id} : params;
}

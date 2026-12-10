import { useLocalSearchParams as useQuery, usePathname } from '../manager-roster-route/navigation.jsx';
export * from '../manager-roster-route/navigation.jsx';

export function useLocalSearchParams() {
  const params=useQuery();
  const path=usePathname();
  const id=/^\/finance\/(?:received|receipts)\/([^/]+)$/.exec(path)?.[1]
    ?? /^\/finance\/expenses\/([^/]+)\/receipt$/.exec(path)?.[1];
  return id ? {...params,id} : params;
}

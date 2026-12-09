import { usePathname, useLocalSearchParams as useQuery } from '../manager-roster-route/navigation';
export * from '../manager-roster-route/navigation';

export function useLocalSearchParams() {
  const pathname=usePathname();
  const query=useQuery();
  const id=/^\/marketplace\/items\/([^/]+)\/report$/.exec(pathname)?.[1];
  return id ? {...query,id:decodeURIComponent(id)} : query;
}

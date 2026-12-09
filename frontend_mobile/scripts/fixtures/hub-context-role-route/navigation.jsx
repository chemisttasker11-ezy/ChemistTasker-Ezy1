import { useLocalSearchParams as useQuery, usePathname } from '../manager-roster-route/navigation';
export * from '../manager-roster-route/navigation';

export function useLocalSearchParams() {
  const query = useQuery(), path = usePathname();
  const post = path.match(/^\/explore\/hubs\/post\/([^/]+)$/);
  if (post) return { ...query, id: post[1] };
  const hub = path.match(/^\/explore\/hubs\/([^/]+)$/);
  return hub ? { ...query, hub: hub[1] } : query;
}

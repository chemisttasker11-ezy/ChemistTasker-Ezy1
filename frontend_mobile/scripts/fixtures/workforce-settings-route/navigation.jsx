import { useLocalSearchParams as useQuery, usePathname } from '../manager-roster-route/navigation.jsx';
export * from '../manager-roster-route/navigation.jsx';

// This is the fixture equivalent of Expo Router's [id] path parameters.
export function useLocalSearchParams() {
  const query = useQuery();
  const id = /^\/workforce\/employment-engagements\/([^/]+)(?:\/rates)?$/.exec(usePathname())?.[1];
  return id && id !== 'new' ? { ...query, id: decodeURIComponent(id) } : query;
}

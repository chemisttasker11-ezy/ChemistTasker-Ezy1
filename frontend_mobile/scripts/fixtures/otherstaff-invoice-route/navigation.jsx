import { router, useLocalSearchParams as useSearch, usePathname } from '../manager-roster-route/navigation.jsx';
export * from '../manager-roster-route/navigation.jsx';
router.setParams = fields => {
  const next = new URL(location.href);
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) next.searchParams.delete(key);
    else next.searchParams.set(key,value);
  }
  router.replace(next.pathname+next.search);
};
export function useLocalSearchParams() {
  const params = useSearch();
  const path = usePathname().split('/');
  return path.length === 4 && path[2] === 'invoice' ? {...params,id:path[3]} : params;
}

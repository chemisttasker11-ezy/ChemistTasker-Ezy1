import { router, usePathname, useLocalSearchParams as useSearch } from '../manager-roster-route/navigation.jsx';
export * from '../manager-roster-route/navigation.jsx';
router.setParams=fields=>{
  const next=new URL(location.href);
  for(const [key,value] of Object.entries(fields)) undefined===value?next.searchParams.delete(key):next.searchParams.set(key,value);
  router.replace(next.pathname+next.search);
};
export function useLocalSearchParams() {
  const query=useSearch(), path=usePathname().split('/');
  return path.length===4&&path[2]==='shifts'?{...query,id:decodeURIComponent(path[3])}:query;
}

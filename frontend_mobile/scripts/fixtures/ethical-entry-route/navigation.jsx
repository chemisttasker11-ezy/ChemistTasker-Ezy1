import { usePathname, useLocalSearchParams as useParams } from '../manager-roster-route/navigation';
export * from '../manager-roster-route/navigation';
export function useLocalSearchParams(){
 const path=usePathname();
 const params=useParams();
 const dynamic=/^\/marketplace\/ethical\/(?:inventory\/lots|transfers)\/([^/]+)/.exec(path);
 return dynamic?{...params,id:dynamic[1]}:params;
}

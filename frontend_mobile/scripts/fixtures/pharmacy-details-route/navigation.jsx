export * from '../manager-roster-route/navigation.jsx';
import { router, useLocalSearchParams as useQuery, usePathname } from '../manager-roster-route/navigation.jsx';
export function useLocalSearchParams() {
  const query = useQuery();
  const id = usePathname().split('/')[3];
  return { ...query, id: id === 'missing' ? undefined : id };
}
export const useNavigation = () => router;
router.setOptions = () => {};

export { useFocusEffect } from '../post-shift-route/platform';
const search = new URLSearchParams(location.search);
const params = Object.fromEntries(search);
if (search.getAll('pharmacy_id').length > 1) params.pharmacy_id = search.getAll('pharmacy_id');
export const useLocalSearchParams = () => params;
window.fixtureRoutes = [];
const router = { canGoBack: () => false, replace: destination => window.fixtureRoutes.push(destination) };
export const useRouter = () => router;
export const Stack = { Screen: () => null };

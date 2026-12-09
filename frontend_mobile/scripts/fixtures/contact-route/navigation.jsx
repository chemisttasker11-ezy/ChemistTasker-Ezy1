export { useFocusEffect } from '../post-shift-route/platform';
const params = Object.fromEntries(new URLSearchParams(location.search));
window.contactNavigation = [];
const router = { canGoBack: () => false, replace: path => window.contactNavigation.push(path) };
export const useLocalSearchParams = () => params;
export const useRouter = () => router;
// Render the actually configured header affordance. Record its route rather
// than pretending this fixture also mounts the Welcome destination.
export const Stack = { Screen: ({ options }) => <header>{options.headerLeft()}</header> };

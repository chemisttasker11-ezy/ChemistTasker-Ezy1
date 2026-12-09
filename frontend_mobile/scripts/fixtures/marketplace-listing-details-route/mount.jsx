import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from "../../../constants/theme";
import { usePathname } from '../manager-roster-route/navigation';
import PublicListing from '../../../app/marketplace/items/[id]/index';
import OwnListing from '../../../app/marketplace/mine/[id]';
import Mine from '../../../app/marketplace/mine/index';
import Browse from '../../../app/marketplace/index';
import Filters from '../../../app/marketplace/filters';
import './session';
const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => {
    const family = file.split('/').at(-1)?.replace('.ttf', '');
    return `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-display:swap}`;
}).join('');
document.head.append(style);
const routes = {
    '/marketplace/items/stand': PublicListing,
    '/marketplace/mine/private-stand': OwnListing,
    '/marketplace/mine': Mine,
    '/marketplace': Browse,
    '/marketplace/filters': Filters,
};
function FixtureRoute() {
    const pathname = usePathname();
    const Screen = routes[pathname];
    return Screen ? <Screen key={pathname} /> : <main>Fixture destination: {pathname}</main>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><FixtureRoute /></PaperProvider>);

import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from "../../../constants/theme";
import { usePathname } from '../manager-roster-route/navigation';
import Seller from '../../../app/marketplace/new/seller';
import Category from '../../../app/marketplace/new/category';
import Details from '../../../app/marketplace/new/details';
import Photos from '../../../app/marketplace/new/photos';
import Audience from '../../../app/marketplace/new/audience';
import Review from '../../../app/marketplace/new/review';
import Browse from '../../../app/marketplace/index';
import './session';
const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => {
    const family = file.split('/').at(-1)?.replace('.ttf', '');
    return `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-display:swap}`;
}).join('');
document.head.append(style);
const routes = {
    '/marketplace': Browse,
    '/marketplace/new/seller': Seller,
    '/marketplace/new/category': Category,
    '/marketplace/new/details': Details,
    '/marketplace/new/photos': Photos,
    '/marketplace/new/audience': Audience,
    '/marketplace/new/review': Review,
};
function FixtureRoute() {
    const pathname = usePathname();
    const Screen = routes[pathname];
    return Screen ? <Screen key={pathname} /> : <main>Fixture destination: {pathname}</main>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><FixtureRoute /></PaperProvider>);

import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from "../../../constants/theme";
import { usePathname } from './navigation';
import ReviewList from '../../../app/attendance/reviews/index';
import Review from '../../../app/attendance/reviews/[id]/index';
import Exception from '../../../app/attendance/exceptions/[id]';
import Decision from '../../../app/attendance/reviews/[id]/decision';
import './session';
const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => {
    const family = file.split('/').at(-1)?.replace('.ttf', '');
    return `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-display:swap}`;
}).join('');
document.head.append(style);
function FixtureRoute() {
    const pathname = usePathname();
    const Screen = pathname === '/attendance/reviews' ? ReviewList
      : /^\/attendance\/reviews\/[^/]+\/decision$/.test(pathname) ? Decision
        : /^\/attendance\/reviews\/[^/]+$/.test(pathname) ? Review
          : /^\/attendance\/exceptions\/[^/]+$/.test(pathname) ? Exception : null;
    return Screen ? <Screen key={pathname} /> : <main>Fixture destination: {pathname}</main>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><FixtureRoute /></PaperProvider>);

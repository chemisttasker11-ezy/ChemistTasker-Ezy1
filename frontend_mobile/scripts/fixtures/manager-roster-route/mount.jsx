import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from "../../../constants/theme";
import { usePathname } from './navigation';
import Roster from '../../../app/manager/roster/index';
import Operations from '../../../app/manager/roster/operations';
import Audit from '../../../app/manager/roster/audit';
import Acknowledgements from '../../../app/manager/roster/acknowledgements';
import './session';
const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => {
    const family = file.split('/').at(-1)?.replace('.ttf', '');
    return `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-display:swap}`;
}).join('');
document.head.append(style);
const routes = { '/manager/roster': Roster, '/manager/roster/operations': Operations, '/manager/roster/audit': Audit, '/manager/roster/acknowledgements': Acknowledgements };
function FixtureRoute() {
    const pathname = usePathname();
    const Screen = routes[pathname];
    return Screen ? <Screen key={pathname} /> : <main>Fixture destination: {pathname}</main>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><FixtureRoute /></PaperProvider>);

import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from "../../../constants/theme";
import LegacyOwnerCreate from '../../../app/owner/shifts/create';
import Owner from '../../../app/owner/post-shift';
import Organization from '../../../app/organization/post-shift';
import Admin from '../../../app/admin/post-shift';
import DelegatedAdmin from '../../../app/admin/[pharmacyId]/post-shift';
import './session';
const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => {
    const family = file.split('/').at(-1)?.replace('.ttf', '');
    return `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-display:swap}`;
}).join('');
document.head.append(style);
const routes = { '/owner/shifts/create': LegacyOwnerCreate, '/owner/post-shift': Owner, '/organization/post-shift': Organization, '/admin/post-shift': Admin };
const Screen = /^\/admin\/[^/]+\/post-shift$/.test(location.pathname) ? DelegatedAdmin : routes[location.pathname];
if (!Screen)
    throw Error('Unknown post-shift fixture route');
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Screen /></PaperProvider>);

import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Admin from '../../../app/admin/calendar';
import Explorer from '../../../app/explorer/calendar';
import Owner from '../../../app/owner/calendar';
import Organisation from '../../../app/organization/calendar';
import Pharmacist from '../../../app/pharmacist/calendar';
import OtherStaff from '../../../app/otherstaff/calendar';
import './session';

const routes = {
  '/admin/calendar': Admin, '/explorer/calendar': Explorer, '/owner/calendar': Owner,
  '/organization/calendar': Organisation, '/pharmacist/calendar': Pharmacist, '/otherstaff/calendar': OtherStaff,
};
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',
  { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) =>
  `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const Screen = routes[usePathname()];
  return Screen ? <Screen /> : null;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route /></PaperProvider>);

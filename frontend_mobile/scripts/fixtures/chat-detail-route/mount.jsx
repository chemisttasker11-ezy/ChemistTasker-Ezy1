import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Pharmacist from '../../../app/pharmacist/chat';
import Explorer from '../../../app/explorer/chat';
import Admin from '../../../app/admin/chat';
import Organization from '../../../app/organization/chat';
import OtherStaff from '../../../app/otherstaff/chat';
import Owner from '../../../app/owner/chat';
import Shared from '../../../app/shared/chat';
import PharmacistDetail from '../../../app/pharmacist/messages/[id]';
import ExplorerDetail from '../../../app/explorer/messages/[id]';
import AdminDetail from '../../../app/admin/messages/[id]';
import OrganizationDetail from '../../../app/organization/messages/[id]';
import OtherStaffDetail from '../../../app/otherstaff/messages/[id]';
import OwnerDetail from '../../../app/owner/messages/[id]';
import SharedDetail from '../../../app/shared/messages/[id]';
import './session';

const routes = {
  '/pharmacist/chat': Pharmacist,
  '/explorer/chat': Explorer,
  '/admin/chat': Admin,
  '/organization/chat': Organization,
  '/otherstaff/chat': OtherStaff,
  '/owner/chat': Owner,
  '/shared/chat': Shared,
};
const detailRoutes = {pharmacist: PharmacistDetail, explorer: ExplorerDetail, admin: AdminDetail, organization: OrganizationDetail, otherstaff: OtherStaffDetail, owner: OwnerDetail, shared: SharedDetail};
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',
  { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) =>
  `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  const detail = /^\/([^/]+)\/messages\/[^/]+$/.exec(path);
  const Screen = detail ? detailRoutes[detail[1]] : routes[path];
  return Screen ? <Screen /> : null;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route /></PaperProvider>);

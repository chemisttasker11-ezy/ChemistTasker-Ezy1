import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Owner from '../../../app/owner/pharmacies/[id]';
import Organization from '../../../app/organization/pharmacies/[id]';
import Admin from '../../../app/admin/pharmacies/[id]';
import OwnerList from '../../../app/owner/pharmacies/index';
import AdminList from '../../../app/admin/pharmacies/index';
import AdminStaff from '../../../app/admin/pharmacies/[id]/staff';
import AdminLocums from '../../../app/admin/pharmacies/[id]/locums';
import OwnerStaff from '../../../app/owner/pharmacies/[id]/staff';
import OwnerLocums from '../../../app/owner/pharmacies/[id]/locums';
import OrganizationStaff from '../../../app/organization/pharmacies/[id]/staff';
import OrganizationLocums from '../../../app/organization/pharmacies/[id]/locums';
import './session';
import { sanitizeReturnTo } from '../../../utils/authReturnRoute';
window.sanitizedTeamReturn = () => {
  const params = new URLSearchParams(location.search);
  return sanitizeReturnTo(params.get('returnTo'), params.get('sessionEnded') === '1' ? 'session' : undefined);
};
const teamRoutes = { admin: { staff: AdminStaff, locums: AdminLocums }, owner: { staff: OwnerStaff, locums: OwnerLocums }, organization: { staff: OrganizationStaff, locums: OrganizationLocums } };
const teamFixture = new URLSearchParams(location.search).get('scenario')?.startsWith('members');
const lists = { owner: OwnerList, admin: AdminList };
const routes = { owner: Owner, organization: Organization, admin: Admin };
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  const [, role, family, id, team] = path.split('/');
  if (teamFixture && !team) return <Text>Fixture navigation destination: {path}</Text>;
  const Screen = family === 'pharmacies' && (team ? teamRoutes[role]?.[team] : id ? routes[role] : lists[role]);
  return Screen ? <Screen/> : <Text>Fixture navigation destination: {path}</Text>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

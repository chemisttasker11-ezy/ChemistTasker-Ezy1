import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import OwnerEdit from '../../../app/owner/pharmacies/[id]/edit';
import OrganizationEdit from '../../../app/organization/pharmacies/[id]/edit';
import AdminEdit from '../../../app/admin/pharmacies/[id]/edit';
import OwnerAdd from '../../../app/owner/pharmacies/add';
import OrganizationAdd from '../../../app/organization/pharmacies/add';
import AdminAdd from '../../../app/admin/pharmacies/add';
import OwnerList from '../../../app/owner/pharmacies/index';
import { sanitizeReturnTo } from '../../../utils/authReturnRoute';
import './session';

const routes = { owner:{edit:OwnerEdit, add:OwnerAdd}, organization:{edit:OrganizationEdit, add:OrganizationAdd}, admin:{edit:AdminEdit, add:AdminAdd} };
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
window.fixtureReturn = () => sanitizeReturnTo(new URLSearchParams(location.search).get('returnTo'));
function Route() {
  const path = usePathname();
  const [, role, family, id, step] = path.split('/');
  if (path === '/owner/pharmacies') return <OwnerList />;
  const Screen = family === 'pharmacies' && (id === 'add' ? routes[role]?.add : step === 'edit' ? routes[role]?.edit : undefined);
  return Screen ? <Screen/> : <Text>Fixture handoff: {path}</Text>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

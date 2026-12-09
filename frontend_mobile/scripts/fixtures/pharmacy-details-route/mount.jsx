import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Owner from '../../../app/owner/pharmacies/[id]';
import Organization from '../../../app/organization/pharmacies/[id]';
import Admin from '../../../app/admin/pharmacies/[id]';
import OwnerList from '../../../app/owner/pharmacies/index';
import AdminList from '../../../app/admin/pharmacies/index';
import './session';
const lists = { owner: OwnerList, admin: AdminList };
const routes = { owner: Owner, organization: Organization, admin: Admin };
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  const [, role, family, id] = path.split('/');
  const Screen = family === 'pharmacies' && (id ? routes[role] : lists[role]);
  return Screen ? <Screen/> : <Text>Fixture navigation destination: {path}</Text>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

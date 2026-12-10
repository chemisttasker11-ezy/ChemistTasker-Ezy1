import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import ExplorerIdentity from '../../../app/explorer/profile-identity';
import ExplorerInterests from '../../../app/explorer/profile-interests';
import ExplorerReferees from '../../../app/explorer/profile-referees';
import OtherStaffIdentity from '../../../app/otherstaff/profile-identity';
import OtherStaffReferees from '../../../app/otherstaff/profile-referees';
import OtherStaffSkills from '../../../app/otherstaff/profile-skills';
import PharmacistIdentity from '../../../app/pharmacist/profile-identity';
import PharmacistReferees from '../../../app/pharmacist/profile-referees';
import PharmacistSkills from '../../../app/pharmacist/profile-skills';
import './session';

const routes = {
  '/explorer/profile-identity': ExplorerIdentity,
  '/explorer/profile-interests': ExplorerInterests,
  '/explorer/profile-referees': ExplorerReferees,
  '/otherstaff/profile-identity': OtherStaffIdentity,
  '/otherstaff/profile-referees': OtherStaffReferees,
  '/otherstaff/profile-skills': OtherStaffSkills,
  '/pharmacist/profile-identity': PharmacistIdentity,
  '/pharmacist/profile-referees': PharmacistReferees,
  '/pharmacist/profile-skills': PharmacistSkills,
};
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  const Screen = routes[path];
  return Screen ? <Screen/> : <Text>Recorded navigation: {path}</Text>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

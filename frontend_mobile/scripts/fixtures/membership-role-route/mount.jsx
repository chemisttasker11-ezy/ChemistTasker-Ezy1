import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Explorer from '../../../app/explorer/memberships';
import OtherStaff from '../../../app/otherstaff/memberships';
import Pharmacist from '../../../app/pharmacist/memberships';
import { sanitizeReturnTo } from '../../../utils/authReturnRoute';
import './session';
window.membershipLoginReturn = () => {
  const { searchParams } = new URL(location.href);
  return sanitizeReturnTo(searchParams.get('returnTo'), searchParams.get('sessionEnded') === '1' ? 'session' : undefined);
};
const routes = { '/explorer/memberships': Explorer, '/otherstaff/memberships': OtherStaff, '/pharmacist/memberships': Pharmacist };
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  const Screen = routes[path];
  return Screen ? <Screen/> : <Text>Fixture navigation destination: {path}</Text>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

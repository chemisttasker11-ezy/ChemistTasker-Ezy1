import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Explorer from '../../../app/explorer/profile-bio';
import Pharmacist from '../../../app/pharmacist/profile-bio';
import OtherStaff from '../../../app/otherstaff/profile-bio';
import './session';
const routes = { '/explorer/profile-bio': Explorer, '/pharmacist/profile-bio': Pharmacist, '/otherstaff/profile-bio': OtherStaff };
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  const Screen = routes[path];
  if (Screen) return <Screen/>;
  if (['/explorer/profile', '/pharmacist/profile', '/otherstaff/profile', '/login'].includes(path)) {
    return <Text>Fixture navigation destination: {path}</Text>;
  }
  throw new Error('Unexpected Bio fixture navigation');
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

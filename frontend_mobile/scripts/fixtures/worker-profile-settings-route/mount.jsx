import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import OtherStaffPayment from '../../../app/otherstaff/profile-payment';
import OtherStaffRegulatory from '../../../app/otherstaff/profile-regulatory';
import PharmacistRate from '../../../app/pharmacist/profile-rate';
import './session';

const routes = {
  '/otherstaff/profile-payment': OtherStaffPayment,
  '/otherstaff/profile-regulatory': OtherStaffRegulatory,
  '/pharmacist/profile-rate': PharmacistRate,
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

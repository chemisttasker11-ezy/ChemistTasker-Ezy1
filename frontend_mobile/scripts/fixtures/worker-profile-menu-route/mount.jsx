import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import OtherStaff from '../../../app/otherstaff/profile';
import Pharmacist from '../../../app/pharmacist/profile';
import './session.mjs';

const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => `@font-face{font-family:'${file.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);

function Route() {
  const path = usePathname();
  if (path === '/otherstaff/profile') return <OtherStaff />;
  if (path === '/pharmacist/profile') return <Pharmacist />;
  return <Text>Navigation pointer: {path}</Text>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route /></PaperProvider>);

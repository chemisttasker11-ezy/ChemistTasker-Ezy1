import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from '../../../constants/theme';
import { usePathname } from './navigation.jsx';
import AttendancePin from '../../../app/attendance-pin';
import KioskLink from '../../../app/kiosk-link';
import './session';
const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => {
  const family = file.split('/').at(-1)?.replace('.ttf', '');
  return `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-display:swap}`;
}).join('');
document.head.append(style);
function FixtureRoute() {
  return usePathname() === '/attendance-pin' ? <AttendancePin /> : <KioskLink />;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><FixtureRoute /></PaperProvider>);

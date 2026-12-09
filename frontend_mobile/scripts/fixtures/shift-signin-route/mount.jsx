import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import SharedShift from '../../../app/shifts/link';
import PublicBoard from '../../../app/shifts/public-board';
import Login from '../../../app/login';
import WorkerShift from '../../../app/pharmacist/shifts/[id]';
import './transport.mjs';

const routes = { '/shifts/link': SharedShift, '/shifts/public-board': PublicBoard, '/login': Login };
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  const Screen = routes[path] ?? (path.startsWith('/pharmacist/shifts/') ? WorkerShift : null);
  if (!Screen) throw new Error('Unexpected shift sign-in fixture route: ' + path);
  return <Screen />;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route /></PaperProvider>);

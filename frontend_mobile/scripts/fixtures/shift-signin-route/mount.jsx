import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import SharedShift from '../../../app/shifts/link';
import PublicBoard from '../../../app/shifts/public-board';
import Login from '../../../app/login';
import WorkerShift from '../../../app/pharmacist/shifts/[id]';
import OtherStaffShift from '../../../app/otherstaff/shifts/[id]';
import ExplorerShift from '../../../app/explorer/shifts/[id]';
import './transport.mjs';
import { lazy, Suspense } from 'react';

const ExplorerShifts = lazy(() => import('../../../app/explorer/shifts'));

const routes = { '/shifts/link': SharedShift, '/shifts/public-board': PublicBoard, '/login': Login, '/explorer/shifts': ExplorerShifts };
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  if (path === '/explorer/profile') return null; // Observe the recovery destination only.
  const detail = { pharmacist:WorkerShift, otherstaff:OtherStaffShift, explorer:ExplorerShift };
  const Screen = routes[path] ?? (/^\/(pharmacist|otherstaff|explorer)\/shifts\/[1-9]\d*$/.test(path)
    ? detail[path.split('/')[1]] : null);
  if (!Screen) throw new Error('Unexpected shift sign-in fixture route: ' + path);
  return <Screen />;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Suspense fallback={null}><Route /></Suspense></PaperProvider>);

import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import OwnerProfile from '../../../app/owner/profile';
import OwnerProfileDetail from '../../../app/owner/profile-detail';
import './session.mjs';

const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);

function Route() {
  const path = usePathname();
  if (path === '/owner/profile') return <OwnerProfile />;
  if (path === '/owner/profile-detail') return <OwnerProfileDetail />;
  if (path === '/owner/dashboard' || path === '/login') return <div>Fixture destination: {path}</div>;
  throw Error('Unexpected route: ' + path);
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

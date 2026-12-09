import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Pharmacist from '../../../app/pharmacist/hub';
import OtherStaff from '../../../app/otherstaff/hub';
import Organization from '../../../app/organization/hub';
import Admin from '../../../app/admin/hub';
import Owner from '../../../app/owner/hub';
import PublicHubs from '../../../app/explore/hubs/index';
import PublicHubFeed from '../../../app/explore/hubs/[hub]';
import PublicHubPost from '../../../app/explore/hubs/post/[id]';
import './session';

const routes = { '/pharmacist/hub': Pharmacist, '/otherstaff/hub': OtherStaff,
  '/organization/hub': Organization, '/admin/hub': Admin, '/owner/hub': Owner,
  '/explore/hubs': PublicHubs };
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',
  { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) =>
  `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  const Screen = routes[path] ?? (/^\/explore\/hubs\/post\/[^/]+$/.test(path) ? PublicHubPost
    : /^\/explore\/hubs\/[^/]+$/.test(path) ? PublicHubFeed : null);
  return Screen ? <Screen key={path}/> : null;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route /></PaperProvider>);

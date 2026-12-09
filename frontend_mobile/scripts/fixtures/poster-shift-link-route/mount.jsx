import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import OwnerLink from '../../../app/owner/shifts/[id]';
import OrganizationLink from '../../../app/organization/shifts/[id]';
import AdminLink from '../../../app/admin/shifts/[id]';
import OwnerCentre from '../../../app/owner/shifts';
import OrganizationCentre from '../../../app/organization/shifts';
import AdminCentre from '../../../app/admin/shifts';
import './session';

const fonts=Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',{eager:true,query:'?url',import:'default'}));
const style=document.createElement('style');
style.textContent=fonts.map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);

const linked={owner:OwnerLink,organization:OrganizationLink,admin:AdminLink};
const centres={owner:OwnerCentre,organization:OrganizationCentre,admin:AdminCentre};
function App() {
  const [,persona,screen,id]=usePathname().split('/');
  const Screen=screen==='shifts'&&(id?linked:centres)[persona];
  if(!Screen && persona === 'admin' && !screen) return <Text>Dashboard destination</Text>;
  if(!Screen)throw Error('Unexpected fixture destination');
  return <Screen/>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><App/></PaperProvider>);

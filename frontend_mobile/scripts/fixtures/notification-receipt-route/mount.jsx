import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import RootInbox from '../../../app/notifications';
import ExplorerInbox from '../../../app/explorer/notifications';
import StaffInbox from '../../../app/otherstaff/notifications';
import { sanitizeReturnTo } from '../../../utils/authReturnRoute';
import Owner from '../../../app/owner/notifications';
import Organisation from '../../../app/organization/notifications';
import Pills from '../../../app/rewards/pills';
import OwnerPills from '../../../app/owner/pills';
import OrgPills from '../../../app/organization/pills';
import AdminPills from '../../../app/admin/pills';
import ScopedAdminPills from '../../../app/admin/[pharmacyId]/pills';
import pillArt from '../../../assets/images/drugs.png';
import './session';
const routes={'/notifications':RootInbox, '/explorer/notifications':ExplorerInbox,
  '/otherstaff/notifications':StaffInbox, '/owner/notifications':Owner,'/organization/notifications':Organisation,'/rewards/pills':Pills,
  '/owner/pills':OwnerPills,'/organization/pills':OrgPills,'/admin/pills':AdminPills,
  '/admin/105/pills':ScopedAdminPills,'/admin/106/pills':ScopedAdminPills,
  '/':()=>null,'/login':()=>null};
window.inboxReturnTo=()=>sanitizeReturnTo(new URL(location.href).searchParams.get('returnTo'));
window.require=request=>{
  if(request==='@/assets/images/drugs.png')return {uri:pillArt};
  throw Error('Unexpected fixture asset: '+request);
};
const fonts=Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',{eager:true,query:'?url',import:'default'}));
const style=document.createElement('style');
style.textContent=fonts.map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const Screen=routes[usePathname()];
  if(!Screen)throw new Error('Unexpected notification fixture navigation');
  return <Screen/>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

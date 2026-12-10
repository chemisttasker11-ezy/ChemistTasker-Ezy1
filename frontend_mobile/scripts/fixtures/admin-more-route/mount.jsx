import {createRoot} from 'react-dom/client';
import {PaperProvider} from 'react-native-paper';
import {Clock} from 'lucide-react-native';
import {usePathname,useRouter} from 'expo-router';
import {ShellContext} from '../../../components/shell/ShellContext';
import {theme} from '../../../constants/theme';
import {useAdminWorkspace} from '@/context/AdminWorkspaceContext';
import More from '../../../app/admin/more';
import OwnerLayout from '../../../app/owner/_layout';
import OrganizationLayout from '../../../app/organization/_layout';
import PharmacistLayout from '../../../app/pharmacist/_layout';
import OtherStaffLayout from '../../../app/otherstaff/_layout';
import ExplorerLayout from '../../../app/explorer/_layout';
import Invoice from '../../../app/admin/invoice';
import './session';

const fonts=Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',{eager:true,query:'?url',import:'default'}));
const style=document.createElement('style');
style.textContent=fonts.map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);

const workerRoot=['pharmacist-root','otherstaff-root'].includes(new URLSearchParams(location.search).get('scenario'));

function Fixture(){
  const path=usePathname();
  const router=useRouter();
  const {activePharmacyId}=useAdminWorkspace();
  if(path.startsWith('/owner/'))return <OwnerLayout/>;
  if(path.startsWith('/organization/'))return <OrganizationLayout/>;
  if(workerRoot&&(path==='/otherstaff'||path==='/otherstaff/dashboard'))return <OtherStaffLayout/>;
  if(workerRoot&&(path==='/pharmacist'||path==='/pharmacist/dashboard'))return <PharmacistLayout/>;
  if(path==='/otherstaff/more'||path==='/otherstaff/learning')return <OtherStaffLayout/>;
  if(path==='/pharmacist/more'||path==='/pharmacist/learning')return <PharmacistLayout/>;
  if(path.startsWith('/explorer/'))return <ExplorerLayout/>;
  const shell={
    tabs:[],titles:{},fallbackTitle:'Admin',account:[],photoUrl:null,profileRoute:'/pharmacist/profile',
    navigate:router.push,onBack:router.back,openNotifications:()=>{},unreadCount:0,
    more:activePharmacyId==null?[]:[{title:'Rosters & time',tone:'violet',items:[{label:'Roster',icon:Clock,route:'/manager/roster'}]}],
  };
  return <ShellContext.Provider value={shell}>
    {path==='/admin/more'?<More/>:path==='/admin/invoice'?<Invoice/>:null}
  </ShellContext.Provider>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Fixture/></PaperProvider>);

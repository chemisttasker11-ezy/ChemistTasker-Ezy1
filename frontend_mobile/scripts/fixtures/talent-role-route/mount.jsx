import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Pharmacist from '../../../app/pharmacist/talent-board';
import Publish from '../../../app/pharmacist/publish-availability';
import Interests from '../../../app/pharmacist/interests';
import OtherStaff from '../../../app/otherstaff/talent-board';
import StaffPublish from '../../../app/otherstaff/publish-availability';
import StaffInterests from '../../../app/otherstaff/interests';
import Owner from '../../../app/owner/talent-board';
import Organisation from '../../../app/organization/talent-board';
import Explorer from '../../../app/explorer/talent-board';
import './session';

const routes={
  '/pharmacist/talent-board':Pharmacist, '/pharmacist/publish-availability':Publish,
  '/pharmacist/interests':Interests, '/owner/talent-board':Owner,
  '/organization/talent-board':Organisation, '/explorer/talent-board':Explorer,
  '/otherstaff/talent-board':OtherStaff, '/otherstaff/publish-availability':StaffPublish,
  '/otherstaff/interests':StaffInterests, '/otherstaff/profile':()=>null,
  '/pharmacist/profile':()=>null, '/':()=>null, '/login':()=>null,
};
const fonts=Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',{eager:true,query:'?url',import:'default'}));
const style=document.createElement('style');
style.textContent=fonts.map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path=usePathname();
  const Screen=routes[path];
  if(!Screen)throw Error('Unexpected Talent fixture navigation: '+path);
  return <Screen key={path}/>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

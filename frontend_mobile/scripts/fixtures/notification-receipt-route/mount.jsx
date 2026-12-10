import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Owner from '../../../app/owner/notifications';
import Organisation from '../../../app/organization/notifications';
import Pills from '../../../app/rewards/pills';
import './session';
const routes={'/owner/notifications':Owner,'/organization/notifications':Organisation,'/rewards/pills':Pills};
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

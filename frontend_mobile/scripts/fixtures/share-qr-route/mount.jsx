import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Worker from '../../../app/share/worker';
import Scan from '../../../app/share/scan';
import Talent from '../../../app/pharmacist/talent-board';
import { sanitizeReturnTo } from '../../../utils/authReturnRoute';
import './session';
window.fixtureSanitizeReturn=sanitizeReturnTo;
const routes={'/share/worker':Worker,'/share/scan':Scan,'/pharmacist/talent-board':Talent};
const fonts=Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',{eager:true,query:'?url',import:'default'}));
const style=document.createElement('style');
style.textContent=fonts.map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path=usePathname();
  const Screen=routes[path];
  if(!Screen)throw Error('Unexpected QR fixture navigation: '+path);
  return <Screen key={path}/>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

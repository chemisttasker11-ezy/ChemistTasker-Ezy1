import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import OrganizationEntry from '../../../app/organization';
import OrganizationDashboard from '../../../app/organization/dashboard';
import './session.mjs';

const fonts=Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold,700Bold}/*.ttf',{eager:true,query:'?url',import:'default'}));
const style=document.createElement('style');
style.textContent=fonts.map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
const routes={'/organization':OrganizationEntry,'/organization/dashboard':OrganizationDashboard};
function App() {
  const path=usePathname();
  const Screen=routes[path];
  return Screen?<Screen key={path}/>:<Text>Navigation receipt: {path}</Text>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><App/></PaperProvider>);

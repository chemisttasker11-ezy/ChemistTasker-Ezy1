import { createRoot } from 'react-dom/client';
import { PaperProvider, Text } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Invoice from '../../../app/otherstaff/invoice';
import Invoices from '../../../app/otherstaff/invoices';
import OrganizationInvoice from '../../../app/organization/invoice';
import OrganizationDetail from '../../../app/organization/invoice/[id]';
import AdminInvoice from '../../../app/admin/invoice';
import AdminDetail from '../../../app/admin/invoice/[id]';
import Detail from '../../../app/otherstaff/invoice/[id]';
import './session';

const fonts=Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',{eager:true,query:'?url',import:'default'}));
const style=document.createElement('style');
style.textContent=fonts.map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function App() {
  const path = usePathname();
  if (path==='/organization/invoice') return <OrganizationInvoice/>;
  if (path==='/admin/invoice') return <AdminInvoice/>;
  if (/^\/organization\/invoice\/[^/]+$/.test(path)) return <OrganizationDetail/>;
  if (/^\/admin\/invoice\/[^/]+$/.test(path)) return <AdminDetail/>;
  if (path==='/otherstaff/invoice') return <Invoice/>;
  if (path==='/otherstaff/invoices') return <Invoices/>;
  if (/^\/otherstaff\/invoice\/[^/]+$/.test(path)) return <Detail/>;
  return <Text>Fixture destination: {path}</Text>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><App/></PaperProvider>);

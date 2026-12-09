import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { FinanceAccess } from '../../../components/FinanceAccess';
import { theme } from '../../../constants/theme';
import OwnerNewInvoice from '../../../app/owner/invoice/new';
import OrganizationNewInvoice from '../../../app/organization/invoice/new';
import AdminNewInvoice from '../../../app/admin/invoice/new';
import OwnerInvoices from '../../../app/owner/invoice';
import OrganizationInvoices from '../../../app/organization/invoice';
import AdminInvoices from '../../../app/admin/invoice';
import Bas from '../../../app/finance/bas';
import Customers from '../../../app/finance/customers';
import CustomerEditor from '../../../app/finance/customers/new';
import Items from '../../../app/finance/items';
import ItemEditor from '../../../app/finance/items/new';
import Expenses from '../../../app/finance/expenses';
import ExpenseEditor from '../../../app/finance/expenses/new';
import ReceivedInvoices from '../../../app/finance/received';
import ReceivedInvoice from '../../../app/finance/received/[id]';
import ExpenseReceipts from '../../../app/finance/expenses/[id]/receipt';
import Receipt from '../../../app/finance/receipts/[id]';
import LegacyInvoices from '../../../app/invoices';
import WorkerInvoices from '../../../app/pharmacist/invoice';
import Finance from '../../../app/finance';
import './session';

const fonts=Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',{eager:true,query:'?url',import:'default'}));
const style=document.createElement('style');
style.textContent=fonts.map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
const routes={'/finance':Finance,'/finance/bas':Bas,'/finance/received':ReceivedInvoices,'/finance/customers':Customers,'/finance/customers/new':CustomerEditor,'/finance/items':Items,'/finance/items/new':ItemEditor,'/finance/expenses':Expenses,'/finance/expenses/new':ExpenseEditor};
const managerInvoices={
  '/owner/invoice/new':OwnerNewInvoice,'/organization/invoice/new':OrganizationNewInvoice,'/admin/invoice/new':AdminNewInvoice,
  '/owner/invoice':OwnerInvoices,'/organization/invoice':OrganizationInvoices,'/admin/invoice':AdminInvoices,
};
function App() {
  const path=usePathname();
  const ManagerInvoice=managerInvoices[path];
  if(ManagerInvoice)return <ManagerInvoice/>;
  if(path==='/invoices')return <LegacyInvoices/>;
  if(path==='/pharmacist/invoice')return <WorkerInvoices/>;
  const Screen=routes[path] ?? (/^\/finance\/received\/[^/]+$/.test(path) ? ReceivedInvoice
    : /^\/finance\/expenses\/[^/]+\/receipt$/.test(path) ? ExpenseReceipts
    : /^\/finance\/receipts\/[^/]+$/.test(path) ? Receipt : null);
  if(!Screen)throw Error('Unexpected fixture destination');
  return <FinanceAccess><Screen/></FinanceAccess>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><App/></PaperProvider>);

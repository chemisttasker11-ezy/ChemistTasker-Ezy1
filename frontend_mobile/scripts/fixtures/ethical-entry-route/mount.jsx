import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from '../../../constants/theme';
import { usePathname, useLocalSearchParams } from './navigation';
import Access from '../../../app/marketplace/ethical/access';
import Grants from '../../../app/marketplace/ethical/grants';
import Pharmacy from '../../../app/marketplace/ethical/pharmacy';
import Inventory from '../../../app/marketplace/ethical/inventory/index';
import Scan from '../../../app/marketplace/ethical/inventory/scan';
import Import from '../../../app/marketplace/ethical/inventory/import/index';
import Review from '../../../app/marketplace/ethical/inventory/import/review';
import Lot from '../../../app/marketplace/ethical/inventory/lots/[id]';
import Listings from '../../../app/marketplace/ethical/listings/index';
import Listing from '../../../app/marketplace/ethical/listings/new/index';
import ListingS8 from '../../../app/marketplace/ethical/listings/new/s8';
import Requests from '../../../app/marketplace/ethical/requests';
import Transfers from '../../../app/marketplace/ethical/transfers/index';
import Transfer from '../../../app/marketplace/ethical/transfers/[id]/index';
import Documents from '../../../app/marketplace/ethical/transfers/[id]/documents';
import Complete from '../../../app/marketplace/ethical/transfers/[id]/complete';
import Marketplace from '../../../app/marketplace/index';
import './session.mjs';

const fonts=import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',{eager:true,query:'?url',import:'default'});
const style=document.createElement('style');
style.textContent=Object.entries(fonts).map(([file,url])=>`@font-face{font-family:'${file.split('/').at(-1).replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
const modules={
 '/marketplace':Marketplace,
 '/marketplace/ethical/access':Access,
 '/marketplace/ethical/grants':Grants,
 '/marketplace/ethical/pharmacy':Pharmacy,
 '/marketplace/ethical/inventory':Inventory,
 '/marketplace/ethical/inventory/scan':Scan,
 '/marketplace/ethical/inventory/import':Import,
 '/marketplace/ethical/inventory/import/review':Review,
 '/marketplace/ethical/inventory/lots/71':Lot,
 '/marketplace/ethical/listings':Listings,
 '/marketplace/ethical/listings/new':Listing,
 '/marketplace/ethical/listings/new/s8':ListingS8,
 '/marketplace/ethical/requests':Requests,
 '/marketplace/ethical/transfers':Transfers,
 '/marketplace/ethical/transfers/71':Transfer,
 '/marketplace/ethical/transfers/71/documents':Documents,
 '/marketplace/ethical/transfers/71/complete':Complete,
};
function Route(){
 const pathname=usePathname();
 const {scenario}=useLocalSearchParams();
 if(pathname==='/')return null;
 const Entry=modules[pathname];
 if(!Entry)throw Error('unexpected fixture route: '+pathname);
 return <Entry key={pathname+':'+scenario}/>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

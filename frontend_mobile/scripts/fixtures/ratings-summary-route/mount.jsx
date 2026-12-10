import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from '../../../constants/theme';
import { usePathname } from 'expo-router';
import Ratings from '../../../app/profile/ratings/index';
import History from '../../../app/profile/ratings/history';
import Pills from '../../../app/rewards/pills';
import './session.mjs';
const fontPaths=import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',{eager:true,query:'?url',import:'default'});
const styles=document.createElement('style');
styles.textContent=Object.entries(fontPaths).map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1).replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(styles);
function Fixture() {
 const path=usePathname();
 if(path==='/profile/ratings/history')return <History />;
 if(path==='/profile/ratings')return <Ratings />;
 if(path==='/rewards/pills')return <Pills />;
 throw Error('Unexpected ratings route');
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Fixture/></PaperProvider>);

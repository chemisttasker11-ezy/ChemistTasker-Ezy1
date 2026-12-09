import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import MobileSettings from '../../../app/settings/mobile';
import PersonalCalendar from '../../../app/personal-calendar';
import './session.mjs';
const fontPaths=import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf',{eager:true,query:'?url',import:'default'});
const styles=document.createElement('style');
styles.textContent=Object.entries(fontPaths).map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1).replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(styles);
function FixtureRoute(){
 const path=usePathname();
 if(path==='/settings/mobile')return <MobileSettings/>;
 if(path==='/personal-calendar')return <PersonalCalendar/>;
 if(path==='/login')return <main>Fixture login destination (no authentication)</main>;
 throw Error('Unknown settings entry');
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><FixtureRoute/></PaperProvider>);

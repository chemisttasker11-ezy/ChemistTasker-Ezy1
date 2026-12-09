import { createRoot } from 'react-dom/client';
import { usePathname } from 'expo-router';
import ResetPassword from '../../../app/reset-password';
import ForgotPassword from '../../../app/forgot-password';
import Home from '../../../app/index';
import Welcome from '../../../app/welcome';
import Register from '../../../app/register';
import Login from '../../../app/login';
import VerifyOTP from '../../../app/verify-otp';
import MobileVerify from '../../../app/mobile-verify';

const files=Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold,700Bold}/*.ttf',{eager:true,query:'?url',import:'default'}));
const fontStyle=document.createElement('style');
fontStyle.textContent=files.map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(fontStyle);
const routes={'/':Home,'/welcome':Welcome,'/register':Register,'/reset-password':ResetPassword,'/forgot-password':ForgotPassword,'/login':Login,'/verify-otp':VerifyOTP,'/mobile-verify':MobileVerify};
function App() {
    const path=usePathname();
    if(path==='/pharmacist/profile'||path==='/otherstaff/profile')return <main>Fixture profile destination: {path}</main>;
    const Screen=routes[path];
    if(!Screen)throw Error('Unexpected recovery destination');
    return <Screen/>;
}
createRoot(document.getElementById('root')).render(<App/>);

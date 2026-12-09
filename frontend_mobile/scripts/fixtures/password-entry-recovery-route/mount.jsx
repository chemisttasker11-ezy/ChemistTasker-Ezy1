import { createRoot } from 'react-dom/client';
import { usePathname } from 'expo-router';
import ResetPassword from '../../../app/reset-password';
import ForgotPassword from '../../../app/forgot-password';
import Login from '../../../app/login';

const files=Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold,700Bold}/*.ttf',{eager:true,query:'?url',import:'default'}));
const fontStyle=document.createElement('style');
fontStyle.textContent=files.map(([path,url])=>`@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf','')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(fontStyle);
const routes={'/reset-password':ResetPassword,'/forgot-password':ForgotPassword,'/login':Login};
function App() {
    const path=usePathname();
    if(path==='/')return null;
    const Screen=routes[path];
    if(!Screen)throw Error('Unexpected recovery destination');
    return <Screen/>;
}
createRoot(document.getElementById('root')).render(<App/>);

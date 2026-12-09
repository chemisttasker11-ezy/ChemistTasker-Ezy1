import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from "../../../constants/theme";
import Ratings from '../../../app/ratings';
import Reviews from '../../../app/shift-reviews';
import './session';
const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => {
    const family = file.split('/').at(-1)?.replace('.ttf', '');
    return `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-display:swap}`;
}).join('');
document.head.append(style);
const routes = { '/ratings': Ratings, '/shift-reviews': Reviews };
const Screen = routes[location.pathname];
if (!Screen)
    throw Error('Unknown feedback fixture route');
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Screen /></PaperProvider>);

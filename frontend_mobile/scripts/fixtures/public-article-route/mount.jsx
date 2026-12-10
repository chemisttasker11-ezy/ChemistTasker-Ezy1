import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import Explore from '../../../app/explore/index';
import Learning from '../../../app/explore/learning';
import Blog from '../../../app/explore/blog';
import News from '../../../app/explore/news';
import Article from '../../../app/explore/article/[slug]';

const routes = { '/explore': Explore, '/explore/learning': Learning, '/explore/blog': Blog, '/explore/news': News };
const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  const Screen = path.startsWith('/explore/article/') ? Article : routes[path];
  if (!Screen) throw new Error('Unexpected article fixture route');
  return <Screen />;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route /></PaperProvider>);

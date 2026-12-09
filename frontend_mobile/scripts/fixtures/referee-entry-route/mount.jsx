import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from '../../../constants/theme';
import { usePathname } from 'expo-router';
import RefereeQuestionnaire from '../../../app/referee/questionnaire/[token]';
import RefereeDecline from '../../../app/onboarding/referee-reject/[token]';
import Contact from '../../../app/contact';
import './session';
const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => `@font-face{font-family:'${file.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);
function Route() {
  const path = usePathname();
  if (path === '/contact') return <Contact />;
  if (path === '/login') return <div>Sign-in destination marker</div>;
  if (path.startsWith('/referee/questionnaire/')) return <RefereeQuestionnaire key={path} />;
  if (path.startsWith('/onboarding/referee-reject/')) return <RefereeDecline key={path} />;
  throw Error('Unknown referee-entry fixture route');
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route /></PaperProvider>);

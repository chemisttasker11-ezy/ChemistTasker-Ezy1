import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { usePathname } from 'expo-router';
import { theme } from '../../../constants/theme';
import OwnerOnboarding from '../../../app/setup/owner/onboarding';
import OwnerPharmacy from '../../../app/setup/owner/pharmacies';
import LegacyLayout from '../../../app/owner/onboarding/_layout';
import './session.mjs';

const fonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = fonts.map(([path, url]) => `@font-face{font-family:'${path.split('/').at(-1)?.replace('.ttf', '')}';src:url('${url}') format('truetype');font-display:swap}`).join('');
document.head.append(style);

function Route() {
  const path = usePathname();
  if (path === '/setup/owner/onboarding') return <OwnerOnboarding />;
  if (path === '/setup/owner/pharmacies') return <OwnerPharmacy />;
  if (['/owner/onboarding/step1','/owner/onboarding/step2','/owner/onboarding/step3','/owner/onboarding/review','/owner/onboarding/_context'].includes(path)) return <LegacyLayout />;
  throw Error('Unexpected route: ' + path);
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Route/></PaperProvider>);

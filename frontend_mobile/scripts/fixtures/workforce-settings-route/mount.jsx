import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from '../../../constants/theme';
import { usePathname } from './navigation';
import Hub from '../../../app/workforce-settings';
import Engagements from '../../../app/workforce/employment-engagements/index';
import EngagementDetail from '../../../app/workforce/employment-engagements/[id]/index';
import NewEngagement from '../../../app/workforce/employment-engagements/new';
import AwardPreview from '../../../app/workforce/award-preview';
import AgreedRates from '../../../app/workforce/employment-engagements/[id]/rates';
import WorkSettings from '../../../app/workforce/work-settings';
import PayrollSettings from '../../../app/workforce/payroll-configuration';
import PayrollExport from '../../../app/workforce/payroll-export';
import Timesheets from '../../../app/workforce-timesheets';
import './session.mjs';

const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => {
  const family = file.split('/').at(-1)?.replace('.ttf', '');
  return `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-display:swap}`;
}).join('');
document.head.append(style);
const routes = {'/workforce-timesheets':Timesheets,'/workforce-settings':Hub,'/workforce/employment-engagements':Engagements,
  '/workforce/employment-engagements/new':NewEngagement,'/workforce/award-preview':AwardPreview,
  '/workforce/payroll-export':PayrollExport,'/workforce/work-settings':WorkSettings,'/workforce/payroll-configuration':PayrollSettings};
function FixtureRoute() {
  const path = usePathname();
  const dynamic = /^\/workforce\/employment-engagements\/[^/]+(?:\/(rates))?$/.exec(path);
  const Screen = routes[path] ?? (dynamic && (dynamic[1] ? AgreedRates : EngagementDetail));
  return Screen ? <Screen key={path} /> : <main>Fixture destination: {path}</main>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><FixtureRoute /></PaperProvider>);

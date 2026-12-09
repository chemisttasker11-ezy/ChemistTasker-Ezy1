import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { PaperProvider } from 'react-native-paper';
import { theme } from "../../../constants/theme";
import { usePathname, router } from './navigation';
import { resolveWorkforceNotificationRoute } from '../../../utils/notificationNavigation';
import Roster from '../../../app/manager/roster/index';
import Calendar from '../../../app/manager/roster/calendar';
import Operations from '../../../app/manager/roster/operations';
import Audit from '../../../app/manager/roster/audit';
import Acknowledgements from '../../../app/manager/roster/acknowledgements';
import './session';
const ByStaff = lazy(() => import('../../../app/manager/roster/staff'));
const Templates = lazy(() => import('../../../app/manager/roster/templates'));
const Validate = lazy(() => import('../../../app/manager/roster/validate'));
const Publish = lazy(() => import('../../../app/manager/roster/publish'));
const CopyWeek = lazy(() => import('../../../app/manager/roster/copy-week'));
const ShiftEditor = lazy(() => import('../../../app/manager/roster/shift-editor'));
const Approvals = lazy(() => import('../../../app/manager/roster/approvals'));
const TeamCover = lazy(() => import('../../../app/team-cover'));
const MyRoster = lazy(() => import('../../../app/my-roster'));

function CoverNotification() {
    const destination = resolveWorkforceNotificationRoute({
        actionUrl: '/dashboard/team-cover?pharmacy_id=11',
        payload: {kind:'roster_cover_invited', pharmacy_id:11},
    });
    if (!destination) throw new Error('Synthetic cover notice did not resolve');
    return <button onClick={() => router.push(destination)}>Open cover invitation</button>;
}
const brandFonts = Object.entries(import.meta.glob('../../../node_modules/@expo-google-fonts/{inter,outfit}/{400Regular,500Medium,600SemiBold}/*.ttf', { eager: true, query: '?url', import: 'default' }));
const style = document.createElement('style');
style.textContent = brandFonts.map(([file, url]) => {
    const family = file.split('/').at(-1)?.replace('.ttf', '');
    return `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-display:swap}`;
}).join('');
document.head.append(style);
const routes = { '/manager/roster': Roster, '/manager/roster/calendar': Calendar, '/manager/roster/operations': Operations, '/manager/roster/audit': Audit, '/manager/roster/acknowledgements': Acknowledgements, '/manager/roster/approvals': Approvals,
    '/manager/roster/staff': ByStaff, '/manager/roster/templates': Templates,
    '/manager/roster/validate': Validate, '/manager/roster/publish': Publish,
    '/manager/roster/copy-week': CopyWeek, '/manager/roster/shift-editor': ShiftEditor,
    '/team-cover': TeamCover, '/my-roster': MyRoster, '/fixture/cover-notification': CoverNotification };
function FixtureRoute() {
    const pathname = usePathname();
    const Screen = routes[pathname];
    return Screen ? <Screen key={pathname} /> : <main>Fixture destination: {pathname}</main>;
}
createRoot(document.getElementById('root')).render(<PaperProvider theme={theme}><Suspense fallback={null}><FixtureRoute /></Suspense></PaperProvider>);

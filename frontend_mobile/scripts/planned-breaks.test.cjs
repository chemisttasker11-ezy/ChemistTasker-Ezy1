const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler } = require('./m4-notification-harness.cjs');
const text = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join(' ') : text(node?.props?.children || '');
const es = value => ({ __esModule: true, default: value });
const names = list => Object.fromEntries(list.split(' ').map(name => [name, name]));
const ui = names('ActionButtons ChoiceChips DataRow EmptyState Field InfoNote MetricGrid ParityPage PharmacyRequired ScreenLink Section');
const moment = value => {
  const date = new Date(value?._date ?? value ?? '2030-01-07');
  return { _date:date, add(days){date.setUTCDate(date.getUTCDate()+days);return this;},
    format(){return date.toISOString().slice(0,10);}, isSame(other){return date.toISOString().slice(0,10)===other.format();} };
};
const plan = [{ kind: 'PAID', minutes: 10, start_time: '10:00' }, { kind: 'UNPAID', minutes: 30, start_time: '12:00' }];
const mui = { ...names('Alert Avatar Box Button Card Chip CircularProgress DialogActions DialogContent DialogTitle Divider FormControl FormControlLabel IconButton InputAdornment InputLabel ListItemIcon ListItemText MenuItem Paper Select Snackbar Stack Table TableBody TableCell TableContainer TableHead TableRow TextField Tooltip Typography'),
  Dialog: props => props.open ? jsx('Dialog', props) : null,
  Menu: props => props.open ? jsx('Menu', props) : null };
const paper = names('Button Card Checkbox Chip Icon IconButton Text');

function base() {
  const scheduler = createHookScheduler(), calls = [], routes = [];
  let fail = false;
  const transport = { getSessionGeneration: () => 1, fetchApi: async (path, options = {}) => {
    calls.push({ path, ...options });
    if (options.method && options.method !== 'GET') {
      if (fail) throw new Error('Choose a scheduled time inside this shift.');
      return {};
    }
    if (path.includes('/roster/period/')) {
      const query = new URL(path, 'https://synthetic.invalid').searchParams;
      return { period_id: 7, pharmacy_id: Number(query.get('pharmacy_id')), week_start: query.get('week_start'),
        status: 'DRAFT', draft_revision: 1, assignments: [], vacant_slots: [] };
    }
    if (path === '/attendance/worker/status/') return { has_active_session: true, session_id: 41, pharmacy_name: 'Pharmacy', started_at: '2026-11-30T08:00:00Z', is_on_break: false };
    if (path.includes('/roster/worker/')) return { shifts: [] };
    return [];
  } };
  const serialization = load('../shared-core/src/utils/serialization.ts', { '../transport/application': transport });
  const operational = load('../shared-core/src/transport/operational.ts', { './application': transport, '../utils/serialization': serialization });
  const endpoints = load('../shared-core/src/constants/endpoints.ts', {});
  const roster = load('../shared-core/src/domains/roster/api.ts', {
    '../../transport/application': transport, '../../utils/serialization': serialization,
    '../../constants/endpoints': endpoints, '../../transport/operational': operational,
    '../organizations/mappers': {}, '../shiftRequests/api': {}, '../shifts/api': {}, './mappers': {},
  });
  const attendance = load('../shared-core/src/domains/attendance/api.ts', {
    '../../constants/endpoints': endpoints, '../../transport/operational': operational,
  }).attendance;
  const core = { ...roster, attendance, ...load('../shared-core/src/utils/slotDisplay.ts', {}), ...load('../shared-core/src/utils/asyncScope.ts', {}),
    getApiConfig: () => ({ baseURL: 'https://synthetic.invalid', getSessionGeneration: transport.getSessionGeneration }),
    fetchRosterOwnerMembersService: async () => [], isRosterMemberEligibleForRole: () => true,
    canManageKioskDevices: () => false, formatAttendanceMinutes: value => String(value) };
  const common = { react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@chemisttasker/shared-core': core };
  const native = { 'react-native': { View: 'View', ScrollView: 'ScrollView', Alert: {}, Linking: {}, StyleSheet: { create: value => value },
      useWindowDimensions: () => ({ width: 390, fontScale: 1 }) },
    'react-native-paper': paper, '@/features/parity/ParityUI': { ...ui, palette: {} } };
  return { scheduler, calls, routes, core, common, native, setFail: value => { fail = value; },
    writes: () => calls.filter(row => row.method && row.method !== 'GET'),
    body: () => JSON.parse(calls.filter(row => row.method && row.method !== 'GET').at(-1).body) };
}

function webRoster() {
  const h = base(), brand = { BRAND_COLORS: {}, BRAND_FONTS: {}, BRAND_SHADOWS: {} };
  const Editor = load('../frontend_web/src/features/workforce/PlannedBreakEditor.tsx', { ...h.common, '@mui/material': mui }).default;
  const Summary = load('../frontend_web/src/features/workforce/PlannedBreakSummary.tsx', { ...h.common, '@mui/material': mui }).default;
  const imports = { ...h.common, '@mui/material': mui, moment,
    '../../features/workforce/PlannedBreakEditor': es(Editor), '../../features/workforce/PlannedBreakSummary': es(Summary),
    '../../constants/brandTheme': brand,
    './RosterGridViews.model': load('../frontend_web/src/components/roster/RosterGridViews.model.ts', { '../../constants/brandTheme': brand }),
    './RosterStackedDayView': es('StackedDay') };
  for (const name of ['Person','AccessTime','EventBusy','MoreVert','DragIndicator','PersonAdd','SwapHoriz','DeleteOutline','Add','Search','CalendarMonth']) imports['@mui/icons-material/' + name] = es(name);
  const Component = load('../frontend_web/src/components/roster/RosterGridViews.tsx', imports).default;
  let published = false;
  const Page = () => jsx(Component, { viewMode:'STAFF', weekStart:'2030-01-07', weekEnd:'2030-01-13', periodId:7, pharmacyId:42,
    staffViewData:[{worker_id:17,worker_name:'Worker',role:'PHARMACIST',total_shifts:1,total_hours:8,
      shifts:[{assignment_id:77,slot_id:5,date:'2030-01-07',start_time:'09:00',end_time:'17:00',hours:8,role:'PHARMACIST',editable:true,planned_breaks:plan,planned_break_minutes:30}]}],
    vacantSlots:[], stackedViewData:[], isPublished:published });
  return { ...h, Page, publish: () => { published = true; } };
}

function nativeRoster(editing = false) {
  const h = base();
  const params = { pharmacyId:'42', ...(editing ? {mode:'edit',shiftId:'8',slotId:'5',date:'2030-01-07',startTime:'09:00',endTime:'17:00',role:'PHARMACIST',plannedBreaks:JSON.stringify(plan),plannedBreakMinutes:'30'} : {}) };
  const Editor = load('features/workforce/PlannedBreakEditor.tsx', { ...h.common, ...h.native }).default;
  const { RosterParityScreen } = load('features/parity/roster.tsx', { ...h.common, ...h.native,
    '@/features/workforce/PlannedBreakEditor': es(Editor),
    '@/components/security/GuardedModal': { GuardedDatePickerInput:'DatePickerInput' },
    'expo-router': { useLocalSearchParams:()=>params,useRouter:()=>({push: value=>h.routes.push(value),replace:value=>h.routes.push(value)}) },
    '@/context/WorkspaceContext': { useWorkspace:()=>({selectedPharmacyId:42,selectedPharmacyName:'Pharmacy'}) },
    '@/context/AuthContext': { useAuth:()=>({user:{id:17,role:'OWNER'}}) },
    '@/utils/mobilePersona': load('utils/mobilePersona.ts', {
      '@react-native-async-storage/async-storage': {},
      '@chemisttasker/shared-core': {},
    }),
    './rosterEntryRecovery': load('features/parity/rosterEntryRecovery.tsx', {
      'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui': { ContentState: 'ContentState' },
      './ParityUI': { ParityPage: 'ParityPage' },
    }),
    './rosterOutsideCoverCommand': load('features/parity/rosterOutsideCoverCommand.ts', {}),
    './RosterOutsideCover': { RosterOutsideCover:'RosterOutsideCover' },
    './ParityUI': { ...ui,palette:{} }, './utils': load('features/parity/utils.ts',{}), '@/components/ui':{BrandLoader:'BrandLoader'},
    '@/features/workforce/TeamCover':{TeamCover:'TeamCover'}, '@/features/workforce/MemberWorkReview':es('MemberWorkReview'),
  });
  return { ...h, Page:()=>jsx(RosterParityScreen,{screen:'shift-editor'}) };
}

test('Vite primary roster quick-add sends the chosen scheduled paid/unpaid plan through the real API', async () => {
  const h=webRoster(); let nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='Button' && String(node.props['aria-label']).startsWith('Add draft shift on')).props.onClick();
  nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='Button' && text(node)==='Add paid 10 min').props.onClick();
  nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='TextField' && String(node.props.label).startsWith('Paid 10')).props.onChange({target:{value:'10:15'}});
  nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='Button' && text(node)==='Add unpaid 30 min').props.onClick();
  nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='TextField' && String(node.props.label).startsWith('Unpaid 30')).props.onChange({target:{value:'13:00'}});
  nodes=await h.scheduler.settle(h.Page);
  await nodes.find(node=>node.type==='Button' && text(node)==='Create Shift').props.onClick();
  assert.deepEqual(h.body().operations[0].planned_breaks,[{kind:'PAID',minutes:10,start_time:'10:15'},{kind:'UNPAID',minutes:30,start_time:'13:00'}]);
  assert.equal(h.body().period_id,7); h.scheduler.unmount();
});

test('Vite existing break editor loads the canonical plan, sends explicit clear and respects published read-only state', async () => {
  const h=webRoster(); let nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='Button' && text(node)==='Edit').props.onClick({stopPropagation(){},currentTarget:{}});
  nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='MenuItem' && node.props.children.props?.primary==='Edit planned breaks...').props.onClick();
  nodes=await h.scheduler.settle(h.Page);
  assert.equal(nodes.find(node=>node.type==='TextField' && String(node.props.label).startsWith('Paid 10')).props.value,'10:00');
  assert.equal(nodes.find(node=>node.type==='Button' && text(node)==='Save planned breaks').props.disabled,true);
  nodes.find(node=>node.type==='Button' && node.props['aria-label']==='Remove break 1').props.onClick();
  nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='Button' && node.props['aria-label']==='Remove break 1').props.onClick();
  nodes=await h.scheduler.settle(h.Page);
  await nodes.find(node=>node.type==='Button' && text(node)==='Save planned breaks').props.onClick();
  assert.deepEqual(h.body().operations[0].planned_breaks,[]);
  assert.equal(h.body().operations[0].planned_break_minutes,0);
  h.publish(); nodes=await h.scheduler.settle(h.Page);
  assert.equal(nodes.some(node=>node.type==='Button' && text(node)==='Edit' && !node.props.disabled),false);
  h.scheduler.unmount();
});

test('Expo create sends the scheduled plan and a failed save keeps the chosen time for retry', async () => {
  const h=nativeRoster(); let nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='Button'&&text(node)==='Add paid 10 min').props.onPress(); nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='Field'&&String(node.props.label).startsWith('Paid 10')).props.onChangeText('10:20'); nodes=await h.scheduler.settle(h.Page);
  h.setFail(true); nodes.find(node=>node.type==='Button'&&text(node)==='Create draft shift').props.onPress(); nodes=await h.scheduler.settle(h.Page);
  assert.equal(h.routes.length,0);
  assert.equal(nodes.find(node=>node.type==='Field'&&String(node.props.label).startsWith('Paid 10')).props.value,'10:20');
  h.setFail(false); nodes.find(node=>node.type==='Button'&&text(node)==='Create draft shift').props.onPress(); await h.scheduler.settle(h.Page);
  assert.deepEqual(h.body().operations[0].planned_breaks,[{kind:'PAID',minutes:10,start_time:'10:20'}]);
  assert.equal(h.routes.length,1); h.scheduler.unmount();
});

test('Expo edit preserves an untouched legacy or current plan and sends only the explicitly changed schedule', async () => {
  const h=nativeRoster(true); let nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='Button'&&text(node)==='Save shift changes').props.onPress(); await h.scheduler.settle(h.Page);
  assert.equal('planned_breaks' in h.body().slots[0],false);
  nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='Field'&&String(node.props.label).startsWith('Paid 10')).props.onChangeText('10:25'); nodes=await h.scheduler.settle(h.Page);
  nodes.find(node=>node.type==='Button'&&text(node)==='Save shift changes').props.onPress(); await h.scheduler.settle(h.Page);
  assert.equal(h.writes().at(-1).path,'/roster-shifts/8/');
  assert.equal(h.body().slots[0].planned_breaks[0].start_time,'10:25');
  assert.equal(h.body().slots[0].planned_breaks[1].start_time,'12:00');
  h.scheduler.unmount();
});

function worker(native) {
  const h=base();
  const routing=native ? {useLocalSearchParams:()=>({}),useRouter:()=>({}),useFocusEffect:h.scheduler.useFocusEffect} : {useNavigate:()=>()=>{}};
  const auth={useAuth:()=>({user:{id:17},identityGeneration:0,hasCapability:()=>false})};
  let Component;
  if(native) {
    h.scheduler.react.useSyncExternalStore = (_subscribe,snapshot) => snapshot();
    h.scheduler.focus();
    const mod=load('features/parity/attendance.tsx',{...h.common,...h.native,
      'expo-router':routing,'expo-camera':{CameraView:'CameraView',useCameraPermissions:()=>[{granted:true},async()=>({granted:true})]},
      '@/context/WorkspaceContext':{useWorkspace:()=>({selectedPharmacyId:42})},'@/context/AuthContext':auth,
      '@/utils/authSession':{getSessionGeneration:()=>0,watchSessionGeneration:()=>()=>{}},
      './ParityUI':{...ui,palette:{}},'./utils':load('features/parity/utils.ts',{}),
      '../../roles/shared/shifts/ShiftsBoard/components/ShiftEngagementTermsDialog':es('Terms')});
    Component=()=>jsx(mod.AttendanceParityScreen,{screen:'clock'});
  } else {
    const imports={...h.common, '../../constants/brandTheme': { BRAND_COLORS: new Proxy({}, { get: () => '#421CAD' }) }, '@mui/material':mui,moment,'react-router-dom':routing,
      '../../contexts/AuthContext':auth,'lucide-react':names('CalendarCheck Clock Coffee FileText KeyRound LogOut Pause Play QrCode'),
      '../../../landing_next/shared/browser-session':{getSessionGeneration:()=>0},
      '../dashboard/sidebar/ShiftsBoard/components/ShiftEngagementTermsDialog':es('Terms'),
      '../../components/ui/PageHeader':es('PageHeader'),'../../components/ui/IconTile':es('IconTile'),
      '../../components/dashboard/DashboardContentState':es('DashboardContentState'),
      '../../components/ui/Hint':{Hint:'Hint'},'../../components/ui/Pill':{Pill:'Pill'},'../../utils/labels':{humanizeEnum:value=>value}};
    Component=load('../frontend_web/src/pages/attendance/WorkerAttendancePage.tsx',imports,{setInterval:()=>1,clearInterval(){}}).default;
  }
  return {...h,Page:()=>jsx(Component,{})};
}

for(const native of [false,true]) test(`${native?'Expo':'Vite'} actual worker choices send explicit signed-in attendance type`,async()=>{
  const h=worker(native); let nodes=await h.scheduler.settle(h.Page);
  const paid=nodes.find(node=>node.type==='Button'&&text(node)==='Paid break (10 min)'); assert.ok(paid);
  (native?paid.props.onPress:paid.props.onClick)(); await h.scheduler.settle(h.Page);
  assert.equal(h.writes().at(-1).path,'/attendance/worker/break-start/'); assert.deepEqual(h.body(),{break_kind:'PAID'});
  nodes=await h.scheduler.settle(h.Page);
  const unpaid=nodes.find(node=>node.type==='Button'&&text(node)==='Unpaid break (30 min)');
  (native?unpaid.props.onPress:unpaid.props.onClick)(); await h.scheduler.settle(h.Page);
  assert.deepEqual(h.body(),{break_kind:'UNPAID'}); h.scheduler.unmount();
});

test('desktop bridge includes the explicit choice only for typed capture and preserves legacy command arguments',async()=>{
  const calls=[];
  const bridge=load('../frontend_web/src/kiosk/desktopBridge.ts',{}, {window:{__TAURI_INTERNALS__:{invoke:async(command,args)=>{calls.push({command,args});return {};}}}});
  await bridge.captureDesktopPinAttendance('worker','1234','BREAK_START','request-1','PAID');
  await bridge.captureDesktopPinAttendance('worker','1234','CLOCK_IN','request-2');
  assert.equal(calls[0].args.breakKind,'PAID'); assert.equal('breakKind' in calls[1].args,false);
});

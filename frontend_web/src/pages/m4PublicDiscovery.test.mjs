// M4-06: actual Vite/Next public entry, board and feed hook; shared query/projection.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import dayjs from 'dayjs';
import '../../scripts/load-shared-core.mjs';
const sharedCore=await import('@chemisttasker/shared-core');
const repo = new URL('../../../', import.meta.url);
const jsx = (type,props,key)=>({type,props:props||{},key});
function load(file,mocks,window={}) {
  // Supply the Vite build-time environment in the CommonJS VM, without changing login branches.
  const source=fs.readFileSync(new URL(file.startsWith('shared-core/') ? file : 'frontend_web/'+file,repo),'utf8')
    .replace(/\bimport\.meta\.env\b/g,'__viteEnv');
  const code=ts.transpileModule(source,{fileName:file,compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,
    jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,
  }}).outputText;
  const module={exports:{}};
  vm.runInNewContext(code,{module,exports:module.exports,window,URL,URLSearchParams,Date,AbortController,
    console,__viteEnv:{},process:{env:{}},localStorage:window.localStorage||{},sessionStorage:window.sessionStorage||{},
    CustomEvent:class{constructor(type,init){this.type=type;this.detail=init.detail;}},
    setTimeout:fn=>{fn();return 1;},clearTimeout(){},
    require(id){if(!Object.prototype.hasOwnProperty.call(mocks,id))
      throw Error('Unmocked dependency '+id+' for '+file);
      const item=mocks[id];
      return item && typeof item==='object'&&'default'in item&&!item.__esModule
        ? {__esModule:true,...item}:item;
    }},{filename:file});
  return module.exports;
}
const nodes=(tree,kind,result=[])=>{
  if(Array.isArray(tree)){tree.forEach(t=>nodes(t,kind,result));return result;}
  if(!tree||typeof tree!=='object')return result;
  if(tree.type===kind)result.push(tree.props);
  nodes(tree.props?.children,kind,result);return result;
};
function hooks() {
  const values=[], effects=[];let index=0;
  const equal=(a,b)=>!!a&&!!b&&a.length===b.length&&a.every((x,i)=>x===b[i]);
  const react={
    lazy:()=> 'LazyComponent',
    useState(init){const i=index++;if(!(i in values))values[i]={value:typeof init==='function'?init():init};
      return [values[i].value,next=>{values[i].value=typeof next==='function'?next(values[i].value):next;}];},
    useRef(init){const i=index++;return values[i]||={current:init};},
    useId(){const i=index++;return (values[i]||={value:`:test-${i}:`}).value;},
    useMemo(fn,deps){const i=index++;if(!(i in values)||!equal(values[i].deps,deps))
      values[i]={deps,value:fn()};return values[i].value;},
    useCallback(fn,deps){return react.useMemo(()=>fn,deps);},
    useEffect(fn,deps){const i=index++;if(!(i in values)||!equal(values[i].deps,deps)){
      const old=values[i];values[i]={deps};
      effects.push(()=>{old?.cleanup?.();values[i].cleanup=fn();});}},
  };react.default=react;
  return {react, reset(){index=0;},async render(component,props){
    let tree;for(let n=0;n<7;n++){index=0;tree=component(props);
      while(effects.length)effects.shift()();
      for(let j=0;j<15;j++)await Promise.resolve();}
    index=0;return component(props);
  }};
}

function mountedShiftFilters(onFiltersChange, useServerFiltering = true) {
  const ui = hooks();
  const material = Object.fromEntries(['Box', 'Button', 'Chip', 'Divider', 'Drawer',
    'FormControl', 'GlobalStyles', 'IconButton', 'InputLabel', 'MenuItem', 'Paper',
    'Pagination', 'Select', 'Stack', 'Typography', 'Checkbox', 'FormControlLabel',
    'InputAdornment', 'Slider', 'TextField'].map(name => [name, name]));
  material.useMediaQuery = () => false;
  const shiftHelpers = {
    getUpcomingSlotsForDisplay: slots => slots,
    getShiftPharmacyId: shift => shift.pharmacyId,
    normalizeRoleValue: role => role.toLowerCase(),
  };
  const realFilter = load('src/pages/dashboard/sidebar/ShiftsBoard/hooks/useFilterSort.ts', {
    react: ui.react, dayjs, '../utils/rates': {}, '../utils/shift': shiftHelpers,
  });
  const sidebar = load('landing_next/shared-ui/shifts/FiltersSidebar.tsx', {
    react: ui.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': material,
    '@mui/icons-material': new Proxy({}, { get: (_, name) => String(name) }),
    './model': load('landing_next/shared-ui/shifts/model.ts', {}),
    '../filterParts': { FilterChip: 'FilterChip', FilterChips: 'FilterChips',
      FilterSection: 'FilterSection', FiltersHeader: 'FiltersHeader', filterColors: {} },
  }).default;
  const board = load('src/pages/dashboard/sidebar/ShiftsBoard/index.tsx', {
    react: ui.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': material,
    '@mui/icons-material': new Proxy({}, { get: (_, name) => String(name) }),
    '@chemisttasker/shared-core': {},
    '@react-google-maps/api': { useJsApiLoader: () => ({ isLoaded: false }) },
    '../../../../contexts/AuthContext': { useAuth: () => ({ user: null }) },
    './constants': { GOOGLE_LIBRARIES: [] },
    './components/FiltersSidebar': { default: sidebar },
    './components/CounterOfferDialog': { default: 'CounterOfferDialog' },
    './components/ShiftList': { default: 'ShiftList' },
    './components/ReviewCounterOfferDialog': { default: 'ReviewCounterOfferDialog' },
    './hooks/useCounterOffers': { useCounterOffers: () => ({
      counterOffers: {}, counterOfferSlots: [], reviewOffers: [], travelAutocompleteRef: { current: null },
    }) },
    './hooks/useFilterSort': realFilter,
    './hooks/useShiftPersistence': { useShiftPersistence: () => ({
      savedShiftIds: new Set(), appliedShiftIds: new Set(), appliedSlotIds: new Set(),
      rejectedShiftIds: new Set(), rejectedSlotIds: new Set(),
    }) },
    './utils/shift': shiftHelpers,
  }).default;
  return { async render() {
    const tree = await ui.render(board, { title: 'Public Shifts', shifts: [], loading: false,
      useServerFiltering, onFiltersChange });
    const props = nodes(tree, sidebar)[0];
    assert.ok(props, 'the actual Vite board must mount the actual shared filter sidebar');
    return sidebar(props);
  } };
}

test('Vite shift search forwards the actual field change to its server-filter parent', async () => {
  const updates = [], view = mountedShiftFilters(filters => updates.push(filters));
  const search = nodes(await view.render(), 'TextField').find(field => field.label === 'Search shifts');
  search.onChange({ target: { value: 'Acceptance ratings pharmacy' } });
  assert.equal(updates.length, 1, 'typing must notify the parent that owns the paginated server query');
  assert.equal(updates[0].search, 'Acceptance ratings pharmacy');
  assert.equal(nodes(await view.render(), 'TextField').find(field => field.label === 'Search shifts').value,
    'Acceptance ratings pharmacy');
});

test('Vite direct date and rate changes reach the parent without losing the other filters', async () => {
  const updates = [], view = mountedShiftFilters(filters => updates.push(filters));
  nodes(await view.render(), 'TextField').find(field => field.label === 'Search shifts')
    .onChange({ target: { value: 'Toowoomba' } });
  nodes(await view.render(), 'TextField').find(field => field.label === 'From')
    .onChange({ target: { value: '2026-12-08' } });
  nodes(await view.render(), 'TextField').find(field => field.label === 'To')
    .onChange({ target: { value: '2026-12-10' } });
  nodes(await view.render(), 'Slider')[0].onChange(null, 80);
  assert.equal(updates.length, 4, 'each direct field action notifies the server-filter parent once');
  assert.equal(updates[3].search, 'Toowoomba');
  assert.deepEqual(JSON.parse(JSON.stringify(updates[3].dateRange)), { start: '2026-12-08', end: '2026-12-10' });
  assert.equal(updates[3].minRate, 80);
});

test('Vite local shift filters still work when there is no server-filter callback', async () => {
  const view = mountedShiftFilters(undefined, false);
  nodes(await view.render(), 'TextField').find(field => field.label === 'Search shifts')
    .onChange({ target: { value: 'Local search' } });
  assert.equal(nodes(await view.render(), 'TextField').find(field => field.label === 'Search shifts').value,
    'Local search');
});
const talent=load('shared-core/src/talent.ts',{
  './domains/talent/api':{},'./utils/serialization':{},
  './transport/application':{getSessionGeneration:()=>undefined},
});
const skill=load('shared-core/src/skills.ts',{});
const newcomer=load('shared-core/src/domains/onboarding/newcomer.ts',{});
const presentation=load('shared-core/src/domains/talent/presentation.ts',{
  '../../skills':skill,'../onboarding/newcomer':newcomer,
});
const registry=JSON.parse(fs.readFileSync(new URL('shared-core/skills_registry.json',repo),'utf8'));
function mount(next) {
  const h=hooks(),requests=[];
  const window={location:{origin:'https://chemisttasker.test',pathname:'/talent/public-board',
    search:'?reference_code=REF-22'}};
  const posts=[
    {id:11,role_title:'Technician',reference_code:'REF-11'},
    {id:22,role_title:'Intern',reference_code:'REF-22',is_anonymous:true,
      author_user_id:null,explorer_user_id:null,work_types:['CASUAL'],
      availability_days:[{date:'2999-02-01'}],rating_average:4.5,rating_count:2,
      contact_email:'private-profile@example.test',mobile_number:'0400000000'},
  ];
  const fetchPage=async (params,signal)=>{
    assert.equal(signal.aborted,false,'the real feed supplies a live abort signal');
    requests.push(JSON.parse(JSON.stringify(params)));
    const visible=posts.filter(post=>!params.reference_code||post.reference_code===params.reference_code);
    return {count:visible.length,results:visible,next:null,
      facets:{roles:['Intern','Technician'],states:[],work_types:['CASUAL'],role_skills:{},software:[]}};
  };
  const board=mountedTalentBoard(next,{},fetchPage);
  const mui=Object.fromEntries(['Dialog','DialogActions','DialogContent','DialogTitle','Button',
    'Typography','Box','Stack','Alert'].map(name=>[name,name]));
  const modules={
    react:h.react,'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-router-dom':{Link:'Link'},'@/public/navigation':{Link:'Link'},
    '@mui/material':mui,
    '../layouts/AuthLayout':{default:'AuthLayout'},
    '../components/PublicLogoTopBar':{default:'PublicLogoTopBar'},
    './dashboard/sidebar/TalentBoard':{default:board.component},
    '../contexts/AuthContext':{useAuth:()=>({user:null})},
    '../utils/seo':{setCanonical(){},setPageMeta(){},setSocialMeta(){}},
  };
  const page=load(next?'landing_next/migrated/pages/PublicTalentBoardPage.tsx':
    'src/pages/PublicTalentBoardPage.tsx',modules,window);
  return {requests,navigated:board.navigated,async render(){
    const entry=await h.render(page.default);
    const props=nodes(entry,board.component)[0];
    assert.ok(props,'the actual public entry mounts the actual TalentBoard component');
    return {entry,props,board:await board.renderWithProps(props)};
  }};
}
test('C #2/#7 Vite public entry sends the QR filter through the actual board and feed hook',async()=>{
  const h=mount(false);let view=await h.render();
  assert.deepEqual(h.requests,[{page:1,page_size:10,reference_code:'REF-22'}]);
  assert.equal(view.props.publicMode,true);
  assert.equal(view.props.externalPosts,undefined,'the board owns its server-filtered feed');
  const cards=nodes(view.board,'TalentCardV2');
  assert.deepEqual(cards.map(card=>card.candidate.id),[22]);
  const [card]=cards;
  assert.equal(card.candidate.refId,'REF-22');
  assert.equal(card.candidate.authorUserId,null);
  assert.equal(card.candidate.explorerUserId,null);
  assert.equal(card.canViewAvailability,false);
  assert.equal(card.canRequestBooking,false);
  assert.equal(JSON.stringify(card.candidate).includes('private-profile@example.test'),false);
  assert.equal(JSON.stringify(card.candidate).includes('0400000000'),false);
  card.onRequestBooking(card.candidate);
  assert.deepEqual(h.navigated,[],'anonymous booking cannot enter a worker-specific flow');
  card.onViewCalendar(card.candidate);
  view=await h.render();
  assert.equal(nodes(view.entry,'Dialog')[0].open,true,'calendar access asks for login');
  assert.deepEqual(nodes(view.board,'TalentCardV2').map(row=>row.candidate.id),[22]);
  assert.equal(h.requests.length,1,'login prompt does not fetch private or unrelated profiles');
});
test('C #2/#7 migrated Next public TalentBoard entry preserves QR and safe login handoff',async()=>{
  const h=mount(true),view=await h.render();
  assert.deepEqual(h.requests,[{page:1,page_size:10,reference_code:'REF-22'}]);
  const cards=nodes(view.board,'PublicTalentCard');
  assert.deepEqual(cards.map(card=>card.candidate.id),[22]);
  const [card]=cards;
  assert.equal(card.candidate.refId,'REF-22');
  assert.equal(card.candidate.authorUserId,null);
  assert.equal(card.candidate.explorerUserId,null);
  assert.equal(card.canViewAvailability,false);
  assert.equal(card.canRequestBooking,false);
  assert.equal(JSON.stringify(card.candidate).includes('private-profile@example.test'),false);
  assert.equal(JSON.stringify(card.candidate).includes('0400000000'),false);
  const login=nodes(view.entry,'Button').find(p=>String(p.to).includes('/login?next='));
  assert.ok(login);
  assert.equal(new URL(login.to,'https://chemisttasker.test').searchParams.get('next'),
    '/talent/public-board?reference_code=REF-22');
  const filters=nodes(view.board,'FiltersSidebar')[0];
  filters.onChange({...filters.filters,roles:['Intern']});
  const filtered=await h.render();
  assert.deepEqual(h.requests[1],{page:1,page_size:10,roles:'["Intern"]',reference_code:'REF-22'});
  assert.deepEqual(nodes(filtered.board,'PublicTalentCard').map(row=>row.candidate.id),[22]);
});

function mountedTalentBoard(next, overrides={}, fetchPage=null) {
  const ui=hooks(), navigated=[];
  const router={useNavigate:()=>dest=>navigated.push(dest),
    useLocation:()=>({pathname:'/talent/public-board',search:'?reference_code=REF-22'})};
  const filterFile=next?
    'landing_next/migrated/pages/dashboard/sidebar/TalentBoard/hooks/useTalentFilters.ts':
    'src/pages/dashboard/sidebar/TalentBoard/hooks/useTalentFilters.ts';
  const realFilter=load(filterFile,{react:ui.react,
    '@chemisttasker/shared-core':{filterTalentCandidates:presentation.filterTalentCandidates},
    '@chemisttasker/shared-core/skills_registry.json':registry});
  const model=load('src/pages/dashboard/sidebar/TalentBoard/talentModel.ts',{
    './constants':{ENGAGEMENT_LABELS:{}},
    '../../../../../../shared-core/skills_registry.json':registry,
    '@chemisttasker/shared-core':{skillId:skill.skillId,skillLabel:skill.skillLabel,
      newcomerTypeLabel:()=>null},
  });
  const material=Object.fromEntries(['Alert','Box','Button','Chip','Divider','Drawer',
    'IconButton','Paper','Stack','Pagination','Typography','Dialog',
    'InputAdornment','TextField'].map(x=>[x,x]));
  const core={...presentation,...talent, getApiConfig:()=>({}), normalizeVerification:()=>null,
    newcomerTypeLabel:()=>null,getRatingsSummary:async()=>({average:0,count:0}),
    canPublishTalent:()=>false};
  if(fetchPage){
    core.getPublicTalentFeed=fetchPage;
    core.browserPublicTalentFeed=(config,page,pageSize,params,signal)=>{
      assert.equal(config.baseUrl,'/api/v1');
      assert.equal(page,params.page);
      assert.equal(pageSize,params.page_size);
      return fetchPage(params,signal);
    };
    core.getExplorerPostFeed=()=>assert.fail('anonymous entry must not call the authenticated talent feed');
  }
  const realFeed=fetchPage?load(next?
    'landing_next/migrated/pages/dashboard/sidebar/TalentBoard/hooks/useTalentFeed.ts':
    'src/pages/dashboard/sidebar/TalentBoard/hooks/useTalentFeed.ts',{
      react:ui.react,'@chemisttasker/shared-core':core,
      '../../../../../constants/api':{API_BASE_URL:'/api/v1'},
    }):null;
  const mocks={
    react:ui.react,'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-router-dom':router,'@/public/navigation':router,
    '@mui/material':material,
    '@mui/icons-material':new Proxy({}, {get:(_,name)=>String(name)}),
    'lucide-react':{Megaphone:'Megaphone',SlidersHorizontal:'SlidersHorizontal'},
    '@chemisttasker/shared-core':core,
    '@chemisttasker/shared-core/skills_registry.json':registry,
    '@chemisttasker/shared-ui/VerificationBadges':{BadgeGuideLink:'BadgeGuideLink'},
    '@/public/skill-icon':{default:'SkillIcon'},
    '../../../../components/ui/PageHeader':{default:'PageHeader'},
    './hooks/useTalentFeed':realFeed||{useTalentFeed:()=>({posts:[],loading:false,error:null,reload(){}})},
    './hooks/useTalentFilters':realFilter,
    './components/PitchDialog':{default:'PitchDialog'},
    './components/AvailabilitySidebar':{default:'AvailabilitySidebar'},
    './components/TalentOfferDialog':{TalentOfferDialog:'TalentOfferDialog'},
    './components/TalentCardV2':{default:'TalentCardV2'},
    './components/PublicTalentCard':{default:'PublicTalentCard'},
    '../../../../components/dashboard/DashboardContentState':{default:'DashboardContentState'},
    './components/FiltersSidebar':{default:'FiltersSidebar'},
    '../../../../contexts/AuthContext':{useAuth:()=>({user:null,isAdminUser:false})},
    '../../../../utils/dashboardPath':{resolveUserHomePath:()=>'/dashboard'},
    '../../../../utils/roleLabels':{otherStaffRoleLabel:()=>''},
    './constants':{ENGAGEMENT_LABELS:{}},
    './talentModel':model,
  };
  const src=next?'landing_next/migrated/pages/dashboard/sidebar/TalentBoard/index.tsx':
    'src/pages/dashboard/sidebar/TalentBoard/index.tsx';
  const board=load(src,mocks,{location:{pathname:'/talent/public-board',search:''},
    addEventListener(){},removeEventListener(){}});
  const post={
    id:22,referenceCode:'REF-22',roleTitle:'Intern',
    workTypes:['CASUAL'],locationState:'QLD',locationSuburb:'Brisbane',
    availabilityDays:[{date:'2999-02-01'}],skills:['WEBSTER_PACKING_DAA'],
    ratingAverage:4.5,ratingCount:2,is_anonymous:true,
    authorUserId:null,explorerUserId:null,...overrides,
  };
  return {render:()=>{ui.reset();const index=board.default({publicMode:true,
    publicPresentation:next,externalPosts:[post],externalLoading:false});
    return index;},component:board.default,renderWithProps:props=>ui.render(board.default,props),navigated};
}
test('C #7 real Vite and Next TalentBoard/index render consistent public Candidate cards',()=>{
  const results=[];
  for(const next of [false,true]){
    const view=mountedTalentBoard(next);
    const tree=view.render();
    const card=nodes(tree,next?'PublicTalentCard':'TalentCardV2')[0];
    assert.ok(card,'real board must hand its projected candidate to the card');
    assert.equal(card.canViewAvailability,false,'anonymous public board cannot open private availability');
    assert.equal(card.candidate.id,22);
    assert.equal(card.candidate.refId,'REF-22');
    assert.equal(card.candidate.role,'Intern');
    assert.deepEqual(Array.from(card.candidate.availableDates),['2999-02-01']);
    assert.equal(card.candidate.ratingAverage,4.5);
    assert.equal(card.candidate.ratingCount,2);
    assert.equal(card.candidate.authorUserId,null);
    results.push({ref:card.candidate.refId,role:card.candidate.role,
      work:card.candidate.workTypes,dates:card.candidate.availableDates,
      rating:card.candidate.ratingAverage});
  }
  assert.deepEqual(JSON.parse(JSON.stringify(results[0])),JSON.parse(JSON.stringify(results[1])));
});

for (const next of [false,true]) test(`R blank public title survives Pharmacist filter on ${next?'Next':'Vite'}`,()=>{
  const view=mountedTalentBoard(next,{roleTitle:'',roleCategory:'PHARMACIST'});
  let tree=view.render();
  const filters=nodes(tree,'FiltersSidebar')[0];
  assert.ok(filters.roleOptions.includes('Pharmacist'),'Pharmacist role filter must exist');
  filters.onChange({...filters.filters,roles:['Pharmacist']});
  tree=view.render();
  const card=nodes(tree,next?'PublicTalentCard':'TalentCardV2')[0];
  assert.ok(card,'filtered candidate remains visible');
  assert.equal(card.candidate.role,'Pharmacist');
});

for (const next of [false,true]) test(`public feed retry keeps the selected Talent scope on ${next?'Next':'Vite'}`,async()=>{
  let failed=false;
  const requests=[];
  const view=mountedTalentBoard(next,{},async params=>{
    requests.push(JSON.parse(JSON.stringify(params)));
    if(failed) throw new Error('Synthetic service failure');
    return {count:0,results:[],facets:{roles:['Intern'],states:[],work_types:[],role_skills:{},software:[]}};
  });
  const props={publicMode:true,publicPresentation:next};
  let tree=await view.renderWithProps(props);
  const filters=nodes(tree,'FiltersSidebar')[0];
  failed=true;
  filters.onChange({...filters.filters,roles:['Intern']});
  tree=await view.renderWithProps(props);
  const recovery=next
    ? nodes(tree,'Button').find(button=>button.children==='Try again')?.onClick
    : nodes(tree,'DashboardContentState').find(state=>state.kind==='error'&&state.actionLabel==='Try again')?.onAction;
  assert.equal(typeof recovery,'function');
  assert.equal(nodes(tree,'Button').some(button=>button.children==='Reset filters'),false,'outage must not appear as an empty search');
  assert.deepEqual(requests.at(-1),{page:1,page_size:10,roles:'["Intern"]',reference_code:'REF-22'});
  failed=false;
  recovery();
  tree=await view.renderWithProps(props);
  assert.deepEqual(requests.at(-1),requests.at(-2),'only the same scoped Talent read repeats');
  assert.equal(nodes(tree,'FiltersSidebar')[0].filters.roles[0],'Intern');
  assert.equal(!next||nodes(tree,'Button').some(button=>button.children==='Reset filters'),true,'a settled empty search still allows filter reset');
});

function realLogin(next, rawNext, verified=true) {
  const ui=hooks(), navigations=[], announcements=[], storage=new Map();
  const search='?next='+encodeURIComponent(rawNext);
  const localStore={getItem:k=>storage.get('l:'+k)||null,
    setItem:(k,v)=>storage.set('l:'+k,String(v)),
    removeItem:k=>storage.delete('l:'+k)};
  const sessionStore={getItem:k=>storage.get('s:'+k)||null,
    setItem:(k,v)=>storage.set('s:'+k,String(v)),
    removeItem:k=>storage.delete('s:'+k)};
  const window={location:{pathname:'/login',search,
    replace:to=>navigations.push(to),assign:to=>navigations.push(to)},
    localStorage:localStore,sessionStorage:sessionStore,
    dispatchEvent:event=>announcements.push(event.type)};
  const browser=load('landing_next/shared/browser-session.ts',{'@chemisttasker/shared-core':sharedCore},window);
  const authContinuation=next
    ? load('landing_next/public/auth-continuation.ts',{'@/shared/browser-session':browser},window)
    : null;
  const dashboard=load(next?'landing_next/migrated/utils/dashboardPath.ts':
    'src/utils/dashboardPath.ts',{},window);
  const user={id:44,role:'EXPLORER',is_mobile_verified:verified};
  const auth={login(){} ,user:null};
  const route={useNavigate:()=>where=>navigations.push(where),
    Link:'Link',useLocation:()=>({pathname:'/login',search,state:{}})};
  const icons={Visibility:'Visibility',VisibilityOff:'VisibilityOff'};
  const material=Object.fromEntries(['Typography','TextField','Button','Box','CircularProgress',
    'Alert','Link','InputAdornment','IconButton','Checkbox','FormControlLabel']
    .map(x=>[x,x]));
  const core={browserLoginSession:async()=>({access:'session-token',refresh:'',user}),
    hasOrganizationAccess:()=>false};
  const mocks={
    react:ui.react,'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-router-dom':route,'@/public/navigation':route,
    '@/public/auth-continuation':authContinuation,
    'react-google-recaptcha':{default:'ReCAPTCHA'},
    '@mui/material':material,'@mui/icons-material':icons,
    '../constants/api':{API_BASE_URL:'/api/v1'},
    '@chemisttasker/shared-core':core,
    '../contexts/AuthContext':{useAuth:()=>auth},
    '../layouts/AuthLayout':{default:'AuthLayout'},
    '../components/PublicLogoTopBar':{default:'PublicLogoTopBar'},
    '../utils/dashboardPath':{resolveDashboardPath:dashboard.resolveDashboardPath,
      resolveUserHomePath:dashboard.resolveUserHomePath},
    '../utils/ownerSetup':{getOwnerSetupStatus:async()=>({nextPath:null})},
    '../utils/seo':{setRobotsMeta(){}},
    '../../shared/session-provider':{useSession:()=>({status:'anonymous'})},
    '../../shared/browser-session':browser,
    '../../landing_next/shared/browser-session':browser,
    '../constants/roles':{ORG_ROLES:['ORGANIZATION','ORG_ADMIN','REGION_ADMIN']},
  };
  const component=load(next?'landing_next/migrated/pages/login.tsx':
    'src/pages/login.tsx',mocks,window).default;
  return {
    navigations,ui,window,sessionStore,storage,
    async submit(){
      let tree=await ui.render(component);
      for(const [label,value] of [['Email','worker@example.test'],['Password','secret']]){
        const input=nodes(tree,'TextField').find(p=>p.label===label);
        assert.ok(input,label);
        input.onChange({target:{value}});
        tree=await ui.render(component);
      }
      const form=nodes(tree,'form')[0];
      assert.ok(form,'real login form is mounted');
      await form.onSubmit({preventDefault(){}});
      await ui.render(component);
    },
  };
}
test('R #2/#5 Vite login resumes a sanitized QR return, not its generic overview',async()=>{
  const app=realLogin(false,'/talent/public-board?reference_code=REF-22');
  await app.submit();
  assert.deepEqual(app.navigations,['/talent/public-board?reference_code=REF-22']);
});
test('C #5 Vite and Next reject external login next destinations',async()=>{
  for(const next of [false,true]){
    const app=realLogin(next,'https://untrusted.example/private');
    await app.submit();
    assert.equal(app.navigations.some(where=>String(where).includes('untrusted.example')),false);
    assert.ok(app.navigations.some(where=>String(where).includes('/dashboard/explorer')));
  }
});
test('C #5 Next login respects the existing safe browser return destination',async()=>{
  const app=realLogin(true,'/talent/public-board?reference_code=REF-22');
  await app.submit();
  assert.deepEqual(app.navigations,['/talent/public-board?reference_code=REF-22']);
});
test('R #5 Next pending mobile verification wins over a public QR next redirect',async()=>{
  const app=realLogin(true,'/talent/public-board?reference_code=REF-22',false);
  await app.submit();
  assert.deepEqual(app.navigations,['/mobile-verify']);
});

test('R #2 Vite QR next survives mobile verification and resumes after success',async()=>{
  const destination='/talent/public-board?reference_code=REF-22';
  const app=realLogin(false,destination,false);
  await app.submit();
  assert.deepEqual(app.navigations,['/mobile-verify']);
  app.window.location.search='';
  const browser=load('landing_next/shared/browser-session.ts',{'@chemisttasker/shared-core':sharedCore},app.window);
  const ui=hooks();
  const verify=load('src/pages/MobileOTPVerify.tsx',{
    react:ui.react,'react/jsx-runtime':{jsx,jsxs:jsx},
    '@chemisttasker/shared-core':{canSkipOverseasMobileCheck:()=>false},
    'react-router-dom':{Link:'Link'},
    '@mui/material':Object.fromEntries(['TextField','Button','Box','CircularProgress','Alert','Link','Typography','Stack'].map(x=>[x,x])),
    '../layouts/AuthLayout':{default:'AuthLayout'},'../components/PublicLogoTopBar':{default:'PublicLogoTopBar'},
    '../utils/browserMobileOtp':{verifyBrowserMobileOtp:async()=>({user:{role:'EXPLORER'}})},
    '../contexts/AuthContext':{useAuth:()=>({user:{role:'EXPLORER'},setUser(){},login(){}})},
    '../utils/dashboardPath':{resolveDashboardPath:()=>'/dashboard/explorer/overview'},
    '../../landing_next/shared/browser-session':browser,
  },app.window).default;
  const tree=await ui.render(verify);
  const form=nodes(tree,'form').find(p=>typeof p.onSubmit==='function');
  assert.ok(form,'verification form');
  await form.onSubmit({preventDefault(){}});
  assert.deepEqual(app.navigations,['/mobile-verify',destination]);
  assert.equal(app.sessionStore.getItem('ct:return-to'),null,'consumed destination is cleared');
});


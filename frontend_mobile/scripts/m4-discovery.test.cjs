// M4-06 tests execute the COMPLETE native public modules with real hook callbacks.
process.env.TZ = 'UTC';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../node_modules/typescript');
const root = path.resolve(__dirname, '..');
const jsx = (type, props) => ({ type, props: props || {} });
const Card = props => jsx('Card', props);
Card.Content = props => jsx('CardContent', props);
Card.Cover = props => jsx('CardCover', props);
const TextInput = props => jsx('TextInput', props);
TextInput.Icon = props => jsx('TextInputIcon', props);
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
function hooks() {
  const state = [], effects = [], cleanups = [];
  let cursor = 0;
  const same = (a,b) => a && b && a.length === b.length && a.every((v,i) => v === b[i]);
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [state[index].value, value => {
        state[index].value = typeof value === 'function' ? value(state[index].value) : value;
      }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = { current: initial };
      return state[index];
    },
    useMemo(fn, deps) {
      const index = cursor++;
      if (!(index in state) || !same(state[index].deps,deps)) state[index] = { deps, value: fn() };
      return state[index].value;
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(fn, deps) {
      const index = cursor++;
      if (!(index in state) || !same(state[index].deps,deps)) {
        effects.push(() => {
          cleanups[index]?.();
          cleanups[index] = fn();
          state[index] = { deps };
        });
      }
    },
  };
  react.default = react;
  return {
    react,
    async render(component, props) {
      let result;
      for (let i=0; i<5; i++) {
        cursor=0; result=component(props);
        while(effects.length) effects.shift()();
        for(let j=0;j<6;j++) await Promise.resolve();
      }
      cursor=0;
      return component(props);
    },
    unmount() { cleanups.forEach(fn => fn?.()); },
  };
}
function load(relative, modules) {
  const filename = path.join(root, relative);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename,'utf8'), {
    fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    module, exports: module.exports, Date, Intl, URL, URLSearchParams, AbortController,
    process: { env: {} }, setTimeout: callback => { callback(); return 1; },
    clearTimeout() {}, console,
    require(name) {
      if (!(name in modules)) throw Error('Unmocked module ' + name + ' in ' + relative);
      const value = modules[name];
      return value && typeof value === 'object' && 'default' in value && !value.__esModule ?
        { __esModule: true, ...value } : value;
    },
  }, { filename });
  return module.exports;
}
function collect(node, type, out=[]) {
  if (Array.isArray(node)) { node.forEach(x=>collect(x,type,out)); return out; }
  if (node == null || typeof node !== 'object') return out;
  if (typeof node.type === 'function') return collect(node.type(node.props),type,out);
  if (node.type === type) out.push(node.props);
  collect(node.props?.children,type,out);
  return out;
}
// The public endpoint owns visible-card facets and filters before paginating.
const facets = {
  roles: ['Intern','Pharmacist','Technician'], states: ['NSW','QLD'], work_types: ['Casual','Placement'],
  role_skills: {Intern:['WEBSTER_PACKING_DAA']}, software: [],
};
const publicPage = (results, {count = results.length, next = null} = {}) => ({count, next, results, facets});
const visibleText = (tree, value) => collect(tree, 'Text').some(p => {
  const text = Array.isArray(p.children) ? p.children.join('') : String(p.children);
  return text.includes(value);
});
const fixture = (id, role='Technician') => ({
  id, role_title: role, role_category: 'OTHER_STAFF',
  work_types: ['CASUAL'], location_state: 'QLD', location_suburb: 'Brisbane',
  reference_code: 'REF-' + id, availability_days: [{ date: '2026-11-10' }],
});
function boardHarness() {
  const host=hooks(), calls=[], signals=[], pages=[], routes=[];
  const user={current: null, generation: 1};
  const getPublicTalentFeed = async (params, signal) => {
    calls.push({...params}); signals.push(signal);
    if (!pages.length) throw Error('Unqueued public talent page');
    const reply=pages.shift();
    return reply.promise || (reply instanceof Error ? Promise.reject(reply) : reply);
  };
  const registry=JSON.parse(fs.readFileSync(path.join(root,'../shared-core/skills_registry.json'),'utf8'));
  const realSkills=load('../shared-core/src/skills.ts',{});
  const sharedTalent=load('../shared-core/src/talent.ts', {
    './domains/talent/api': {}, './utils/serialization': {},
    './transport/application': { getSessionGeneration: () => user.generation },
  });
  const presentation=load('../shared-core/src/domains/talent/presentation.ts', {
    '../../skills': realSkills,
    '../onboarding/newcomer':load('../shared-core/src/domains/onboarding/newcomer.ts', {}),
  });
  const verification=load('../shared-core/src/domains/onboarding/verification.ts', {});
  const core={getPublicTalentFeed,...realSkills,...sharedTalent,...presentation,...verification};
  const hook=load('roles/shared/talent-board/useTalentFeed.ts', {
    react:host.react, '@chemisttasker/shared-core':core,
  });
  const preferences=load('roles/shared/talent-board/components/DiscoveryPreferences.tsx', {
    react:host.react, 'react/jsx-runtime':{jsx,jsxs:jsx}, 'react-native':{View:'View'},
    'react-native-paper':{Button:'Button',Checkbox:{Item:'CheckboxItem'},Text:'Text',TextInput:'TextInput'},
    // Isolate the native location/Maps boundary while rendering the real controls.
    '../../pharmacies/GooglePlacesInput':{default:'GooglePlacesInput'},
  });
  const module=load('app/explore/talent-board.tsx', {
    react:host.react, 'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-native':{ScrollView:'ScrollView',StyleSheet:{create:x=>x},View:'View'},
    'react-native-paper':{Button:'Button',Card,Text:'Text',TextInput:'TextInput',Chip:'Chip'},
    'expo-router':{useRouter:()=>({push:x=>routes.push(x),replace:x=>routes.push(x),back(){},canGoBack:()=>false}),
      useLocalSearchParams:()=>({})},
    '@/components/ui/BrandActivityIndicator':{BrandActivityIndicator:'Spinner'},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
    '@chemisttasker/shared-core':core,
    '@/roles/shared/talent-board/useTalentFeed':hook,
    '@/roles/shared/talent-board/components/DiscoveryPreferences':preferences,
    '@chemisttasker/shared-core/skills_registry.json':registry,
    '@/context/AuthContext':{useAuth:()=>({user:user.current})},
    '@/constants/tokens':{colors:{pageBg:'white',textPrimary:'black',textSecondary:'gray',border:'gray',surfaceBg:'white',status:{red:{fg:'red'},amber:{bg:'amber',fg:'black'}}},radius:{card:4},space:{lg:16,md:8,sm:4,'3xl':32},touch:{min:40}},
  });
  return {host,calls,signals,pages,routes,user,render:()=>host.render(module.default),collect,deferred};
}
test('R public board exposes role/state/work type/skill/availability/travel/placement/search filters', async () => {
  const h=boardHarness();
  h.pages.push(publicPage([fixture(1),fixture(2,'Pharmacist')]));
  const tree=await h.render();
  const controls=[...collect(tree,'TextInput'),...collect(tree,'Chip'),...collect(tree,'Button')];
  const labels=controls.map(p=>String(p.accessibilityLabel || p.placeholder || p.children || '')).join(' ');
  for(const name of ['Search','Role','State','Work type','Skill','Travel','Placement','Availability']) {
    assert.match(labels,new RegExp(name,'i'),'missing filter control: '+name);
  }
  collect(tree,'Button').find(p=>p.children==='Sign in to continue.').onPress();
  assert.equal(h.routes[0].pathname,'/login');
  assert.equal(h.routes[0].params.returnTo,'/explore/talent-board');
  h.host.unmount();
});
test('C public Talent page-two failure does not refetch page one; Retry requests the exact page again', async () => {
  const h=boardHarness();
  const pageOne=publicPage(Array.from({length:10}, (_, i) => fixture(i+1)), {count:11});
  const pageTwo=publicPage([fixture(11,'Pharmacist')], {count:11});
  h.pages.push(pageOne);
  let tree=await h.render();
  assert.equal(collect(tree,'Card').length,10);
  const next=collect(tree,'Button').find(p=>p.children==='Next results');
  assert.ok(next,'a second bounded page is available');
  h.pages.push(Error('Page 2 offline'));
  next.onPress();
  tree=await h.render();
  assert.deepEqual(h.calls.map(call=>call.page),[1,2],'page-two failure must not automatically refetch page one');
  assert.ok(collect(tree,'Text').some(p=>p.accessibilityRole==='alert' && /filters are unchanged/.test(p.children)));
  assert.equal(visibleText(tree,'Page 2 offline'),false,'keep transport diagnostics out of the UI');
  assert.equal(visibleText(tree,'No public candidates'),false,'failure must not present as an empty result');
  assert.equal(visibleText(tree,'0 public candidates'),false,'failure does not verify a zero count');
  const retry=collect(tree,'Button').find(p=>p.children==='Try again');
  assert.ok(retry,'failure presents a working retry');
  h.pages.push(pageTwo);
  retry.onPress(); tree=await h.render();
  assert.deepEqual(h.calls.map(call=>call.page),[1,2,2]);
  assert.deepEqual(h.calls[2],h.calls[1],'retry retains the exact query');
  assert.equal(collect(tree,'Card').length,1,'current page only; the server does not return an appended collection');
  assert.ok(visibleText(tree,'Pharmacist'));
  const previous=collect(tree,'Button').find(p=>p.children==='Previous results');
  assert.ok(previous);
  h.pages.push(pageOne);
  previous.onPress(); tree=await h.render();
  assert.deepEqual(h.calls.map(call=>call.page),[1,2,2,1]);
  assert.equal(collect(tree,'Card').length,10,'the prior page remains reachable without restarting the search');
  h.host.unmount();
});

function articleHarness(section='blog') {
  const host=hooks(), calls=[], pages=[], routes=[];
  const module=load('features/explore/ArticleFeed.tsx', {
    react:host.react,'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-native':{Image:'Image',ScrollView:'ScrollView',StyleSheet:{create:x=>x},View:'View'},
    'react-native-paper':{Button:'Button',Card,
      Searchbar:'Searchbar',Text:'Text',Chip:'Chip'},
    'expo-router':{useRouter:()=>({push:x=>routes.push(x),replace(){},back(){},canGoBack:()=>false})},
    '@/components/ui/BrandActivityIndicator':{BrandActivityIndicator:'Spinner'},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
    '@/config/api':{chemistTaskerApi:{publicContent:{listArticles:async options=>{
      calls.push(options);
      const item=pages.shift();
      if(!item)throw Error('No article page queued');
      return item.promise || (item instanceof Error ? Promise.reject(item) : item);
    }}}},
    '@/constants/tokens':{colors:{pageBg:'white',textPrimary:'black',textSecondary:'gray',border:'gray',surfaceBg:'white',primary:'blue',status:{red:{fg:'red'}}},radius:{card:4},space:{lg:16,md:8,sm:4,'3xl':32,'2xl':20},touch:{min:40}},
    './webLinks':{safePublicUrl:x=>x},
  });
  return {host,calls,pages,routes,render:()=>host.render(module.default,{section}),collect,deferred};
}
const article=(id,topic='practice')=>({
  id,kind:'blog',title:'Article '+id,slug:'article-'+id,topic,
  excerpt:'Public pharmacy guidance',read_minutes:3,cover_url:null,
});
test('R blog topic selector sends topic+kind and retains query on page two',async()=>{
  const h=articleHarness('blog');
  h.pages.push({results:[article(1)],next:'/api/v1/public-hub/articles/?page=2'});
  let tree=await h.render();
  const topic=collect(tree,'Chip').find(p=>/Career/i.test(String(p.children)));
  assert.ok(topic,'rendered topic control for Career is required');
  h.pages.push({results:[article(2,'career')],next:'/api/v1/public-hub/articles/?page=2'});
  topic.onPress();
  tree=await h.render();
  assert.equal(h.calls.at(-1).kind,'blog');
  assert.equal(h.calls.at(-1).topic,'career');
  const more=collect(tree,'Button').find(p=>p.children==='Load more articles');
  assert.ok(more);
  h.pages.push({results:[article(3,'career')],next:null});
  more.onPress(); await h.render();
  assert.equal(h.calls.at(-1).page,2);
  assert.equal(h.calls.at(-1).topic,'career');
  h.host.unmount();
});
test('public Learning feed requests the supported career topic (no learning topic exists)',async()=>{
  const h=articleHarness('learning');
  h.pages.push({results:[],next:null});
  await h.render();
  assert.equal(h.calls.at(-1).topic,'career');
  assert.equal(h.calls.at(-1).kind,undefined);
  h.host.unmount();
});
test('C failing article page two preserves first-page results and visible error',async()=>{
  const h=articleHarness('news');
  h.pages.push({results:[{...article(4),kind:'news'}],next:'/api/v1/public-hub/articles/?page=2'});
  let tree=await h.render();
  h.pages.push(Error('News page offline'));
  collect(tree,'Button').find(p=>p.children==='Load more articles').onPress();
  tree=await h.render();
  assert.equal(collect(tree,'Card').length,1);
  assert.ok(visibleText(tree,'Article 4'));
  assert.ok(collect(tree,'Text').some(p=>p.accessibilityRole==='alert' && p.children==='More articles could not load.'));
  assert.equal(visibleText(tree,'News page offline'),false);
  const retry=collect(tree,'Button').find(p=>p.children==='Retry more articles');
  assert.ok(retry);
  h.pages.push({results:[{...article(5),kind:'news'}],next:null});
  retry.onPress(); tree=await h.render();
  assert.deepEqual(h.calls[2],h.calls[1],'retry retains the same kind and page');
  assert.equal(collect(tree,'Card').length,2);
  assert.ok(visibleText(tree,'Article 4') && visibleText(tree,'Article 5'));
  h.host.unmount();
});
function learningHarness() {
  const host=hooks(), calls=[], results=[], options=[], user={current:{id:11,role:'OTHER_STAFF'}};
  const component=load('roles/pharmacist/learning.tsx',{
    react:host.react,'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-native':{Linking:{openURL:async()=>{}},ScrollView:'ScrollView',StyleSheet:{create:x=>x},View:'View'},
    'expo-router':{useFocusEffect:cb=>host.react.useEffect(cb,[cb])},
    'react-native-paper':{Button:'Button',Card,
      Chip:'Chip',Text:'Text',TextInput},
    '@/components/ui/BrandActivityIndicator':{BrandActivityIndicator:'Spinner'},
    '@/config/api':{chemistTaskerApi:{
      publicContent:{listArticles:async args=>{
        calls.push(['articles',args]);
        return results.shift() || {results:[],next:null};
      }},
      marketplace:{getListingOptions:async()=>{
        calls.push(['role',user.current?.id]);
        const result=options.shift();
       if(result instanceof Error || result?.name === 'ApiError')throw result;
       return result?.promise ? result.promise : result || {role_code:null};
      }},
    }},
    '@/context/AuthContext':{useAuth:()=>({user:user.current})},
    '@/components/ui/ContentState':{ContentState:'ContentState'},
    '@/constants/tokens':{colors:{pageBg:'white',textPrimary:'black',textSecondary:'gray',textMuted:'gray',primary:'blue',primarySoft:'white',border:'gray',surfaceBg:'white',tone:{violet:{fg:'purple'}},status:{red:{fg:'red'}}},radius:{card:4},space:{lg:16,md:8,sm:4,xs:2,'3xl':32},font:{outfit:{semiBold:'bold'},inter:{semiBold:'bold'}},touch:{min:40}},
  });
  return {host,calls,results,options,user,render:()=>host.render(component.default)};
}
test('R OTHER_STAFF technician receives a pathway from server role_code, not generic account role',async()=>{
  const h=learningHarness();
  h.results.push({results:[],next:null});
  h.options.push({role_code:'TECHNICIAN'});
  const tree=await h.render();
  const words=collect(tree,'Text').map(p=>String(p.children)).join(' ');
  assert.match(words,/Dispensary workflow and workplace development/);
  assert.ok(h.calls.some(c=>c[0]==='role'),'real listing-options context must be queried');
  h.host.unmount();
});

test('learning requests a supported career topic',async()=>{
  const h=learningHarness();
  await h.render();
  assert.equal(h.calls.find(c=>c[0]==='articles')[1].topic,'career');
  h.host.unmount();
});

test('R blank public title remains selectable as Pharmacist on native', async()=>{
  const h=boardHarness();
  const page=publicPage([{...fixture(71,''),role_category:'PHARMACIST'}]);
  h.pages.push(page);
  let tree=await h.render();
  const role=collect(tree,'Chip').find(p=>p.children==='Pharmacist');
  assert.ok(role,'Pharmacist role filter must exist');
  h.pages.push(page);
  role.onPress(); tree=await h.render();
  assert.equal(h.calls.at(-1).roles,'["Pharmacist"]');
  assert.equal(collect(tree,'Card').length,1);
  assert.ok(collect(tree,'Text').some(p=>p.children==='Pharmacist'));
  h.host.unmount();
});

test('R career switcher uses the web learning pathway',async()=>{
  const h=learningHarness(); h.user.current={id:51,role:'EXPLORER'};
  h.options.push({role_code:'CAREER_SWITCHER',can_trade_personally:false,blockers:[]});
  const tree=await h.render();
  assert.ok(collect(tree,'Text').some(p=>p.children==='Career transition and pharmacy pathways'));
  h.host.unmount();
});

test('C unmapped newcomer subtype responses retain Explorer learning',async()=>{
  for(const code of ['JUNIOR','OVERSEAS']){
    const h=learningHarness(); h.user.current={id:51,role:'EXPLORER'};
    h.options.push({role_code:code,can_trade_personally:false,blockers:[]});
    const tree=await h.render();
    assert.ok(collect(tree,'Text').some(p=>p.children==='Career discovery and pharmacy pathways'),code);
    h.host.unmount();
  }
});

test('qualification: real STUDENT newcomer subtype uses the supported student learning pathway',async()=>{
  const h=learningHarness(); h.user.current={id:51,role:'EXPLORER'};
  h.options.push({role_code:'STUDENT',can_trade_personally:false,blockers:[]});
  const tree=await h.render();
  assert.ok(collect(tree,'Text').some(p=>p.children==='Study, placement and transition to practice'));
  h.host.unmount();
});


test('R #1 rendered public filters send exact bounded server queries and find an older matching card',async()=>{
  const h=boardHarness();
  const other={...fixture(1),location_state:'NSW',location_suburb:'Sydney',open_to_travel:false};
  const target={...fixture(12,'Intern'),work_types:['PLACEMENT'],skills:['WEBSTER_PACKING_DAA'],
    open_to_travel:true,availability_days:[{date:'2027-03-10'}]};
  const first=publicPage([other, ...Array.from({length:9}, (_, i) => fixture(i+2))], {count:12});
  h.pages.push(first,publicPage([fixture(11),target], {count:12}));
  let tree=await h.render();
  assert.equal(collect(tree,'Card').length,10);
  assert.equal(visibleText(tree,'Sydney'),true);
  assert.equal(visibleText(tree,'Intern'),false,'unfiltered page one does not contain the target');
  collect(tree,'Button').find(p=>p.children==='Next results').onPress();tree=await h.render();
  assert.equal(collect(tree,'Card').length,2);
  assert.ok(visibleText(tree,'Intern'));
  assert.deepEqual(h.calls,[{page:1,page_size:10},{page:2,page_size:10}]);
  const params={page:1,page_size:10};
  const send=async (press,key,value)=>{
    h.pages.push(publicPage(key==='availability_end' ? [target] : []));
    const before=h.calls.length;
    params[key]=value;
    press(); tree=await h.render();
    assert.equal(h.calls.length,before+1,'one bounded request per committed change: '+key);
    assert.deepEqual(h.calls.at(-1),params);
  };
  const choose=async (label,key,value)=>{
    const chip=collect(tree,'Chip').find(p=>p.accessibilityLabel===label || (!p.accessibilityLabel && p.children===label));
    assert.ok(chip,'missing rendered filter chip '+label);
    await send(chip.onPress,key,value);
  };
  await choose('Role Intern','roles','["Intern"]');
  await choose('State QLD','states','["QLD"]');
  await choose('Work type Placement','work_types','["Placement"]');
  await choose('Skill WEBSTER_PACKING_DAA','skills','["WEBSTER_PACKING_DAA"]');
  await choose('Travel','willing_to_travel',true);
  await choose('Placement','placement_seeker',true);
  for(const [label,text,key,value] of [
    ['Search talent','  REF-12  ','search','REF-12'],
    ['Availability start','2027-03-09','availability_start','2027-03-09'],
    ['Availability end','2027-03-11','availability_end','2027-03-11'],
  ]){
    const input=collect(tree,'TextInput').find(p=>p.accessibilityLabel===label);
    assert.ok(input,label);
    await send(()=>input.onChangeText(text),key,value);
  }
  assert.equal(collect(tree,'Card').length,1,'server-filtered response contains the later-page matching candidate');
  assert.ok(visibleText(tree,'Intern') && visibleText(tree,'1 public candidates'));
  h.pages.push(first);
  collect(tree,'Button').find(p=>p.children==='Clear filters').onPress();
  tree=await h.render();
  assert.deepEqual(h.calls.at(-1),{page:1,page_size:10});
  assert.equal(collect(tree,'Card').length,10);
  assert.equal(h.calls.length,12,'no automatic whole-feed traversal');
  h.host.unmount();
});

test('R #3 stale account response cannot overwrite new account, even on success', async()=>{
  const h=boardHarness(), old=deferred();
  h.pages.push(old);
  let tree=await h.render();
  assert.equal(h.calls.length,1);
  h.user.current={id:99,role:'OWNER'};
  h.user.generation++;
  h.pages.push(publicPage([fixture(9,'Pharmacist')]));
  tree=await h.render();
  old.resolve(publicPage([fixture(1,'Technician')]));
  tree=await h.render();
  assert.equal(h.calls.length,2);
  assert.equal(h.signals[0].aborted,true);
  assert.equal(collect(tree,'Card').length,1);
  assert.ok(collect(tree,'Text').some(p=>p.children==='Pharmacist'));
  assert.equal(visibleText(tree,'Technician'),false);
  collect(tree,'Button').find(p=>p.children==='Open talent workspace').onPress();
  assert.deepEqual(h.routes,['/owner/talent-board']);
  h.host.unmount();
});

test('R #3 same-render public Talent retry keeps one pending request',async()=>{
  const h=boardHarness();
  h.pages.push(Error('Initial public outage'));
  let tree=await h.render();
  const retry=collect(tree,'Button').find(p=>p.children==='Try again');
  assert.ok(retry,'failure presents a working retry');
  const pending=deferred(), unexpected=deferred();
  h.pages.push(pending,unexpected);
  retry.onPress(); retry.onPress(); // no render between attempts
  try {
    assert.deepEqual(
      h.calls.slice(1).map((query,index)=>({query,aborted:h.signals[index+1].aborted})),
      [{query:{page:1,page_size:10},aborted:false}],
      'keep one live retry after the original failure; do not cancel and restart on a duplicate tap',
    );
    pending.resolve(publicPage([fixture(7)]));
    tree=await h.render();
    assert.equal(collect(tree,'Card').length,1);
  } finally {
    h.host.unmount();
  }
});

test('R #3 a changed Talent query aborts its pending retry, and the new query can retry after failure',async()=>{
  const h=boardHarness();
  const stale=deferred(), replacement=deferred(), recovered=deferred();
  h.pages.push(Error('Initial outage'),stale,replacement,recovered);
  const retryFor=tree=>collect(tree,'Button').find(p=>p.children==='Try again');
  const original={page:1,page_size:10};
  const filtered={...original,search:'hospital'};
  try {
    let tree=await h.render();
    retryFor(tree).onPress();
    assert.deepEqual(h.calls,[original,original]);
    collect(tree,'TextInput').find(p=>p.accessibilityLabel==='Search talent').onChangeText('hospital');
    tree=await h.render();
    assert.deepEqual(h.calls,[original,original,filtered]);
    assert.equal(h.signals[1].aborted,true,'changing filters cancels the obsolete request');
    assert.equal(h.signals[2].aborted,false,'the replacement request remains live');
    stale.resolve(publicPage([fixture(11,'Technician')]));
    tree=await h.render();
    assert.equal(visibleText(tree,'Technician'),false,'late old results never appear for the new query');
    replacement.reject(Error('Filtered outage'));
    tree=await h.render();
    const retry=retryFor(tree);
    assert.ok(retry,'settling the failed new query releases it for an explicit retry');
    retry.onPress();
    retry.onPress();
    assert.deepEqual(h.calls,[original,original,filtered,filtered]);
    assert.equal(h.signals[3].aborted,false);
    recovered.resolve(publicPage([fixture(12,'Pharmacist')]));
    tree=await h.render();
    assert.ok(visibleText(tree,'Pharmacist'));
    assert.equal(visibleText(tree,'Technician'),false);
  } finally { h.host.unmount(); }
});

test('R #3 public Talent pagination never trusts the server-provided next URL',async()=>{
  const h=boardHarness();
  h.pages.push(publicPage(Array.from({length:10}, (_, i) => fixture(i+1)), {
    count:11,next:'https://untrusted.example/feed/?page=999',
  }));
  let tree=await h.render();
  assert.deepEqual(h.calls,[{page:1,page_size:10}],'no autonomous next request');
  h.pages.push(publicPage([fixture(11)],{count:11}));
  collect(tree,'Button').find(p=>p.children==='Next results').onPress();
  tree=await h.render();
  assert.deepEqual(h.calls,[{page:1,page_size:10},{page:2,page_size:10}],
    'explicit local page number wins over supplied URL and bogus page');
  assert.equal(collect(tree,'Card').length,1);
  h.host.unmount();
});

test('R #4 blog search stays trimmed through topic changes, page two and clearing topic',async()=>{
  const h=articleHarness('blog');
  h.pages.push({results:[article(1)],next:null});
  let tree=await h.render();
  const bar=collect(tree,'Searchbar')[0];
  assert.ok(bar);h.pages.push({results:[article(2)],next:null});
  bar.onChangeText('  clinical handover  ');tree=await h.render();
  assert.equal(h.calls.at(-1).q,'clinical handover');
  h.pages.push({results:[article(3,'career')],next:'/api/v1/public-hub/articles/?page=2'});
  collect(tree,'Chip').find(p=>p.children==='Career').onPress();tree=await h.render();
  assert.equal(h.calls.at(-1).kind,'blog');
  assert.equal(h.calls.at(-1).topic,'career');
  assert.equal(h.calls.at(-1).q,'clinical handover');
  h.pages.push({results:[article(4,'career')],next:null});
  collect(tree,'Button').find(p=>p.children==='Load more articles').onPress();
  tree=await h.render();
  assert.equal(h.calls.at(-1).page,2);
  assert.equal(h.calls.at(-1).q,'clinical handover');
  assert.equal(collect(tree,'Card').length,2);
  h.pages.push({results:[article(5)],next:null});
  collect(tree,'Chip').find(p=>p.children==='All topics').onPress();
  await h.render();
  assert.equal(h.calls.at(-1).topic,undefined,'clearing topic keeps kind but removes topic');
  assert.equal(h.calls.at(-1).kind,'blog');
  assert.equal(h.calls.at(-1).page,undefined,'new topic starts on page one');
  h.host.unmount();
});

test('R #5 all OTHER_STAFF subtypes use server role_code and real pathway text',async()=>{
  const paths={
    TECHNICIAN:'Dispensary workflow and workplace development',
    ASSISTANT:'Customer service and workplace development',
    INTERN:'Internship, registration and workplace development',
    STUDENT:'Study, placement and transition to practice',
  };
  for(const [roleCode,expected] of Object.entries(paths)){
    const h=learningHarness();
    h.options.push({role_code:roleCode});
    h.results.push({results:[],next:null});
    const tree=await h.render();
    assert.ok(collect(tree,'Text').some(p=>p.children===expected),roleCode);
    assert.ok(h.calls.some(c=>c[0]==='role'));
    h.host.unmount();
  }
});

test('C #5 previously supported Tom/Omar/Zoe pathways retain their own copy',async()=>{
  for(const [role,expected] of [
    ['OWNER','Business, leadership and pharmacy operations'],
    ['PHARMACIST','Clinical practice, career and professional development'],
    ['EXPLORER','Career discovery and pharmacy pathways'],
  ]){
    const h=learningHarness();
    h.user.current={id:51,role};
    h.options.push({role_code:role});
    h.results.push({results:[],next:null});
    const tree=await h.render();
    assert.ok(collect(tree,'Text').some(p=>p.children===expected),role);
    h.host.unmount();
  }
});

test('R #5 real 403 role-options refusal shows neutral pathway then retry recovers',async()=>{
  const h=learningHarness();
  const { ApiError }=load('../shared-core/src/transport/errors.ts', {
    '../domains/onboarding/ahpra':{reportAhpraError:()=>null,AHPRA_UNREADABLE_MESSAGE:''},
  });
  h.options.push(new ApiError('Permission denied',403,{detail:'Permission denied'}));
  h.results.push({results:[],next:null});
  let tree=await h.render();
  assert.ok(collect(tree,'Text').some(p=>String(p.children).includes('Explore professional learning')));
  const retry=collect(tree,'Button').find(p=>p.children==='Retry pathway');
  assert.ok(retry,'the real pathway retry is exposed on service failure');
  h.options.push({role_code:'ASSISTANT'});
  retry.onPress();tree=await h.render();
  assert.ok(collect(tree,'Text').some(p=>p.children==='Customer service and workplace development'));
  h.host.unmount();
});

test('R #5 switching OTHER_STAFF account ignores delayed old role-code response',async()=>{
  const h=learningHarness(), pending=deferred();
  h.options.push(pending);
  h.results.push({results:[],next:null});
  await h.render();
  h.user.current={id:202,role:'OTHER_STAFF'};
  h.options.push({role_code:'INTERN'});
  let tree=await h.render();
  pending.resolve({role_code:'TECHNICIAN'});
  tree=await h.render();
  assert.ok(collect(tree,'Text').some(p=>p.children==='Internship, registration and workplace development'));
  assert.equal(collect(tree,'Text').some(p=>p.children==='Dispensary workflow and workplace development'),false);
  h.host.unmount();
});

test('R #7 public talent skill chips display the canonical registry label while filtering by stable code',async()=>{
  const h=boardHarness();
  const page=publicPage([{...fixture(1),skills:['WEBSTER_PACKING_DAA']}]);
  h.pages.push(page);
  const tree=await h.render();
  const chips=collect(tree,'Chip');
  const skill=chips.find(p=>p.accessibilityLabel==='Skill WEBSTER_PACKING_DAA');
  assert.ok(skill,'skill filter retains the stable registry code as its accessibility label');
  assert.equal(skill.children,'Webster / DAA packing',
    'ordinary readers must see the same human label as the web Skill filter');
  h.pages.push(page);
  skill.onPress();
  const filtered=await h.render();
  assert.equal(h.calls.at(-1).skills,'["WEBSTER_PACKING_DAA"]');
  assert.equal(collect(filtered,'Card').length,1);
  h.host.unmount();
});
test('R #7 failed public talent collection offers Retry, not a misleading Load more action',async()=>{
  const h=boardHarness();
  h.pages.push(Error('Temporary discovery outage'));
  const tree=await h.render();
  assert.ok(collect(tree,'Button').some(p=>p.children==='Try again'));
  assert.equal(collect(tree,'Button').some(p=>/^(Next results|Load more talent)$/.test(p.children)),false);
  assert.ok(collect(tree,'Text').some(p=>p.accessibilityRole==='alert' && /filters are unchanged/.test(p.children)));
  assert.equal(visibleText(tree,'Temporary discovery outage'),false);
  assert.equal(visibleText(tree,'No public candidates'),false);
  h.host.unmount();
});

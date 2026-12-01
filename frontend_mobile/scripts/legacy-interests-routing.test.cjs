const assert=require('node:assert/strict');
const {test}=require('node:test');
const {load,jsx}=require('./m4-notification-harness.cjs');
const plain=value=>JSON.parse(JSON.stringify(value));

for(const persona of ['pharmacist','otherstaff']){
  test(`${persona} legacy Interests deep link resolves the canonical Talent Board and preserves parameters`,()=>{
    const params={publish_availability:'1',source:'saved-link',tag:['weekend','local']};
    const modules={react:{},'react/jsx-runtime':{jsx,jsxs:jsx},'expo-router':{Redirect:'Redirect',useLocalSearchParams:()=>params},
      'react-native':{View:'View',StyleSheet:{create:value=>value}},'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
      'react-native-paper':{Text:'Text',Card:Object.assign(new String('Card'),{Content:'Card.Content'}),Button:'Button',IconButton:'IconButton'}};
    modules['@/roles/pharmacist/interests']=load('roles/pharmacist/interests.tsx',modules);
    const screen=persona==='pharmacist'
      ?load('app/pharmacist/interests.tsx',modules).default
      :load('app/otherstaff/interests.tsx',modules).default;
    const node=screen();assert.equal(node.type,'Redirect');
    assert.deepEqual(plain(node.props.href),{pathname:`/${persona}/talent-board`,params});
    assert.equal(params.publish_availability,'1');
  });
  test(`${persona} Talent Board honors publishing links and ordinary browsing stays closed`,()=>{
    let params={};
    const modules={react:{},'react/jsx-runtime':{jsx,jsxs:jsx},'expo-router':{useLocalSearchParams:()=>params},'@/roles/shared/talent-board':{default:'TalentBoard'}};
    const screen=load(`roles/${persona}/talent-board.tsx`,modules).default;
    for(const flag of ['compose','publish_availability','pitch']){
      params={[flag]:'1'};assert.equal(screen().props.openPitchOnMount,true);
      params={[flag]:'0'};assert.equal(screen().props.openPitchOnMount,false);
    }
    params={};assert.equal(screen().props.openPitchOnMount,false);
  });
  test(`${persona} navigation has one Talent Board entry while other account and work tools remain`,()=>{
    const modules={react:{useMemo:fn=>fn(),useEffect:()=>{},useRef:()=>({current:null})},
      'expo-router':{usePathname:()=>`/${persona}/more`,useRouter:()=>({})},'lucide-react-native':{},
      '@/context/AuthContext':{useAuth:()=>({hasCapability:()=>false})},
      '@/context/WorkspaceContext':{useWorkspace:()=>({workspace:'platform',isLoading:false,selectedPharmacyId:null})},
      '@/roles/shared/dashboard/workerHomeLogic':{workerTab3:()=> 'invoice'}};
    const shell=load('components/shell/useWorkerShell.ts',modules).useWorkerShell(persona);
    const entries=[...shell.more.flatMap(group=>group.items),...shell.account];
    assert.equal(entries.filter(item=>item.route===`/${persona}/talent-board`).length,1);
    assert.equal(entries.some(item=>item.route===`/${persona}/interests`),false);
    for(const route of [`/${persona}/profile`,`/${persona}/memberships`,`/${persona}/publish-availability`,'/attendance','/my-leave'])assert.ok(entries.some(item=>item.route===route),route);
  });
}

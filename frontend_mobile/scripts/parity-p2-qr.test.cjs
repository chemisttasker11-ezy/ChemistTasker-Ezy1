const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('native QR renders web targets for all share kinds', () => {
 const p = path.join(__dirname, '../features/parity/ShareQr.tsx');
 assert.ok(fs.existsSync(p));
 const s = fs.readFileSync(p, 'utf8');
 for (const value of ['/talent/public-board?reference_code=', '/membership/apply/', '/organization/', 'qrcode-generator', 'react-native-svg']) assert.ok(s.includes(value), value);
 for (const file of ['app/share/worker.tsx','app/explore/organization/[slug].tsx','roles/shared/pharmacies/StaffManager.tsx','roles/shared/pharmacies/LocumManager.tsx']) assert.ok(fs.readFileSync(path.join(__dirname,'..',file),'utf8').includes('ShareQr'), file);
});
const ts = require('typescript');
const vm = require('node:vm');
test('invite QR handlers reject malformed links and show valid links', () => {
 for (const manager of ['LocumManager', 'StaffManager']) for (const link of ['chemisttasker.com.au/membership/apply/abcdefgh', 'https://example.com/membership/apply/abcdefgh']) {
  const source = fs.readFileSync(path.join(__dirname, `../roles/shared/pharmacies/${manager}.tsx`), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.React, esModuleInterop:true}}).outputText;
  const state = []; let index = 0;
  const react = {createElement:(type,props,...children)=>({type,props:{...props,children}}), useState:init=>{const i=index++; if (!(i in state)) state[i]=i===15?link:init; return [state[i],v=>{state[i]=v}];},useMemo:fn=>fn(),useCallback:fn=>fn,useEffect:()=>{}};
  const component = new Proxy(function(){}, {get:()=>component});
  const paper = new Proxy({}, {get:(_,key)=>key});
  const mod={exports:{}};
  vm.runInNewContext(code,{module:mod,exports:mod.exports,process,URL,require:id=>id==='react'?react:id==='react-native'?{FlatList:'FlatList',View:'View',ScrollView:'ScrollView',StyleSheet:{create:x=>x}}:id==='react-native-paper'?paper:id==='./types'?{surfaceTokens:{}}:id==='./inviteUtils'?{formatExistingUserRole:()=>'',normalizeEmail:x=>x||''}:id.includes('AuthContext')?{useAuth:()=>({})}:id==='@/constants/tokens'?require('./tokens-fixture.cjs'):id==='expo-router'?{useRouter:()=>({})}:{__esModule:true,default:component,ShareQr:'ShareQr'}});
  const render=()=>{index=0; return mod.exports.default({pharmacyId:1,memberships:[],onMembershipsChanged:()=>{}})};
  const find=(node,predicate)=>{if (!node || typeof node!=='object') return; if(predicate(node)) return node; for(const child of (node.props?.children||[]).flat(Infinity)){const result=find(child,predicate); if(result)return result;}};
  let tree=render();
  find(tree,n=>n.type==='Button' && n.props.children.includes('Show invite QR')).props.onPress();
  tree=render();
  if (link.startsWith('https:')) {const qr=find(tree,n=>n.type==='ShareQr'); assert.equal(qr.props.value,'abcdefgh'); assert.equal(qr.props.origin,'https://example.com');}
  else {assert.equal(find(tree,n=>n.type==='ShareQr'),undefined); assert.ok(state.some(x=>x?.message==='Invitation link is not valid for QR sharing.'));}
 }
});
test('generating a new invite link hides the QR of the previous link', async () => {
 for (const manager of ['LocumManager', 'StaffManager']) {
  const source = fs.readFileSync(path.join(__dirname, `../roles/shared/pharmacies/${manager}.tsx`), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.React, esModuleInterop:true}}).outputText;
  const state = []; let index = 0;
  const react = {createElement:(type,props,...children)=>({type,props:{...props,children}}), useState:init=>{const i=index++; if (!(i in state)) state[i]=i===15?'https://example.com/membership/apply/tokenAAAA':init; return [state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v}];},useMemo:fn=>fn(),useCallback:fn=>fn,useEffect:()=>{}};
  const component = new Proxy(function(){}, {get:()=>component});
  const paper = new Proxy({}, {get:(_,key)=>key});
  const mod={exports:{}};
  vm.runInNewContext(code,{module:mod,exports:mod.exports,process,URL,require:id=>id==='react'?react:id==='react-native'?{FlatList:'FlatList',View:'View',ScrollView:'ScrollView',StyleSheet:{create:x=>x}}:id==='react-native-paper'?paper:id==='./types'?{surfaceTokens:{}}:id==='./inviteUtils'?{formatExistingUserRole:()=>'',normalizeEmail:x=>x||''}:id.includes('AuthContext')?{useAuth:()=>({})}:id==='@/constants/tokens'?require('./tokens-fixture.cjs'):id==='expo-router'?{useRouter:()=>({})}:id==='@chemisttasker/shared-core'?{createMembershipInviteLinkService:async()=>({token:'tokenBBBB'})}:{__esModule:true,default:component,ShareQr:'ShareQr'}});
  const render=()=>{index=0; return mod.exports.default({pharmacyId:1,memberships:[],onMembershipsChanged:()=>{}})};
  const find=(node,predicate)=>{if (!node || typeof node!=='object') return; if(predicate(node)) return node; for(const child of (node.props?.children||[]).flat(Infinity)){const result=find(child,predicate); if(result)return result;}};
  let tree=render();
  find(tree,n=>n.type==='Button' && n.props.children.includes('Show invite QR')).props.onPress();
  tree=render();
  assert.equal(find(tree,n=>n.type==='ShareQr').props.value,'tokenAAAA', manager);
  await find(tree,n=>n.type==='Button' && n.props.mode==='contained' && n.props.loading!==undefined && typeof n.props.onPress==='function' && n.props.onPress.length===0 && /Generate/.test(String(n.props.children))).props.onPress();
  tree=render();
  assert.ok(state.some(x=>typeof x==='string' && x.endsWith('/membership/apply/tokenBBBB')), manager+' new link');
  const qr=find(tree,n=>n.type==='ShareQr');
  assert.ok(!qr || qr.props.value==='tokenBBBB', manager+' stale QR still shows the previous token');
 }
});

test('QR encodes the web URL for each kind and renders a matrix', () => {
 const source = fs.readFileSync(path.join(__dirname, '../features/parity/ShareQr.tsx'), 'utf8');
 const code = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, esModuleInterop:true}}).outputText;
 const mod = {exports:{}}; let encoded;
 const qr = () => ({addData: value => {encoded=value}, make(){}, getModuleCount:()=>1, isDark:()=>true});
 const jsx = (type, props) => ({type, props});
 vm.runInNewContext(code, {module:mod, exports:mod.exports, URL, require: name => name==='react' ? {useMemo:fn=>fn()} : name==='react/jsx-runtime' ? {jsx,jsxs:jsx,Fragment:'Fragment'} : name==='qrcode-generator' ? qr : name==='react-native' ? {useWindowDimensions:()=>({width:360})} : name==='./ParityUI' ? {InfoNote:'InfoNote'} : {__esModule:true, default:'Svg',Path:'Path',Rect:'Rect'}});
 for (const [kind,value,url] of [['worker','ABCD','https://example.com/talent/public-board?reference_code=ABCD'],['pharmacy-invite','abcdefgh','https://example.com/membership/apply/abcdefgh'],['organization','acme','https://example.com/organization/acme']]) {
  const element = mod.exports.ShareQr({kind,value,origin:'https://example.com'});
  assert.equal(encoded,url); assert.equal(element.props.children[0].type,'Svg'); assert.ok(element.props.children[0].props.children[1].props.d);
 }
 assert.equal(mod.exports.shareQrTarget('organization','../bad','https://example.com'),null);
 assert.equal(mod.exports.shareQrTarget('worker','ABCD','chemisttasker.com.au'),null);
});

test('Vite and Expo refuse invalid explicit invite expiries without creating a link', async () => {
  for (const mobile of [false, true]) for (const manager of ['LocumManager', 'StaffManager']) {
    const root = path.resolve(__dirname, mobile ? '../roles/shared/pharmacies' : '../../frontend_web/src/pages/dashboard/sidebar/owner');
    const calls = [], state = [];
    let cursor = 0;
    const react = {
      useState(initial) {
        const i = cursor++;
        if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
        return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
      },
      useEffect() {}, useMemo: fn => fn(), useCallback: fn => fn, useId: () => ':test:',
    };
    const jsx = (type, props) => ({ type, props: props || {} });
    const named = new Proxy({ useTheme: () => ({ breakpoints: { down: () => false } }), useMediaQuery: () => false },
      { get: (target, key) => key in target ? target[key] : key });
    const stubUi = new Proxy({ employmentLabel: x => x, roleLabel: x => x, roleTone: () => '' },
      { get: (target, key) => key in target ? target[key] : key });
    const load = name => {
      const code = ts.transpileModule(fs.readFileSync(path.join(root, name), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
      }).outputText;
      const mod = { exports: {} };
      vm.runInNewContext(code, { module: mod, exports: mod.exports, process, URL, window: { location: { origin: 'https://example.test' } }, require: id => {
        if (id === 'react') return react;
        if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
        if (['@mui/material', 'react-native-paper', 'lucide-react'].includes(id)) return named;
        if (id === 'react-native') return { StyleSheet: { create: x => x }, View: 'View', FlatList: 'FlatList', ScrollView: 'ScrollView' };
        if (id.includes('AuthContext')) return { useAuth: () => ({}) };
        if (id === 'react-router-dom') return { useNavigate: () => () => {} };
        if (id === 'expo-router') return { useRouter: () => ({}) };
        if (id === './inviteUtils') return { normalizeEmail: x => x || '', formatExistingUserRole: () => '' };
        if (id === './types') return { surfaceTokens: {}, requiredUserRoleForMembership: () => '', coerceRole: x => x, coerceWorkType: x => x };
        if (id === './teamUi') return stubUi;
        if (id === '@/constants/tokens') return require('./tokens-fixture.cjs');
        if (id === '@chemisttasker/shared-core') return { createMembershipInviteLinkService: async body => {
          calls.push({ ...body }); return { token: 'exampleABC' };
        } };
        return { __esModule: true, default: 'Stub',
          ...Object.fromEntries(['ShareQr', 'Pill', 'BrandActivityIndicator', 'PendingDirectInvitationsPanel'].map(k => [k, k])) };
      } });
      return mod.exports;
    };
    const ui = mobile ? null : load('teamUi.tsx');
    const Component = load(manager + '.tsx').default;
    const nodes = value => Array.isArray(value) ? value.flatMap(nodes) : value?.props ? [value, ...nodes(value.props.children)] : [];
    const render = () => { cursor = 0; return nodes(Component({ pharmacyId: 7, memberships: [], onMembershipsChanged() {} })); };
    const webDialog = tree => tree.find(node => node.type === 'InviteLinkDialog').props;
    const field = tree => mobile ? tree.find(node => node.type === 'TextInput' && node.props.label === 'Expiry (days)').props :
      nodes(ui.InviteLinkDialog(webDialog(tree))).find(node => node.type === 'TextField' && node.props.label === 'Custom days').props;
    const go = tree => mobile ? tree.find(node => node.type === 'Button' && node.props.children === 'Generate').props.onPress() : webDialog(tree).onGenerate();
    const set = (tree, raw) => mobile ? field(tree).onChangeText(raw) : field(tree).onChange({ target: { value: raw } });
    const error = tree => mobile ? tree.find(node => node.type === 'HelperText')?.props.children : field(tree).helperText;
    await go(render());
    assert.equal(calls.at(-1)?.expires_in_days, 14, manager + ' default');
    for (const raw of ['', '0', '-1', '3.5', '1e2', 'garbage', '9007199254740992']) {
      set(render(), raw); await go(render());
      assert.equal(calls.length, 1, manager + ' invalid duration ' + JSON.stringify(raw));
      assert.match(error(render()), /whole number.*1 day/, manager);
    }
    set(render(), ' 42 ');
    assert.equal(error(render()), undefined, manager + ' correction clears error');
    await go(render());
    assert.deepEqual(calls.at(-1), { pharmacy: 7, category: manager === 'StaffManager' ? 'FULL_PART_TIME' : 'LOCUM_CASUAL', expires_in_days: 42 });
    assert.match(mobile ? render().find(node => node.type === 'TextInput' && node.props.label === 'Invite Link').props.value :
      webDialog(render()).link, /\/membership\/apply\/exampleABC$/);
  }
});

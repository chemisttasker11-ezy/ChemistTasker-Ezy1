import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const code = ts.transpileModule(fs.readFileSync(new URL('./PrivatePostingDrafts.tsx', import.meta.url), 'utf8'), {
  compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX},
}).outputText;
const plain = x => JSON.parse(JSON.stringify(x));
const copyId = 'd3fe18d9-51ee-4733-b369-e4b0154ced52';
const result = body => ({id:body.id,pharmacy_id:body.pharmacy_id,revision:body.expected_revision+1,payload:body.payload});
const flush = () => new Promise(setImmediate);

function setup() {
  const state=[], writes=[], saved=[], phases=[], alerts=[];
  let cursor=0, cleanup, activated=false, generation=1, origin='https://one.invalid';
  let payload={description:'Original copied job'}, allowed=true, resolve, reject, preflight;
  const react={
    useState(initial){const i=cursor++;if(!(i in state))state[i]=initial;return [state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v;}];},
    useRef(initial){const i=cursor++;return state[i]??=( {current:initial} );},
    useLayoutEffect(fn){if(!activated){activated=true;cleanup=fn();}},
  };
  const component = {exports:{}};
  const jsx=(type,props)=>({type,props});
  const imports={
    react,
    'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},
    'react-native':{View:'View',ScrollView:'ScrollView',Alert:{alert:(...args)=>alerts.push(args)}},
    'react-native-paper':{Button:'Button',Dialog:Object.assign('Dialog',{Title:'DialogTitle',ScrollArea:'DialogScrollArea',Actions:'DialogActions'}),Portal:'Portal',Text:'Text'},
    '@chemisttasker/shared-core':{
      capturePrivatePostingDraft:draft=>plain(draft),postingPurchaseDraftSignature:JSON.stringify,
      getApiConfig:()=>({baseURL:origin}),
      privatePostingDrafts:{
        save:body=>{writes.push(plain(body));return new Promise((res,rej)=>{resolve=res;reject=rej;});},
        list:()=>{throw Error('Fresh draft must not browse');},get:()=>{throw Error('Unexpected get');},remove:()=>{throw Error('Unexpected delete');},
      },
    },
    '@/features/parity/utils':{idempotencyKey:()=>{throw Error('Must reuse exact copy id');}},
    '@/utils/authSession':{getSessionGeneration:()=>generation},
  };
  vm.runInNewContext(code,{exports:component.exports,module:component,require:id=>{if(!(id in imports))throw Error('Unexpected '+id);return imports[id];}});
  const props={pharmacyId:7,freshDraftId:copyId,draft:()=>payload,disabled:false,onRestore(){throw Error('Unexpected restore');},
    onFreshDraftSaved:row=>saved.push(plain(row)),onFreshWriteState:phase=>phases.push(phase),
    canSaveFresh:()=>preflight??Promise.resolve(allowed)};
  function render(){cursor=0;return component.exports.default(props);}
  function nodes(n,type){if(!n||typeof n!=='object')return [];if(Array.isArray(n))return n.flatMap(x=>nodes(x,type));return [...(n.type===type?[n.props]:[]),...nodes(n.props?.children,type)];}
  const button=()=>nodes(render(),'Button').find(b=>b.children==='Save private draft');
  return {writes,saved,phases,props,render,nodes,button,
    edit:v=>{payload={description:v};},deny:()=>{allowed=false;},hold:p=>{preflight=p;},
    succeed:row=>resolve(row??result(writes.at(-1))),fail:e=>reject(e),
    changeSession:()=>generation++,changeOrigin:()=>{origin='https://two.invalid';},unmount:()=>cleanup()};
}

test('named private save retains exact id and revision; no browse or save-as-new shortcut',async()=>{
  const h=setup();
  const buttons=h.nodes(h.render(),'Button');
  assert.equal(buttons.some(b=>['My saved drafts','Save as new draft'].includes(b.children)),false);
  const b=h.button();b.onPress();b.onPress();await flush();
  assert.equal(h.writes.length,1);
  assert.deepEqual(h.writes[0],{id:copyId,pharmacy_id:7,expected_revision:0,payload:{description:'Original copied job'}});
  h.succeed();await flush();assert.equal(h.saved.length,1);assert.equal(h.phases.at(-1),'idle');
  h.edit('Revision two');h.button().onPress();await flush();assert.equal(h.writes[1].expected_revision,1);
  h.succeed();await flush();assert.equal(h.saved[1].revision,2);
});

test('ambiguous failure retries the exact command and acknowledges newer edits separately',async()=>{
  const h=setup();h.button().onPress();await flush();h.fail(new Error('Network lost'));await flush();
  assert.equal(h.phases.at(-1),'pending');assert.equal(h.saved.length,0);
  h.edit('Newer edits');h.button().onPress();await flush();assert.deepEqual(h.writes[1],h.writes[0]);
  h.succeed();await flush();assert.equal(h.phases.at(-1),'idle');
  assert.ok(h.nodes(h.render(),'Text').some(t=>String(t.children).includes('newer edits')));
  h.button().onPress();await flush();assert.equal(h.writes[2].expected_revision,1);assert.equal(h.writes[2].payload.description,'Newer edits');
  h.succeed();await flush();
});

test('definitive revision conflict blocks writes without adopting a foreign revision',async()=>{
  const h=setup();h.button().onPress();await flush();h.fail({status:409,payload:{code:'DRAFT_CHANGED'}});await flush();
  assert.equal(h.phases.at(-1),'conflict');assert.equal(h.saved.length,0);assert.equal(h.button().disabled,true);
  h.button().onPress();await flush();assert.equal(h.writes.length,1);
});

test('failed preflight or changed session and origin suppress stale writes and acknowledgements',async()=>{
  const denied=setup();denied.deny();denied.button().onPress();await flush();assert.equal(denied.writes.length,0);assert.equal(denied.phases.at(-1),'idle');
  for(const change of ['changeSession','changeOrigin','unmount']){
    const h=setup();const b=h.button();b.onPress();await flush();h[change]();h.succeed();await flush();assert.equal(h.saved.length,0);
    b.onPress();await flush();assert.equal(h.writes.length,1);
  }
});

test('a mismatching successful response keeps the exact write unresolved',async()=>{
  const h=setup();h.button().onPress();await flush();h.succeed({...result(h.writes[0]),revision:9});await flush();
  assert.equal(h.saved.length,0);assert.equal(h.phases.at(-1),'pending');
  h.button().onPress();await flush();assert.deepEqual(h.writes[1],h.writes[0]);h.succeed();await flush();assert.equal(h.saved.length,1);
});

test('manual draft adopts only the latest verified revision already owned by the named copy',async()=>{
  const h=setup();h.props.latestFreshDraft={id:copyId,pharmacy_id:7,revision:2,payload:{description:'Prior saved copy'}};
  h.button().onPress();await flush();assert.equal(h.writes[0].expected_revision,2);h.succeed();await flush();
  const other=setup();other.props.latestFreshDraft={id:'foreign',pharmacy_id:7,revision:9,payload:{description:'Foreign'}};
  other.button().onPress();await flush();assert.equal(other.writes[0].expected_revision,0);other.succeed();await flush();
});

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
  const state=[], writes=[], saved=[], phases=[], alerts=[], restored=[], reads=[], deletions=[];
  const existing={id:'existing',pharmacy_id:7,revision:2,payload:{description:'Saved draft'}};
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
    '@/components/ui/Dialog':{Dialog:Object.assign('Dialog',{Title:'DialogTitle',ScrollArea:'DialogScrollArea',Actions:'DialogActions'})},'react-native-paper':{Button:'Button',Dialog:Object.assign('Dialog',{Title:'DialogTitle',ScrollArea:'DialogScrollArea',Actions:'DialogActions'}),Portal:'Portal',Text:'Text'},
    '@chemisttasker/shared-core':{
      capturePrivatePostingDraft:(draft,hours)=>plain(hours === undefined ? draft :
        {...draft, escalationDates:{}, automaticWidening:{everyHours:hours}}),
      privatePostingAutomaticWidening: value => [12,24,48].includes(value?.everyHours) ? value : undefined,
      postingPurchaseDraftSignature:JSON.stringify,
      getApiConfig:()=>({baseURL:origin}),
      privatePostingDrafts:{
        save:body=>{writes.push(plain(body));return new Promise((res,rej)=>{resolve=res;reject=rej;});},
        list:async()=>[existing],
        get:async id=>{reads.push(id);return existing;},
        remove:async id=>{deletions.push(id);},
      },
    },
    '@/features/parity/utils':{idempotencyKey:()=>{if(props.freshDraftId)throw Error('Must reuse exact copy id');return 'ordinary-draft';}},
    '@/utils/authSession':{getSessionGeneration:()=>generation},
  };
  vm.runInNewContext(code,{exports:component.exports,module:component,require:id=>{if(!(id in imports))throw Error('Unexpected '+id);return imports[id];}});
  const props={pharmacyId:7,freshDraftId:copyId,draft:()=>payload,disabled:false,onRestore:row=>restored.push(row),
    onFreshDraftSaved:row=>saved.push(plain(row)),onFreshWriteState:phase=>phases.push(phase),
    canSaveFresh:()=>preflight??Promise.resolve(allowed)};
  function render(){cursor=0;return component.exports.default(props);}
  function nodes(n,type){if(!n||typeof n!=='object')return [];if(Array.isArray(n))return n.flatMap(x=>nodes(x,type));return [...(n.type===type?[n.props]:[]),...nodes(n.props?.children,type)];}
  const button=()=>nodes(render(),'Button').find(b=>b.children==='Save private draft');
  return {writes,saved,phases,alerts,restored,reads,deletions,props,render,nodes,button,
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

test('explicit named and ordinary private saves retain only the interval, before or after Review',async()=>{
  for (const [freshDraftId, escalationDates] of [[copyId, {}], [copyId, {LOCUM_CASUAL:'2026-12-09T12:00:00Z'}],
    [undefined, {LOCUM_CASUAL:'2026-12-09T12:00:00Z'}]]) {
    const h=setup();
    h.props.draft=()=>({description:'Keep my edits',escalationDates});
    h.props.automaticWideningHours=12;
    if (!freshDraftId) h.props.freshDraftId=undefined;
    assert.equal(h.button().disabled,false);
    h.button().onPress();await flush();
    assert.deepEqual(h.writes[0].payload,{description:'Keep my edits',escalationDates:{},automaticWidening:{everyHours:12}});
    h.succeed();await flush();
    assert.ok(h.nodes(h.render(),'Text').some(t=>String(t.children).includes('Draft saved privately')));
  }
});

test('invalid interval keeps a new save blocked without losing visible edits',async()=>{
  const h=setup();
  h.props.automaticWideningHours=36;
  const b=h.button();
  assert.equal(b.disabled,true);
  assert.ok(h.nodes(h.render(),'Text').some(t=>String(t.children).includes('Choose a valid automatic widening interval')));
  b.onPress();await flush();
  assert.equal(h.writes.length,0);assert.equal(h.saved.length,0);
});

test('changing automatic widening during preflight requires a new save press',async()=>{
  const h=setup();let approve;
  h.hold(new Promise(resolve=>{approve=resolve;}));
  h.props.automaticWideningHours=12;
  h.button().onPress();await flush();
  assert.equal(h.phases.at(-1),'pending');
  h.props.automaticWideningHours=24;
  h.render();
  approve(true);await flush();
  assert.equal(h.writes.length,0);assert.equal(h.phases.at(-1),'idle');
  h.button().onPress();await flush();
  assert.equal(h.writes[0].payload.automaticWidening.everyHours,24);
  h.succeed();await flush();
});

test('changing the automatic interval during an ambiguous write settles the original request first',async()=>{
  const h=setup();
  h.props.automaticWideningHours=12;
  h.button().onPress();await flush();h.fail(new Error('Connection lost'));await flush();
  assert.equal(h.phases.at(-1),'pending');
  h.props.automaticWideningHours=24;
  assert.equal(h.button().disabled,false);
  h.button().onPress();await flush();assert.deepEqual(h.writes[1],h.writes[0]);
  h.succeed();await flush();
  assert.equal(h.saved[0].payload.automaticWidening.everyHours,12);assert.equal(h.phases.at(-1),'idle');
  assert.ok(h.nodes(h.render(),'Text').some(t=>String(t.children).includes('newer edits are still unsaved')));
  h.button().onPress();await flush();
  assert.equal(h.writes[2].expected_revision,1);
  assert.equal(h.writes[2].payload.automaticWidening.everyHours,24);
  h.succeed();await flush();
});

test('a response with a different relative interval cannot become the named copy receipt',async()=>{
  const h=setup();
  h.props.automaticWideningHours=12;
  h.button().onPress();await flush();
  const exact=result(h.writes[0]);
  h.succeed({...exact,payload:{...exact.payload, automaticWidening:{everyHours:24}}});await flush();
  assert.equal(h.saved.length,0);assert.equal(h.phases.at(-1),'pending');
  h.button().onPress();await flush();assert.deepEqual(h.writes[1],h.writes[0]);
  h.succeed(exact);await flush();assert.equal(h.saved.length,1);
});

test('older private draft presses and unfinished preflight respect current disabled state',async()=>{
  const old=setup(), oldPress=old.button().onPress;
  old.props.disabled=true;old.render();oldPress();await flush();
  assert.equal(old.writes.length,0);assert.equal(old.phases.length,0);
  const pending=setup();let allow;
  pending.hold(new Promise(resolve=>{allow=resolve;}));
  pending.button().onPress();await flush();
  assert.equal(pending.phases.at(-1),'pending');
  pending.props.disabled=true;pending.render();allow(true);await flush();
  assert.equal(pending.writes.length,0);assert.equal(pending.phases.at(-1),'idle');
});

test('changing disabled after an exact request was sent still allows its same-scope receipt',async()=>{
  const h=setup();
  h.button().onPress();await flush();assert.equal(h.writes.length,1);
  h.props.disabled=true;h.render();h.succeed();await flush();
  assert.equal(h.saved.length,1);assert.equal(h.phases.at(-1),'idle');
});

test('an older save press uses the latest preflight rather than an older allow decision',async()=>{
  const h=setup(), oldPress=h.button().onPress;
  h.props.canSaveFresh=async()=>false;h.render();oldPress();await flush();
  assert.equal(h.writes.length,0);assert.equal(h.phases.at(-1),'idle');
});


test('a pending ordinary save keeps its selected draft through stale load and delete callbacks',async()=>{
  const h=setup();h.props.freshDraftId=undefined;
  const control=label=>h.nodes(h.render(),'Button').find(b=>b.children===label);
  control('My saved drafts').onPress();await flush();
  control('Load draft').onPress();await flush();
  h.alerts.at(-1)[2][1].onPress();await flush();
  const heldLoad=control('Load draft').onPress;
  control('Delete draft').onPress();
  const heldDelete=h.alerts.at(-1)[2][1].onPress;

  h.button().onPress();await flush();h.fail(new Error('Connection lost'));await flush();
  control('My saved drafts').onPress();await flush();
  assert.equal(control('Load draft').disabled,true);
  assert.equal(control('Delete draft').disabled,true);
  heldLoad();heldDelete();await flush();
  assert.deepEqual(h.reads,['existing']);
  assert.deepEqual(h.deletions,[]);
  assert.equal(h.restored.length,1);

  h.edit('Newer input');
  h.button().onPress();await flush();
  assert.deepEqual(h.writes[1],h.writes[0]);
  h.succeed();await flush();
  assert.equal(control('Load draft').disabled,false);
  assert.equal(control('Delete draft').disabled,false);
  h.button().onPress();await flush();
  assert.equal(h.writes[2].expected_revision,3);
  h.fail({status:409,payload:{code:'DRAFT_CHANGED'}});await flush();
  assert.equal(control('Load draft').disabled,false);
});

test('ordinary draft with an unverified save cannot replace its pending draft id',async()=>{
  const h=setup();h.props.freshDraftId=undefined;
  const saveNew=()=>h.nodes(h.render(),'Button').find(b=>b.children==='Save as new draft');
  const staleNew=saveNew();assert.equal(staleNew.disabled,false);
  h.button().onPress();await flush();h.fail(new Error('Connection lost'));await flush();
  h.edit('Newer edits');assert.equal(saveNew().disabled,true);
  staleNew.onPress();await flush();assert.equal(h.writes.length,1);
  h.button().onPress();await flush();assert.deepEqual(h.writes[1],h.writes[0]);
  h.succeed();await flush();assert.equal(saveNew().disabled,false);
});


test('ordinary restored identity is shared with the parent and saves the original revision', async()=>{
  const h=setup();
  h.props.freshDraftId=undefined;
  h.props.selectedDraftRef={current:{id:copyId,pharmacy_id:7,revision:5,payload:{}}};
  h.button().onPress(); await flush();
  assert.equal(h.writes[0].id,copyId);
  assert.equal(h.writes[0].expected_revision,5);
  h.succeed(); await flush();
  assert.equal(h.props.selectedDraftRef.current.revision,6);
});

test('an interrupted ordinary save retries its exact command after remount', async()=>{
  const original=setup(); original.props.freshDraftId=undefined;
  original.props.selectedDraftRef={current:{id:copyId,pharmacy_id:7,revision:2,payload:{}}};
  original.props.pendingWriteRef={current:null};
  original.button().onPress(); await flush(); original.fail(Error('Connection lost')); await flush();
  const command=plain(original.props.pendingWriteRef.current);
  original.unmount();
  const next=setup(); next.props.freshDraftId=undefined;
  next.props.selectedDraftRef=original.props.selectedDraftRef;
  next.props.pendingWriteRef={current:command};
  next.edit('Newer edits');
  assert.equal(next.nodes(next.render(),'Button').find(row=>row.children==='Save as new draft').disabled,true);
  next.button().onPress(); await flush();
  assert.deepEqual(next.writes[0],command);
  next.succeed(); await flush();
  assert.equal(next.props.selectedDraftRef.current.revision,3);
  assert.equal(next.props.pendingWriteRef.current,null);
});

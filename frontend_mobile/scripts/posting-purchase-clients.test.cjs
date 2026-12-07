const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {load,jsx,createHookScheduler,deferred}=require('./m4-notification-harness.cjs');
const names=value=>Object.fromEntries(value.split(' ').map(name=>[name,name]));
const words=value=>typeof value==='string'||typeof value==='number'?String(value):Array.isArray(value)?value.map(words).join(' '):words(value?.props?.children||'');
const text=tree=>tree.map(words).join(' ');
const apiModule=load('../shared-core/src/domains/billing/postingPurchases.ts',{'../../transport/application':{fetchApi:async()=>{throw Error('No real network in this test');}}});
const draftsModule=load('../shared-core/src/domains/shifts/privateDrafts.ts',{'../../transport/operational':{operationalRequest:async()=>{throw Error('No real network in this test');}}});
const storeModule=load('../shared-core/src/domains/billing/postingPurchaseRecovery.ts',{'./postingPurchases':apiModule});
const commandModule=load('../shared-core/src/domains/billing/postingPurchaseController.ts',{
  '../shifts/privateDrafts':draftsModule,'./postingPurchases':apiModule,
});
const presentation=load('../shared-core/src/domains/billing/postingPurchasePresentation.ts',{
  '../../constants/roles':load('../shared-core/src/constants/roles.ts',{}),
  '../shifts/audience':load('../shared-core/src/domains/shifts/audience.ts',{}),
});
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const policy={version:'synthetic-v1',amount_cents:12345,currency:'aud',charging_unit:'One synthetic posting',entitlement:{postings:1},
  later_fee_terms:'Synthetic later terms',publication_terms:'Synthetic publication terms',refund_resolution_terms:'Synthetic refund terms',
  lifecycle_terms:'Synthetic lifecycle terms',subscriber_trial_terms:'Synthetic subscriber terms'};
const payload=Object.freeze({pharmacy:7,employment_type:'FULL_TIME',role_needed:'PHARMACIST',visibility:'PLATFORM',description:'Retained immutable posting'});
const receipt=(overrides={})=>({id:id(2),pharmacy_id:7,draft_id:id(1),draft_revision:1,payload_hash:'a'.repeat(64),
  billing_account:{billing_scope:'owner',owner_id:9,organization_id:null},policy,policy_hash:'b'.repeat(64),amount_cents:12345,currency:'aud',
  payment_state:'unpaid',publication_state:'pending',shift_id:null,reconciliation_reason:null,
  attempt:{id:id(3),state:'prepared',expires_at:null},posting_payload:payload,...overrides});

function harness(platform,options={}) {
  const engine=createHookScheduler(),data=new Map(),events=[],opened=[];
  const env={userId:9,pharmacyId:7,generation:1,applicable:true,enabled:true,params:{},formSignature:commandModule.postingPurchaseDraftSignature(payload),...options.env};
  const windowEvents=new Map(),appEvents=new Map();
  const storage={getItem:async key=>data.get(key)??null,setItem:async(key,value)=>{data.set(key,value);},removeItem:async key=>{data.delete(key);}};
  const api={capability:async()=>({enabled:true}),eligibility:async()=>({pharmacy_id:7,enabled:true,purchase_required:true,reason:'external_advertising'}),recoverPublication:async()=>receipt(),prepareRefund:async()=>receipt(),submitRefund:async()=>receipt(),list:async()=>({results:[],next_before:null}),quote:async()=>{},create:async()=>{},
    request:async()=>receipt(),get:async value=>{events.push(['get',value,env.userId]);return options.get?options.get(value,env):receipt();},
    resume:async(...args)=>{events.push(['resume',...args,env.userId]);return options.resume?options.resume(args,env):receipt({attempt:{id:id(3),state:'open',expires_at:null,checkout_url:'https://checkout.stripe.com/c/synthetic'}});},
    expire:async()=>{},replace:async()=>{},...options.api};
  const globals={window:{localStorage:{getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)},
      location:{assign:url=>opened.push(url)},addEventListener:(name,fn)=>windowEvents.set(name,fn),removeEventListener:name=>windowEvents.delete(name)},
    document:{visibilityState:'visible',addEventListener:(name,fn)=>windowEvents.set(name,fn),removeEventListener:name=>windowEvents.delete(name)},
    navigator:{locks:{request:async(_key,run)=>run()}},crypto:{randomUUID}};
  // Browser storage closes over its runtime globals, so instantiate this actual
  // module in the same synthetic platform environment as the actual hook.
  const stores=platform==='web'?load('../shared-core/src/domains/billing/postingPurchaseRecovery.ts',{'./postingPurchases':apiModule},globals):storeModule;
  const shared={...apiModule,...draftsModule,...stores,...commandModule,...presentation,postingPurchases:api,
    getApiConfig:()=>({baseURL:'https://synthetic.invalid/api/v1',getSessionGeneration:()=>env.generation})};
  const common={react:engine.react,'react/jsx-runtime':{jsx,jsxs:jsx},'@chemisttasker/shared-core':shared};
  const hook=load(platform==='web'?'../frontend_web/shared/postShift/usePostingPurchase.ts':'roles/shared/shifts/usePostingPurchase.ts',{
    ...common,'@react-native-async-storage/async-storage':{__esModule:true,default:storage},
    'react-native':{AppState:{currentState:'active',addEventListener:(name,fn)=>{appEvents.set(name,fn);return {remove:()=>appEvents.delete(name)};}},Linking:{openURL:async url=>opened.push(url)}},
    'expo-router':{useFocusEffect:engine.useFocusEffect},'@/features/parity/utils':{idempotencyKey:randomUUID},
  },globals).usePostingPurchase;
  const Panel=load(platform==='web'?'../frontend_web/shared/postShift/PostingPurchasePanel.tsx':'roles/shared/shifts/PostingPurchasePanel.tsx',{
    ...common,'@mui/material':names('Alert Box Button Checkbox FormControlLabel Paper Stack TextField Typography'),
    'react-native':{View:'View',Alert:{alert(){}}},'react-native-paper':{...names('Button HelperText Surface Text TextInput'),Checkbox:{Item:'Checkbox.Item'}},
  },globals).default;
  let current;
  function Page(){
    current=hook({userId:env.userId,pharmacyId:env.pharmacyId,surface:'owner',enabled:env.enabled,applicable:env.applicable,
      params:env.params,search:new URLSearchParams(env.params).toString(),scopeKey:`owner:${env.pharmacyId}:${env.userId}`,
      formSignature:env.formSignature,freshCopyDraftId:env.freshCopyDraftId,onDraftSaved(){}});
    return jsx(Panel,{controller:current.controller,view:current.view,formSignature:env.formSignature,
      freshDraft:!!env.freshCopyDraftId,onReview(){},onAnother(){}});
  }
  const settle=async()=>{let tree=await engine.settle(Page);if(platform==='native'){engine.focus();tree=await engine.settle(Page);}return tree;};
  const blur=()=>platform==='web'?windowEvents.get('blur')?.():engine.blur();
  const focus=()=>platform==='web'?windowEvents.get('focus')?.():engine.focus();
  const click=node=>(node.props.onClick||node.props.onPress)();
  const button=(tree,label)=>{const row=tree.find(row=>row.type==='Button'&&words(row.props.children)===label);assert.ok(row,`Missing ${label}`);return row;};
  return {engine,env,data,events,opened,api,Page,settle,blur,focus,click,button,get current(){return current;}};
}

test('fresh native purchase scope neither hydrates nor offers discovery of an earlier draft purchase', async () => {
  const h=harness('native',{env:{freshCopyDraftId:id(4)}});
  const key=storeModule.postingPurchaseStorageScope({ environment:'https://synthetic.invalid/api/v1',
    userId:9,pharmacyId:7,platform:'mobile',surface:'owner' });
  const retained=JSON.stringify({version:1,scope:key,purchaseId:id(2),pending:null,draftWrite:null,savedDraft:null});
  h.data.set(key,retained);
  const tree=await h.settle();
  assert.match(text(tree), /return to Shift Centre/);
  assert.ok(!tree.some(node=>node.type==='Button'&&words(node.props.children)==='My saved purchases'));
  assert.equal(h.current.view.purchase,null);
  assert.equal(h.events.length,0);
  assert.equal(h.data.get(key),retained);
  h.engine.unmount();
});

for(const platform of ['web','native']) {
  test(`actual ${platform} unavailable purchase check exposes a read-only recovery action`,async()=>{
    let available=false, checks=0;
    const writes=[];
    const h=harness(platform,{api:{
      capability:async()=>{checks++;if(!available)throw Error('Synthetic offline');return {enabled:true};},
      create:async()=>{writes.push('create');}, quote:async()=>{writes.push('quote');}, resume:async()=>{writes.push('resume');},
    }});
    let tree=await h.settle();
    const retry=h.button(tree,'Retry availability check');
    assert.equal(retry.props.disabled,false);
    const before=checks;
    available=true;h.click(retry);tree=await h.settle();
    assert.equal(checks,before+1);
    assert.equal(h.button(tree,'Review posting price and terms').props.disabled,false);
    assert.equal(h.current.view.purchase,null);
    assert.deepEqual(writes,[]);assert.deepEqual(h.opened,[]);
    h.engine.unmount();
  });
  test(`actual ${platform} retained details display labels without rewriting the purchase snapshot`,async()=>{
    const h=harness(platform,{env:{applicable:false,params:{posting_purchase_id:id(2),pharmacy_id:'7'}}});
    let tree=await h.settle();
    if(platform==='native'){h.click(h.button(tree,'Review retained posting details'));tree=await h.settle();}
    const rendered=text(tree);for(const label of ['Full-time','Pharmacist','ChemistTasker'])assert.ok(rendered.includes(label));
    for(const code of ['FULL_TIME','PHARMACIST','PLATFORM'])assert.ok(!rendered.includes(code));
    assert.deepEqual(JSON.parse(JSON.stringify(h.current.view.purchase.posting_payload)),payload);
    assert.equal(h.opened.length,0);h.engine.unmount();
  });
  test(`actual ${platform} return locator loads immutable purchase without trusting the return outcome`,async()=>{
    const h=harness(platform,{env:{applicable:false,params:{posting_purchase_id:id(2),pharmacy_id:'7',posting_checkout:'returned'}}});
    const tree=await h.settle();assert.ok(text(tree).includes('Payment has not been confirmed'));
    assert.ok(text(tree).includes('$123.45 AUD'));assert.equal(h.events.filter(row=>row[0]==='resume').length,0);assert.equal(h.opened.length,0);
    assert.equal(h.current.view.purchase.posting_payload.description,'Retained immutable posting');h.engine.unmount();
  });
  test(`actual ${platform} payment open orders current GET then resume and clears the cached URL`,async()=>{
    const h=harness(platform);await h.settle();await h.current.controller.select(id(2));let tree=await h.settle();h.events.length=0;
    h.click(h.button(tree,'Open secure payment'));tree=await h.settle();
    assert.deepEqual(h.events.map(row=>row[0]),['get','resume']);assert.equal(h.opened.length,1);
    assert.equal(h.current.view.purchase.attempt.checkout_url,undefined);
    assert.equal(h.opened[0], 'https://checkout.stripe.com/c/synthetic');
    assert.ok(!JSON.stringify([...h.data]).includes(h.opened[0]));
    h.engine.unmount();
  });
  test(`actual ${platform} a retained old-account button cannot dispatch under a new account`,async()=>{
    const h=harness(platform);await h.settle();await h.current.controller.select(id(2));let tree=await h.settle();
    const old=h.button(tree,'Open secure payment');h.env.userId=10;h.env.generation++;await h.settle();h.events.length=0;h.click(old);await h.settle();
    assert.equal(h.events.length,0);assert.equal(h.opened.length,0);h.engine.unmount();
  });
  test(`actual ${platform} focus loss discards a late provider response and clears trusted contents`,async()=>{
    const pending=deferred();const h=harness(platform,{resume:()=>pending.promise});await h.settle();await h.current.controller.select(id(2));let tree=await h.settle();
    h.click(h.button(tree,'Open secure payment'));await h.engine.settle(h.Page);assert.equal(h.events.at(-1)[0],'resume');h.blur();
    pending.resolve(receipt({attempt:{id:id(3),state:'open',expires_at:null,checkout_url:'https://checkout.stripe.com/c/synthetic'}}));await h.engine.settle(h.Page);
    assert.equal(h.opened.length,0);assert.equal(h.current.view.purchase,null);h.engine.unmount();
  });
  test(`actual ${platform} permission loss removes private purchase text and blocks further payment`,async()=>{
    let denied=false;const h=harness(platform,{get:async()=>{if(denied)throw {status:403};return receipt();}});
    await h.settle();await h.current.controller.select(id(2));let tree=await h.settle();denied=true;h.click(h.button(tree,'Open secure payment'));tree=await h.settle();
    assert.equal(h.current.view.purchase,null);assert.ok(!text(tree).includes('Synthetic refund terms'));assert.equal(h.opened.length,0);h.engine.unmount();
  });
  test(`actual ${platform} a changed pharmacy immediately drops the previous retained snapshot`,async()=>{
    const h=harness(platform);await h.settle();await h.current.controller.select(id(2));await h.settle();h.env.pharmacyId=8;
    const tree=await h.settle();assert.equal(h.current.view.purchase,null);assert.ok(!text(tree).includes('Synthetic refund terms'));h.engine.unmount();
  });
  test(`actual ${platform} replacement requires live explicit consent even for a retained enabled handler`,async()=>{
    const calls=[];
    const h=harness(platform,{get:async()=>receipt({attempt:{id:id(3),state:'expired',expires_at:null}}),
      api:{replace:async(...args)=>{calls.push(args);return receipt({attempt:{id:id(4),state:'prepared',expires_at:null}});}}});
    await h.settle();await h.current.controller.select(id(2));let tree=await h.settle();let button=h.button(tree,'Start another payment attempt');
    assert.equal(button.props.disabled,true);h.click(button);await h.settle();assert.equal(calls.length,0);
    const choose=(tree,checked)=>platform==='web'?tree.find(row=>row.type==='FormControlLabel').props.control.props.onChange({target:{checked}})
      :tree.find(row=>row.type==='Checkbox.Item').props.onPress();
    choose(tree,true);tree=await h.settle();button=h.button(tree,'Start another payment attempt');assert.equal(button.props.disabled,false);
    choose(tree,false);h.click(button);await h.settle();assert.equal(calls.length,0,'old checked handler must not reuse withdrawn consent');h.engine.unmount();
  });
}

const assert=require('node:assert/strict');
const {test}=require('node:test');
const {load,jsx,createHookScheduler,deferred}=require('./m4-notification-harness.cjs');
const plain=value=>JSON.parse(JSON.stringify(value));
const text=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(' '):node&&typeof node==='object'?text(node.props?.children):'';
const application=(id=31,pharmacy=7)=>({id,pharmacy,category:'LOCUM_CASUAL',role:'PHARMACIST',status:'PENDING',
  firstName:`Applicant ${id}`,lastName:'Test',email:`worker${id}@example.test`,mobileNumber:'0400000000'});

function harness(kind='panel'){
  const hooks=createHookScheduler(),calls={list:[],reject:[],review:[],approve:[],preview:[],notifications:[],updated:[],approved:0};
  const state={user:{id:10,role:'OWNER',memberships:[],admin_assignments:[]},session:0,pharmacy:'7',category:'LOCUM_CASUAL',
    visible:true,application:application(),rows:[application()],
    list:async()=>state.rows,reject:async()=>({}),review:async id=>application(id,Number(state.pharmacy)),approve:async()=>({}),preview:async()=>({rateWeekday:'35',rateSaturday:'45',rateSunday:'50',ratePublicHoliday:'70'})};
  const paper=Object.fromEntries(['Button','Chip','Text','TextInput','Divider','Portal'].map(name=>[name,name]));
  for(const [name,parts] of [['Card',['Content']],['Dialog',['Title','ScrollArea','Actions']],['Menu',['Item']],['Checkbox',['Item']],['RadioButton',['Group','Item']]])paper[name]=Object.assign(new String(name),Object.fromEntries(parts.map(part=>[part,`${name}.${part}`])));
  const common={react:hooks.react,'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-native':{View:'View',ScrollView:'ScrollView',StyleSheet:{create:value=>value}},'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog },
    '@/components/ui/BrandActivityIndicator':{BrandActivityIndicator:'Loading'},
    '@/constants/tokens': require('./tokens-fixture.cjs'),'@/context/AuthContext':{useAuth:()=>({user:state.user})},'@/utils/authSession':{getSessionGeneration:()=>state.session},
    './types':{surfaceTokens:{primary:'purple',error:'red',bgDark:'white',textMuted:'gray'}},
    '@chemisttasker/shared-core':{
      fetchMembershipApplicationsService:async params=>{calls.list.push(plain(params));return state.list(params);},
      rejectMembershipApplicationService:async id=>{calls.reject.push(id);return state.reject(id);},
      reviewMembershipApplicationService:async(id,body)=>{calls.review.push([id,plain(body)]);return state.review(id,body);},
      approveMembershipApplicationService:async(id,body)=>{calls.approve.push([id,plain(body)]);return state.approve(id,body);},
      previewMembershipApplicationAwardService:async(id,body)=>{calls.preview.push([id,plain(body)]);return state.preview(id,body);},
    }};
  const dialog=load('roles/shared/pharmacies/MembershipApplicationReviewDialog.tsx',common);
  const panel=load('roles/shared/pharmacies/MembershipApplicationsPanel.tsx',{...common,'./MembershipApplicationReviewDialog':dialog});
  const allowed=['FULL_TIME','PART_TIME','CASUAL'];
  const callbacks={onNotification:(...args)=>calls.notifications.push(args),onApproved:()=>calls.approved++,
    onUpdated:updated=>{calls.updated.push(updated);state.application=updated;},onDismiss:()=>{state.visible=false;}};
  const Page=()=>kind==='panel'?jsx(panel.default,{pharmacyId:state.pharmacy,category:state.category,onNotification:callbacks.onNotification,onApproved:callbacks.onApproved})
    :jsx(dialog.default,{visible:state.visible,application:state.application,allowedEmploymentTypes:allowed,defaultEmploymentType:'CASUAL',...callbacks});
  const settle=()=>hooks.settle(Page);
  const button=(tree,label)=>{const row=tree.find(node=>node.type==='Button'&&text(node)===label);assert.ok(row,label);return row;};
  return{state,calls,hooks,Page,settle,button};
}

test('application lists and open reviews are cleared immediately on pharmacy switch and stale reads cannot repopulate them',async()=>{
  const h=harness(),pending=deferred();let first=true;h.state.list=()=>first?(first=false,pending.promise):Promise.resolve([application(42,8)]);
  await h.settle();h.state.pharmacy='8';let tree=await h.settle();assert.match(text(tree),/Applicant 42/);
  pending.resolve([application(31,7)]);tree=await h.settle();assert.doesNotMatch(text(tree),/Applicant 31/);
  h.button(tree,'Review').props.onPress();tree=await h.settle();assert.ok(tree.some(row=>row.type==='TextInput'&&row.props.value==='worker42@example.test'));
  h.state.pharmacy='9';h.state.rows=[];h.state.list=async()=>[];tree=h.hooks.render(h.Page);
  assert.equal(tree.some(row=>row.type==='TextInput'),false);await h.settle();h.hooks.unmount();
});

test('retained pharmacy handlers and late rejection completions cannot act in a new pharmacy',async()=>{
  const h=harness(),pending=deferred();h.state.reject=()=>pending.promise;
  let tree=await h.settle();const reject=h.button(tree,'Reject'),review=h.button(tree,'Review');
  reject.props.onPress();reject.props.onPress();assert.deepEqual(h.calls.reject,['31']);
  h.state.pharmacy='8';h.state.rows=[application(42,8)];tree=await h.settle();const reads=h.calls.list.length;
  reject.props.onPress();review.props.onPress();pending.resolve({});tree=await h.settle();
  assert.deepEqual(h.calls.reject,['31']);assert.equal(h.calls.list.length,reads);assert.equal(h.calls.notifications.length,0);
  assert.match(text(tree),/Applicant 42/);assert.equal(tree.some(row=>row.type==='TextInput'),false);h.hooks.unmount();
});

test('application read failure has an explicit retry and late account errors never notify the replacement account',async()=>{
  const h=harness();h.state.list=async()=>{throw Error('Application service unavailable');};
  let tree=await h.settle();assert.match(text(tree),/Application service unavailable/);
  h.state.list=async()=>[application()];h.button(tree,'Retry applications').props.onPress();tree=await h.settle();assert.match(text(tree),/Applicant 31/);
  const pending=deferred();h.state.pharmacy='8';h.state.list=()=>pending.promise;await h.settle();
  h.state.user={id:11,role:'OWNER'};h.state.session++;h.state.list=async()=>[];await h.settle();const notices=h.calls.notifications.length;
  pending.reject(Error('Previous account private error'));tree=await h.settle();assert.doesNotMatch(text(tree),/Previous account private error/);assert.equal(h.calls.notifications.length,notices);h.hooks.unmount();
});

test('normal favourite approval uses the existing review and approval APIs once with the selected application',async()=>{
  const h=harness('dialog');let tree=await h.settle();const approve=h.button(tree,'Approve & send');assert.equal(approve.props.disabled,false);
  approve.props.onPress();approve.props.onPress();tree=await h.settle();
  assert.equal(h.calls.review.length,1);assert.deepEqual(h.calls.approve,[[31,{employment_type:'LOCUM'}]]);assert.equal(h.calls.approved,1);
  assert.equal(h.state.visible,false);assert.equal(h.calls.notifications.at(-1)[1],'success');h.hooks.unmount();
});

for(const change of ['account','session','pharmacy','application','close','authority'])test(`pending review cannot proceed to approval after ${change} changes`,async()=>{
  const h=harness('dialog'),pending=deferred();h.state.review=()=>pending.promise;let tree=await h.settle();
  const approve=h.button(tree,'Approve & send');approve.props.onPress();await h.settle();assert.equal(h.calls.review.length,1);
  if(change==='account')h.state.user={id:11,role:'OWNER'};
  if(change==='session')h.state.session++;
  if(change==='pharmacy')h.state.application=application(31,8);
  if(change==='application')h.state.application=application(42,7);
  if(change==='close')h.state.visible=false;
  if(change==='authority')h.state.user={...h.state.user,admin_assignments:[{pharmacy_id:8}]};
  // Render synchronously before passive cleanups, then replay the retained native action.
  h.hooks.render(h.Page);approve.props.onPress();pending.resolve(application());tree=await h.settle();
  assert.equal(h.calls.review.length,1);assert.equal(h.calls.approve.length,0);assert.equal(h.calls.notifications.length,0);assert.equal(h.calls.updated.length,0);assert.equal(h.calls.approved,0);h.hooks.unmount();
});

test('a mismatched server review identity cannot approve a different pharmacy application',async()=>{
  const h=harness('dialog');h.state.review=async()=>application(31,8);let tree=await h.settle();h.button(tree,'Approve & send').props.onPress();await h.settle();
  assert.equal(h.calls.approve.length,0);assert.equal(h.calls.updated.length,0);assert.match(h.calls.notifications.at(-1)[0],/response changed/);h.hooks.unmount();
});

test('failed review preserves the edited form and supports retry without duplicate saves',async()=>{
  const h=harness('dialog');h.state.review=async()=>{throw Error('Connection interrupted');};let tree=await h.settle();
  tree.find(row=>row.type==='TextInput'&&row.props.label==='First name').props.onChangeText('Edited applicant');tree=await h.settle();
  const save=h.button(tree,'Save review');save.props.onPress();save.props.onPress();tree=await h.settle();
  assert.equal(h.calls.review.length,1);assert.match(h.calls.notifications.at(-1)[0],/Connection interrupted/);assert.ok(tree.some(row=>row.type==='TextInput'&&row.props.value==='Edited applicant'));
  h.state.review=async()=>({...application(),firstName:'Edited applicant'});h.button(tree,'Save review').props.onPress();await h.settle();
  assert.equal(h.calls.review.length,2);assert.equal(h.calls.review[1][1].first_name,'Edited applicant');assert.equal(h.calls.approve.length,0);h.hooks.unmount();
});

test('changing payroll classification clears its previous award preview until the current preview resolves',async()=>{
  const h=harness('dialog');h.state.application={...application(),category:'FULL_PART_TIME',jobTitle:'Pharmacist',pharmacistAwardLevel:'PHARMACIST',payrollEnabled:true,
    paymentProfileStatus:{paymentPreference:'TFN',payrollReady:true,accountLinked:true,onboardingComplete:true}};
  let tree=await h.settle();assert.equal(h.button(tree,'Approve & send').props.disabled,false);
  const pending=deferred();h.state.preview=()=>pending.promise;
  tree.find(row=>row.type==='Menu.Item'&&row.props.title==='Experienced Pharmacist').props.onPress();tree=h.hooks.render(h.Page);
  assert.equal(h.button(tree,'Approve & send').props.disabled,true);assert.doesNotMatch(text(tree),/Award floor/);
  h.button(tree,'Approve & send').props.onPress();assert.equal(h.calls.review.length,0);
  tree=await h.settle();
  assert.equal(h.button(tree,'Approve & send').props.disabled,true);assert.doesNotMatch(text(tree),/Award floor/);
  pending.resolve({rateWeekday:'40',rateSaturday:'50',rateSunday:'60',ratePublicHoliday:'80'});tree=await h.settle();
  assert.equal(h.button(tree,'Approve & send').props.disabled,false);assert.match(text(tree),/Award floor/);assert.equal(h.calls.approve.length,0);h.hooks.unmount();
});

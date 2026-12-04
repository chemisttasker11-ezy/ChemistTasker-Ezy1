import test from 'node:test';
import assert from 'node:assert/strict';
import { world, postScreen, deferred } from './submissionReplay.test-support.mjs';

const history = {copyFromShiftId:'81',pharmacyId:'7'};
const site = {id:7,name:'History Pharmacy',allowed_escalation_levels:['FULL_PART_TIME','LOCUM_CASUAL'],
  default_rate_type:'FIXED',rate_weekday:'72'};
const seed = {
  pharmacyId:7,
  job:{roleNeeded:'PHARMACIST',employmentType:'LOCUM',description:'Historical dispensing context',workloadTags:[],
    supportOnShift:[],mustHave:[],niceToHave:[],singleUserOnly:true,flexibleTiming:true},
  clockWindows:[{startTime:'08:00',endTime:'16:00'}],
  // Extra values stand in for any caller bug; only the typed safe allowlist is consumed.
  settings:{pay:{rateWeekday:'99'},audience:{visibility:'PLATFORM'},automaticEscalation:{everyHours:12}},
  slots:[{date:'2025-01-01'}],dedicatedUserId:123,
};
const setup = overrides => {
  const w = world();
  Object.assign(w.env,{params:history,pharmacies:[site],historySeed:seed},overrides);
  w.data.set('unrelated-private-draft',JSON.stringify({description:'preserved'}));
  return w;
};
const newSlot = {date:'2026-12-02',startTime:'11:00',endTime:'18:00',isRecurring:false};

test('history creates a fresh editable draft, not a named pattern or a replay of old booking terms',async()=>{
  const w=setup({lost:false});
  const stored=[...w.data];
  const screen=await postScreen(w);
  const {historyDraft,historyCurrent,namedPattern,postingDraft,canUsePatterns}=screen.current;
  assert.ok(historyCurrent);
  assert.equal(historyDraft.seed.clockWindows[0].startTime,'08:00');
  assert.match(historyDraft.draftId,/^[0-9a-f-]{36}$/);
  assert.equal(w.env.lastFreshDraft,historyDraft.draftId);
  assert.equal(namedPattern,null);
  assert.equal(canUsePatterns,false);
  assert.deepEqual(w.env.historyReads,[{source:81,site:7}]);
  const draft=postingDraft();
  assert.equal(draft.description,seed.job.description);
  assert.equal(draft.singleUserOnly,true);
  assert.equal(draft.flexibleTiming,true);
  assert.equal(draft.slots.length,0);
  assert.equal(draft.expandedSlots.length,0);
  assert.equal(draft.rateWeekday,'');
  assert.equal(draft.visibility,'');
  assert.equal(draft.dedicatedUserId,null);
  assert.equal(draft.notifyPharmacyStaff,false);
  assert.equal(draft.notifyFavoriteStaff,false);
  assert.ok(Object.values(draft.escalationDates).every(value=>!value));
  assert.deepEqual([...w.data],stored);
  await screen.current.handleSubmit();
  assert.equal(w.calls.length,0);
  screen.current.setSlots([newSlot]);screen.current.setActiveStep('review');
  screen.render(); await screen.settle();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length,0,'new audience must be explicitly selected');
  screen.current.setInitialAudience('FULL_PART_TIME');screen.current.setRateWeekday('68');
  screen.render();await screen.settle();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length,1);
  assert.equal(w.calls[0].key,historyDraft.draftId);
  assert.equal(w.calls[0].payload.slots[0].date,newSlot.date);
  assert.equal(w.calls[0].payload.visibility,'FULL_PART_TIME');
});

test('invalid links, different scopes and an unavailable exact pharmacy never seed or publish',async()=>{
  for(const overrides of [
    {params:{...history,edit:'4'}},
    {params:{...history,copyFromShiftId:['81','82']}},
    {params:{...history,posting_purchase_id:'kept'}},
    {surface:{persona:'admin',scopedPharmacyId:8}},
    {surface:{canManageShifts:false}},
    {surface:{persona:'organization',scopedPharmacyId:null},manageSites:[8]},
    {pharmacies:[{...site,id:8}]},
  ]){
    const w=setup(overrides);
    const screen=await postScreen(w);
    assert.ok(screen.current.historyFailure,JSON.stringify(overrides));
    assert.equal(screen.current.historyDraft,null);
    assert.equal(w.env.historyReads,undefined);
    await screen.current.handleSubmit();
    assert.equal(w.calls.length,0);
  }
});

test('foreign pending actions, edits and scope changes cannot be overwritten by a delayed copy',async()=>{
  for(const cause of ['purchase','session','active draft','existing intent']){
    const w=setup({historyGate:deferred(),historyReadStarted:deferred()});
    if(cause==='active draft') w.env.params={};
    const screen=await postScreen(w,{fill:cause==='active draft'});
    const before=[...w.data];
    if(cause==='active draft'){
      screen.current.markTouched();
      w.env.params=history;
      screen.render();await screen.settle();
      assert.match(screen.current.historyFailure.text,/existing draft/);
      assert.equal(screen.current.postingDraft().description,'Original');
      assert.equal(w.env.historyReads,undefined);
    } else {
      await w.env.historyReadStarted.promise;
      if(cause==='purchase')w.env.retainedPurchase={purchaseId:'unresolved'};
      if(cause==='session')w.env.session=2;
      if(cause==='existing intent')w.data.set('shift.create:v1:["","1"]',JSON.stringify({
        version:1,key:'d3fe18d9-51ee-4733-b369-e4b0154ced52',createdAt:'2026-11-13T00:00:00Z',exactPayload:{description:'Keep earlier work'},
      }));
      screen.render();w.env.historyGate.resolve();await screen.settle();screen.render();
      assert.ok(screen.current.historyFailure,cause);
    }
    assert.equal(screen.current.historyDraft,null);
    assert.equal(w.calls.length,0);
    assert.equal(w.data.get('unrelated-private-draft'),before[0][1]);
    if(cause==='existing intent')assert.match(w.data.get('shift.create:v1:["","1"]'),/Keep earlier work/);
  }
});

test('FT/PT history starts with no pay or purchase, and only explicit Review creates a fresh quote',async()=>{
  const w=setup({purchaseCapability:true,historySeed:{...seed,job:{...seed.job,employmentType:'FULL_TIME'}}});
  const screen=await postScreen(w);
  assert.ok(screen.current.historyCurrent);
  assert.equal(screen.current.postingDraft().minHourly,'');
  assert.equal(screen.current.postingDraft().maxHourly,'');
  assert.equal(screen.current.postingDraft().visibility,'');
  await screen.current.reviewPurchase();
  assert.equal(w.env.purchaseReviews,undefined);
  screen.current.setInitialAudience('FULL_PART_TIME');
  screen.current.setMinHourly('55');screen.current.setMaxHourly('65');screen.current.setActiveStep('review');
  screen.render();await screen.settle();
  await screen.current.reviewPurchase();
  assert.equal(w.env.purchaseReviews.length,1);
  assert.equal(w.env.purchaseReviews[0][1].min_hourly_rate,'55');
  assert.equal(w.env.purchaseReviews[0][3],null);
  assert.equal(w.env.lastFreshDraft,screen.current.historyDraft.draftId);
  assert.equal(w.calls.length,0);
});

test('held history actions do not write after a same-account session change or leaving the screen',async()=>{
  for(const stale of ['session','unmount']){
    const w=setup({purchaseCapability:true,historySeed:{...seed,job:{...seed.job,employmentType:'FULL_TIME'}}});
    const screen=await postScreen(w);
    screen.current.setInitialAudience('FULL_PART_TIME');
    screen.current.setMinHourly('55');screen.current.setMaxHourly('65');screen.current.setActiveStep('review');
    screen.render();await screen.settle();
    const {handleSubmit,reviewPurchase,handleSaveDescriptionTemplate,handleSavePharmacyRateDefaults}=screen.current;
    const records=[...w.data];
    if(stale==='session') w.env.session=8;
    else screen.unmount();
    await reviewPurchase();
    await handleSubmit();
    await handleSaveDescriptionTemplate();
    await handleSavePharmacyRateDefaults();
    assert.equal(w.env.purchaseReviews,undefined);
    assert.equal(w.env.templateWrites,undefined);
    assert.equal(w.env.pharmacyWrites,undefined);
    assert.equal(w.calls.length,0);
    assert.deepEqual([...w.data],records);
  }
});

test('exact site permission is rechecked while loading and after the owner reviews a draft',async()=>{
  for(const phase of ['during seed','after review']){
    const w=setup({surface:{persona:'organization',scopedPharmacyId:null},manageSites:[7,8],
      ...(phase==='during seed' ? {historyGate:deferred(),historyReadStarted:deferred()} : {})});
    const screen=await postScreen(w);
    if(phase==='during seed') await w.env.historyReadStarted.promise;
    else {
      assert.ok(screen.current.historyCurrent);
      screen.current.setSlots([newSlot]);screen.current.setActiveStep('review');screen.current.setInitialAudience('FULL_PART_TIME');
      screen.render();await screen.settle();
    }
    const oldSubmit=screen.current.handleSubmit;
    const before=[...w.data];
    w.env.manageSites=[8]; // still entitled to manage another pharmacy in the same shell
    await oldSubmit();
    screen.render();w.env.historyGate?.resolve();await screen.settle();screen.render();
    assert.equal(screen.current.historyCurrent,false);
    assert.match(screen.current.historyFailure.text,/not available/);
    assert.deepEqual(w.env.historyReads,[{source:81,site:7}]);
    assert.equal(w.calls.length,0);
    assert.deepEqual([...w.data],before);
    w.env.manageSites=[7,8];
    screen.render();await screen.settle();screen.render();
    assert.equal(screen.current.historyCurrent,false,'regrant requires reopening the exact copy rather than reusing its old provenance');
    await oldSubmit();
    assert.equal(w.calls.length,0);
  }
});

test('GM01-Q08 History recovery survives the workspace adopting the same link pharmacy during sign-in', async () => {
  const w = setup({ capturePostingExpiry: true, surface: { scopeKey: 'owner:all:7:1', scopedPharmacyId: 7 } });
  const original = await postScreen(w);
  assert.equal(original.current.historyCurrent, true);
  original.current.markTouched();
  original.current.setDescription('Unsaved History inputs');
  original.render();
  w.env.captureExpiry();
  assert.ok(w.env.expiredForm.inputs);
  original.unmount();

  w.env.session = 2;
  w.env.surface = { scopeKey: 'owner:all:all:1', scopedPharmacyId: null };
  w.env.historyReadStarted = deferred();
  w.env.historyGate = deferred();
  const reopened = await postScreen(w);
  await w.env.historyReadStarted.promise;
  w.env.surface = { scopeKey: 'owner:all:7:1', scopedPharmacyId: 7, ready: false };
  reopened.render();
  await reopened.settle();
  w.env.surface = { scopeKey: 'owner:all:7:1', scopedPharmacyId: 7, ready: true };
  reopened.render();
  w.env.historyGate.resolve();
  await reopened.settle();
  assert.equal(reopened.current.historyCurrent, true);
  assert.ok(reopened.current.expiredPosting);
  await reopened.current.resumeExpiredPosting();
  reopened.render();
  assert.equal(reopened.current.description, 'Unsaved History inputs');
  assert.equal(w.calls.length, 0);
});

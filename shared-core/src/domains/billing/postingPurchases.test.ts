import { describe, expect, it, vi } from 'vitest';
import { createPostingPurchaseApi, parsePostingPurchaseReturn, postingCheckoutUrl, type PostingPurchasePolicy, type PostingPurchaseStatus } from './postingPurchases';
import { createPostingPurchaseRecoveryStore, postingPurchaseStorageScope, type PostingPurchaseScope } from './postingPurchaseRecovery';
import { createPostingPurchaseController, postingPurchaseDraftSignature, postingPurchaseSelection } from './postingPurchaseController';
import type { ShiftPostingDraft } from '../shifts/postingDraft';
import type { PrivatePostingDraft } from '../shifts/privateDrafts';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const terms:PostingPurchasePolicy={version:'synthetic-reviewed-v1',amount_cents:12345,currency:'aud',charging_unit:'Synthetic posting unit',
  entitlement:{postings:1},later_fee_terms:'Synthetic later fee disclosure',publication_terms:'Synthetic publication disclosure',
  refund_resolution_terms:'Synthetic refund disclosure',lifecycle_terms:'Synthetic lifecycle disclosure',subscriber_trial_terms:'Synthetic subscriber disclosure'};
const payload={pharmacy:1,employment_type:'FULL_TIME',role_needed:'PHARMACIST',description:'Original retained posting'};
const quote={quote_token:'signed-synthetic-token',expires_at:'2099-01-01T00:00:00Z',pharmacy_id:1,draft_id:id(1),draft_revision:1,
  payload_hash:'a'.repeat(64),billing_account:{billing_scope:'owner' as const,owner_id:7,organization_id:null},policy:terms,posting_payload:clone(payload)};
const receipt=(changes:Partial<PostingPurchaseStatus>={}):PostingPurchaseStatus=>({id:id(2),pharmacy_id:1,draft_id:id(1),draft_revision:1,
  payload_hash:quote.payload_hash,billing_account:quote.billing_account,policy:terms,policy_hash:'b'.repeat(64),amount_cents:terms.amount_cents,
  currency:'aud',payment_state:'unpaid',publication_state:'pending',shift_id:null,reconciliation_reason:null,
  attempt:{id:id(3),state:'prepared',expires_at:null},posting_payload:clone(payload),...changes});
const scope:PostingPurchaseScope={environment:'https://synthetic.invalid/api/v1',userId:7,pharmacyId:1,surface:'owner',platform:'web'};
const draft=():ShiftPostingDraft=>({pharmacyId:1,roleNeeded:'PHARMACIST',employmentType:'FULL_TIME',description:'Original retained posting',
  workloadTags:[],supportOnShift:[],mustHave:[],niceToHave:[],visibility:'PLATFORM',escalationDates:{},dedicatedUserId:null,
  editingShiftId:null,flexibleTiming:false,singleUserOnly:false,postAnonymously:false,canPostAnonymously:true,
  hasTravel:false,hasAccommodation:false,isUrgent:false,slots:[],expandedSlots:[],slotRateRows:[],rateType:'FLEXIBLE',ownerBonus:'',
  paymentPreference:'',locumSuperIncluded:false,rateWeekday:'',rateSaturday:'',rateSunday:'',ratePublicHoliday:'',rateEarlyMorning:'',rateLateNight:'',
  ftptPayMode:'HOURLY',minHourly:'50',maxHourly:'60',minAnnual:'',maxAnnual:'',superPercent:'',showNotifyPharmacyStaff:false,
  showNotifyFavoriteStaff:false,showNotifyChainMembers:false,notifyPharmacyStaff:false,notifyFavoriteStaff:false,notifyChainMembers:false});
const signature=postingPurchaseDraftSignature(payload);
const deferred=<T>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};};

function harness(freshCopyDraftId?:string) {
  let next=1,current=true,applicable=true,formSignature=signature,locator:ReturnType<typeof parsePostingPurchaseReturn>={kind:'none'};
  const data=new Map<string,string>(),events:string[]=[];
  const storage={getItem:vi.fn(async(key:string)=>data.get(key)??null),setItem:vi.fn(async(key:string,value:string)=>{events.push('persist');data.set(key,value);}),removeItem:vi.fn(async(key:string)=>{data.delete(key);})};
  let tail=Promise.resolve();
  const lock=async<T>(_key:string,run:()=>Promise<T>):Promise<T>=>{const before=tail;let release!:()=>void;tail=new Promise<void>(done=>{release=done;});await before;try{return await run();}finally{release();}};
  const store=createPostingPurchaseRecoveryStore({scope,storage,lock});
  let saved:PrivatePostingDraft|null=null;
  const drafts={save:vi.fn(async(body:any)=>{saved={id:body.id,pharmacy_id:1,revision:body.expected_revision+1,payload:clone(body.payload),created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z'};return saved;}),get:vi.fn(async()=>clone(saved!))};
  const api={capability:vi.fn(async()=>({enabled:true})),eligibility:vi.fn(async()=>({pharmacy_id:1,enabled:true,purchase_required:true,reason:'external_advertising' as const})),recoverPublication:vi.fn(async()=>receipt()),prepareRefund:vi.fn(async()=>receipt()),submitRefund:vi.fn(async()=>receipt()),quote:vi.fn(async()=>clone(quote)),create:vi.fn(async()=>{events.push('create');expect((await store.load()).pending?.kind).toBe('create');return receipt();}),
    get:vi.fn(async()=>{events.push('get');return receipt();}),request:vi.fn(async()=>receipt()),resolve:vi.fn<any>(async()=>{throw {status:409};}),list:vi.fn(async()=>({results:[],next_before:null})),
    resume:vi.fn(async()=>{events.push('resume');return receipt({attempt:{id:id(3),state:'open',expires_at:null,checkout_url:'https://checkout.stripe.com/c/pay/synthetic'}});}),
    expire:vi.fn(async()=>receipt({attempt:{id:id(3),state:'expired',expires_at:null}})),replace:vi.fn(async()=>receipt({attempt:{id:id(4),state:'prepared',expires_at:null}}))};
  const open=vi.fn(async()=>{events.push('open');});
  const controller=createPostingPurchaseController({scope,api,store,drafts,freshCopyDraftId,newKey:()=>id(next++),isCurrent:()=>current,
    isApplicable:()=>applicable,getReturn:()=>locator,getFormSignature:()=>formSignature,openCheckout:open});
  return {controller,api,store,storage,data,events,open,drafts,setCurrent:(value:boolean)=>{current=value;},setApplicable:(value:boolean)=>{applicable=value;},
    setSignature:(value:string)=>{formSignature=value;},setLocator:(value:typeof locator)=>{locator=value;},
    review:(savedDraft?:PrivatePostingDraft)=>controller.review(draft(),payload,signature,savedDraft),confirm:()=>controller.confirm(signature,quote.quote_token)};
}

describe('fresh copy posting purchase isolation',()=>{
  const copyId=id(90);
  const saved=(draftId=id(40),revision=4):PrivatePostingDraft=>({
    id:draftId,pharmacy_id:1,revision,payload:{description:'Prior draft'} as PrivatePostingDraft['payload'],
    created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z',
  });
  const foreignPending={kind:'create' as const,quote,body:{pharmacy_id:1,draft_id:id(1),draft_revision:1,
    posting_payload:payload,quote_token:quote.quote_token,request_key:id(8),platform:'web' as const,surface:'owner' as const}};
  const foreignWrite={id:id(40),pharmacy_id:1,expected_revision:4,payload:saved().payload};

  it.each([{pending:foreignPending},{purchaseId:id(2)},{draftWrite:foreignWrite}])(
    'reports existing %j without resolving, writing or showing its purchase to a copy',
    async retained=>{
      const h=harness(copyId);
      const original=await h.store.update(()=>true,r=>({...r,...retained}));
      h.storage.setItem.mockClear();
      await h.controller.activate();
      expect(h.controller.getState()).toMatchObject({hasRecovery:true,purchase:null,purchases:[],pendingReview:null});
      await h.controller.retryPending();
      await h.controller.resolvePending();
      await h.controller.select(id(2));
      await h.controller.discover();
      await h.review();
      expect(h.controller.getState().error).toBeTruthy();
      expect(h.storage.setItem).not.toHaveBeenCalled();
      expect(await h.store.load()).toEqual(original);
      for(const call of [h.api.request,h.api.get,h.api.list,h.api.create,h.api.resolve,h.api.resume,h.drafts.save,h.drafts.get,h.open])
        expect(call).not.toHaveBeenCalled();
    },
  );
  it('ignores foreign standalone and supplied drafts, saving at copy identity and revision zero',async()=>{
    const h=harness(copyId),older=saved();
    await h.store.update(()=>true,r=>({...r,savedDraft:older}));
    h.api.quote.mockResolvedValue({...quote,draft_id:copyId});
    await h.controller.activate();await h.review(saved(id(41)));
    expect(h.drafts.save).toHaveBeenCalledOnce();
    expect(h.drafts.save).toHaveBeenCalledWith(expect.objectContaining({id:copyId,expected_revision:0}));
    expect(h.drafts.get).toHaveBeenCalledWith(copyId);
    expect((await h.store.load()).savedDraft?.id).toBe(copyId);
    expect(h.api.quote).toHaveBeenCalledWith({pharmacy_id:1,draft_id:copyId,draft_revision:1,posting_payload:payload});
    h.api.quote.mockResolvedValue({...quote,draft_id:copyId,draft_revision:2});
    await h.review();
    expect(h.drafts.save).toHaveBeenLastCalledWith(expect.objectContaining({id:copyId,expected_revision:1}));
  });
  it('verifies the exact own manual save before quoting a newly edited copy',async()=>{
    const h=harness(copyId),manual=saved(copyId,1);
    const updated={...payload,description:'Edited after private save'},currentSignature=postingPurchaseDraftSignature(updated);
    await h.store.update(()=>true,r=>({...r,savedDraft:saved()}));
    h.drafts.get.mockResolvedValueOnce(manual);
    h.api.quote.mockResolvedValue({...quote,draft_id:copyId,draft_revision:2,posting_payload:updated});
    h.api.create.mockResolvedValueOnce(receipt({draft_id:copyId,draft_revision:2,posting_payload:updated}));
    h.setSignature(currentSignature);
    await h.controller.activate();
    await h.controller.review({...draft(),description:updated.description},updated,currentSignature,manual);
    expect(h.drafts.get).toHaveBeenNthCalledWith(1,copyId);
    expect(h.drafts.save).toHaveBeenCalledWith(expect.objectContaining({id:copyId,expected_revision:1,
      payload:expect.objectContaining({description:updated.description})}));
    expect(h.api.quote).toHaveBeenCalledWith({pharmacy_id:1,draft_id:copyId,draft_revision:2,posting_payload:updated});
    expect(h.api.create).not.toHaveBeenCalled();
    await h.controller.confirm(currentSignature,quote.quote_token);
    expect(h.controller.getState().purchase?.draft_id).toBe(copyId);
    expect(h.open).not.toHaveBeenCalled();
  });
  it('refuses a same-ID supplied manual row that disagrees with the authenticated response',async()=>{
    const h=harness(copyId),supplied=saved(copyId,1);
    h.drafts.get.mockResolvedValueOnce({...supplied,payload:{...supplied.payload,description:'Other current content'}});
    await h.controller.activate();await h.review(supplied);
    expect(h.drafts.save).not.toHaveBeenCalled();
    expect(h.api.quote).not.toHaveBeenCalled();
    expect((await h.store.load()).draftWrite).toBeNull();
  });
  it('retries the exact write after a lost response on a verified manual revision',async()=>{
    const h=harness(copyId),manual=saved(copyId,1),remoteSave=h.drafts.save.getMockImplementation()!;
    h.drafts.get.mockResolvedValueOnce(manual);
    h.drafts.save.mockImplementationOnce(async body=>{await remoteSave(body);throw new Error('lost draft response');});
    h.api.quote.mockResolvedValue({...quote,draft_id:copyId,draft_revision:2});
    await h.controller.activate();await h.review(manual);
    const retained=(await h.store.load()).draftWrite;
    expect(retained).toMatchObject({id:copyId,expected_revision:1});
    await h.review(manual);
    expect(h.drafts.get).toHaveBeenCalledTimes(2); // initial proof and final check, not stale revision GET before retry
    expect(h.drafts.save).toHaveBeenLastCalledWith(retained);
    expect(h.api.quote).toHaveBeenCalledOnce();
  });
  it.each([{pending:foreignPending},{purchaseId:id(2)},{draftWrite:foreignWrite},{savedDraft:saved(id(40),5)}])(
    'refuses retention changes %j appearing after read but before the private draft write',
    async change=>{
      const h=harness(copyId);
      await h.store.update(()=>true,r=>({...r,savedDraft:saved()}));
      await h.controller.activate();
      h.api.eligibility.mockImplementationOnce(async()=>{
        await h.store.update(()=>true,r=>({...r,...change}));
        return {pharmacy_id:1,enabled:true,purchase_required:true,reason:'external_advertising' as const};
      });
      await h.review();
      expect(h.controller.getState().error).toBeTruthy();
      expect(h.drafts.save).not.toHaveBeenCalled();
      expect(h.api.quote).not.toHaveBeenCalled();
      expect(await h.store.load()).toMatchObject(change);
    },
  );
  it('retries only the exact copy-owned draft request after a lost save',async()=>{
    const h=harness(copyId);
    h.api.quote.mockResolvedValue({...quote,draft_id:copyId});
    h.drafts.save.mockRejectedValueOnce(new Error('lost draft response'));
    await h.controller.activate();await h.review();
    const retained=(await h.store.load()).draftWrite;
    expect(retained).toMatchObject({id:copyId,expected_revision:0});
    await h.controller.review({...draft(),description:'Different draft form'},payload,signature);
    expect(h.drafts.save).toHaveBeenCalledTimes(1);
    expect((await h.store.load()).draftWrite).toEqual(retained);
    await h.review();
    expect(h.drafts.save).toHaveBeenLastCalledWith(retained);
    expect((await h.store.load()).draftWrite).toBeNull();
    expect(h.api.quote).toHaveBeenCalledOnce();
  });
  it('keeps a competing record received during draft save without resolving it or quoting',async()=>{
    const h=harness(copyId),remoteSave=h.drafts.save.getMockImplementation()!;
    h.drafts.save.mockImplementationOnce(async body=>{
      const result=await remoteSave(body);
      await h.store.update(()=>true,r=>({...r,pending:foreignPending}));
      return result;
    });
    await h.controller.activate();await h.review();
    expect(h.api.quote).not.toHaveBeenCalled();
    expect((await h.store.load()).pending).toEqual(foreignPending);
    expect((await h.store.load()).draftWrite?.id).toBe(copyId);
    expect((await h.store.load()).savedDraft).toBeNull();
  });
  it('does not confirm a previously reviewed quote after another draft replaces the retained revision',async()=>{
    const h=harness(copyId);
    h.api.quote.mockResolvedValue({...quote,draft_id:copyId});
    await h.controller.activate();await h.review();
    const foreign=await h.store.update(()=>true,r=>({...r,savedDraft:saved()}));
    await h.confirm();
    expect(await h.store.load()).toEqual(foreign);
    expect(h.api.create).not.toHaveBeenCalled();
    expect(h.open).not.toHaveBeenCalled();
  });
  it('retains an indeterminate copy-only 409 without adopting the latest competing revision',async()=>{
    const h=harness(copyId);
    h.api.quote.mockResolvedValue({...quote,draft_id:copyId});
    await h.controller.activate();await h.review();
    const first=(await h.store.load()).savedDraft;
    h.drafts.save.mockRejectedValueOnce({status:409});
    h.drafts.get.mockResolvedValue({...saved(copyId,2),payload:{...saved().payload,description:'Other tab update'}});
    await h.review();
    const conflict=await h.store.load();
    expect(conflict.savedDraft).toEqual(first);
    expect(conflict.draftWrite).toMatchObject({id:copyId,expected_revision:1});
    await h.controller.refresh();
    expect(h.controller.getState()).toMatchObject({hasRecovery:true,pendingReview:null});
    await h.review();
    expect(h.drafts.get).toHaveBeenCalledTimes(1);
    expect(h.drafts.save).toHaveBeenCalledTimes(2);
    expect(h.api.quote).toHaveBeenCalledTimes(1);
    expect(await h.store.load()).toEqual(conflict);
  });
  it('clears only a definitively rejected own draftWrite while keeping the current copy blocked',async()=>{
    const h=harness(copyId);
    h.api.quote.mockResolvedValue({...quote,draft_id:copyId});
    await h.controller.activate();await h.review();
    const prior=await h.store.load();
    h.drafts.save.mockRejectedValueOnce({status:409,payload:{code:'DRAFT_CHANGED'}});
    await h.review();
    expect(await h.store.load()).toEqual(prior);
    await h.controller.refresh();await h.review();
    expect(h.controller.getState()).toMatchObject({hasRecovery:true,quote:null,pendingReview:null});
    expect(h.drafts.save).toHaveBeenCalledTimes(2);
    expect(h.drafts.get).toHaveBeenCalledTimes(1);
    expect(h.api.quote).toHaveBeenCalledTimes(1);
  });
  it('preserves newer recovery data arriving before definitive rejection cleanup',async()=>{
    const h=harness(copyId);
    const changed={savedDraft:saved(),draftWrite:foreignWrite,pending:foreignPending};
    await h.controller.activate();
    h.drafts.save.mockImplementationOnce(async()=>{
      await h.store.update(()=>true,r=>({...r,...changed}));
      throw {status:409,payload:{code:'DRAFT_CHANGED'}};
    });
    await h.review();
    expect(await h.store.load()).toMatchObject(changed);
    expect(h.drafts.get).not.toHaveBeenCalled();
    expect(h.api.quote).not.toHaveBeenCalled();
  });
  it('still supports explicit own purchase recovery after a lost response, without auto-resolving on refresh',async()=>{
    const h=harness(copyId);
    h.api.quote.mockResolvedValue({...quote,draft_id:copyId});
    h.api.create.mockRejectedValueOnce(new Error('lost purchase receipt'));
    await h.controller.activate();await h.review();await h.confirm();
    h.storage.setItem.mockClear();
    await h.controller.refresh();
    expect(h.storage.setItem).not.toHaveBeenCalled();
    expect(h.api.request).not.toHaveBeenCalled();
    expect(h.controller.getState()).toMatchObject({hasPendingRequest:true,pendingReview:{postingPayload:payload},purchase:null});
    h.api.create.mockResolvedValueOnce(receipt({draft_id:copyId}));
    h.api.get.mockResolvedValue(receipt({draft_id:copyId}));
    await h.controller.retryPending();
    expect(h.controller.getState().purchase?.draft_id).toBe(copyId);
    expect((await h.store.load()).pending).toBeNull();
    expect(h.open).not.toHaveBeenCalled();
    h.storage.setItem.mockClear();
    await h.controller.refresh();
    expect(h.storage.setItem).not.toHaveBeenCalled();
    expect(h.controller.getState().purchase?.id).toBe(id(2));
  });
  it('withholds cached copy pending terms and explicit mutations after authority is lost',async()=>{
    const h=harness(copyId);
    h.api.quote.mockResolvedValue({...quote,draft_id:copyId});
    h.api.create.mockRejectedValueOnce(new Error('lost receipt'));
    await h.controller.activate();await h.review();await h.confirm();
    const before=await h.store.load();
    h.drafts.get.mockRejectedValue({status:403});
    h.storage.setItem.mockClear();
    await h.controller.refresh();await h.controller.retryPending();await h.controller.resolvePending();
    expect(h.api.create).toHaveBeenCalledOnce();
    expect(h.api.request).not.toHaveBeenCalled();
    expect(h.api.resolve).not.toHaveBeenCalled();
    expect(h.storage.setItem).not.toHaveBeenCalled();
    expect(await h.store.load()).toEqual(before);
    expect(h.controller.getState()).toMatchObject({hasRecovery:true,hasPendingRequest:false,pendingReview:null});
  });
});

describe('posting purchase wire contract',()=>{
  it.each([{}, {enabled:null}, {enabled:1}, {enabled:'false'}])('rejects ambiguous capability %j',async value=>{
    const api=createPostingPurchaseApi({request:vi.fn(async()=>value) as any});await expect(api.capability()).rejects.toThrow('could not be verified');
  });
  it('accepts only the explicit capability Boolean',async()=>{
    const request=vi.fn().mockResolvedValue({enabled:false});expect(await createPostingPurchaseApi({request}).capability()).toEqual({enabled:false});
  });
  it.each(['http://checkout.stripe.com/c/x','https://checkout.stripe.com.evil.invalid/c/x','https://user@checkout.stripe.com/c/x','https://checkout.stripe.com:8443/c/x','javascript:alert(1)'])('rejects unapproved checkout URL %s',value=>{
    expect(()=>postingCheckoutUrl(value)).toThrow();
  });
  it('refuses a checkout URL on GET and a different retained pharmacy',async()=>{
    const request=vi.fn().mockResolvedValue(receipt({attempt:{id:id(3),state:'open',expires_at:null,checkout_url:'https://checkout.stripe.com/c/x'}}));
    const api=createPostingPurchaseApi({request});await expect(api.get(id(2))).rejects.toThrow();
    request.mockResolvedValue(receipt({posting_payload:{...payload,pharmacy:2}}));await expect(api.get(id(2))).rejects.toThrow();
  });
  it('binds discovery rows and cursors to the requested pharmacy and keeps snapshots out of pages',async()=>{
    const {posting_payload:_payload,...row}=receipt();const request=vi.fn().mockResolvedValue({results:[row],next_before:null});
    const api=createPostingPurchaseApi({request});expect((await api.list(1,{before:id(8)})).results).toHaveLength(1);
    expect(request).toHaveBeenLastCalledWith('/billing/posting-purchases/',{query:{pharmacy_id:1,before:id(8)}});
    request.mockResolvedValue({results:[{...row,pharmacy_id:2}],next_before:null});await expect(api.list(1)).rejects.toThrow();
    request.mockResolvedValue({results:[row],next_before:id(8)});await expect(api.list(1)).rejects.toThrow();
    request.mockResolvedValue({results:[receipt()],next_before:null});await expect(api.list(1)).rejects.toThrow();
  });
  it.each([['1','2'],'0','-1','abc','','01'])('preserves invalid or duplicate return pharmacy %j',value=>{
    expect(parsePostingPurchaseReturn({posting_purchase_id:id(2),pharmacy_id:value,posting_checkout:'returned'}).kind).toBe('invalid');
  });
  it('treats a valid return as a locator and rejects duplicate purchase IDs',()=>{
    expect(parsePostingPurchaseReturn({posting_purchase_id:id(2),pharmacy_id:'1',posting_checkout:'returned'})).toEqual({kind:'purchase',purchaseId:id(2),pharmacyId:1,outcome:'returned'});
    expect(parsePostingPurchaseReturn({posting_purchase_id:[id(2),id(2)],pharmacy_id:'1'}).kind).toBe('invalid');
    expect(parsePostingPurchaseReturn({pharmacy_id:'1'})).toEqual({kind:'none'});
  });
  it('accepts only an explicit source-bound resolver result, never an empty or generic success',async()=>{
    const body={pharmacy_id:1,draft_id:id(1),draft_revision:1,posting_payload:payload,quote_token:quote.quote_token,request_key:id(8),platform:'web' as const,surface:'owner' as const};
    const request=vi.fn();const api=createPostingPurchaseApi({request});
    for(const value of [{},{resolution:'unresolved'},{resolution:'not_committed',request_key:id(9),request_fingerprint:'e'.repeat(64),reason:'POSTING_QUOTE_EXPIRED',expires_at:quote.expires_at},
      {resolution:'not_committed',request_key:id(8),request_fingerprint:'e'.repeat(64),reason:'NOT_FOUND',expires_at:quote.expires_at}]){
      request.mockResolvedValueOnce(value);await expect(api.resolve(body)).rejects.toThrow();
    }
    request.mockResolvedValueOnce({resolution:'not_committed',request_key:id(8),request_fingerprint:'e'.repeat(64),reason:'POSTING_QUOTE_EXPIRED',expires_at:quote.expires_at});
    expect((await api.resolve(body)).resolution).toBe('not_committed');expect(request).toHaveBeenLastCalledWith(`/billing/posting-purchases/requests/${id(8)}/resolve/`,{method:'POST',body});
  });
});

describe('durable posting purchase commands',()=>{
  it('allows the legacy path only after a fresh explicit false capability, never a failed read',async()=>{
    const h=harness();await h.controller.activate();h.api.capability.mockRejectedValueOnce(new Error('offline'));
    expect(await h.controller.allowLegacy()).toBe(false);expect(h.controller.getState().capability).toBe('unavailable');
    h.api.capability.mockResolvedValue({enabled:false});expect(await h.controller.allowLegacy()).toBe(true);
    expect(h.api.create).not.toHaveBeenCalled();
  });
  it('leaves an empty LOCUM/CASUAL form free of billing network requests',async()=>{
    const h=harness();h.setApplicable(false);await h.controller.activate();expect(h.api.capability).not.toHaveBeenCalled();expect(h.api.list).not.toHaveBeenCalled();
  });
  it('saves the private draft and exact create body before POST, then requires GET before explicit payment open',async()=>{
    const h=harness();await h.controller.activate();await h.review();await h.confirm();
    expect(h.drafts.save).toHaveBeenCalledOnce();expect(h.drafts.get).toHaveBeenCalledOnce();expect(h.api.quote).toHaveBeenCalledWith({pharmacy_id:1,draft_id:id(1),draft_revision:1,posting_payload:payload});
    expect(h.events.indexOf('persist')).toBeLessThan(h.events.indexOf('create'));expect(h.open).not.toHaveBeenCalled();
    expect((await h.store.load()).pending).toBeNull();expect((await h.store.load()).purchaseId).toBe(id(2));
    h.events.length=0;await h.controller.resume(postingPurchaseSelection(h.controller.getState().purchase!));
    expect(h.events).toEqual(['get','resume','open']);expect(h.controller.getState().purchase?.attempt).not.toHaveProperty('checkout_url');
    expect(JSON.stringify(await h.store.load())).not.toContain('checkout.stripe.com');
  });
  it('retains the exact body after a lost create response and resolves it by request key without another create',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.api.create.mockRejectedValueOnce(new Error('lost response'));await h.confirm();
    const pending=(await h.store.load()).pending!;expect(pending.kind).toBe('create');expect(h.controller.getState().pendingReview?.postingPayload).toEqual(payload);
    h.setSignature('changed-form');await h.controller.refresh();expect(h.api.request).toHaveBeenCalledWith(pending.body.request_key);
    expect(h.api.create).toHaveBeenCalledOnce();expect(h.controller.getState().purchase?.posting_payload).toEqual(payload);expect(h.open).not.toHaveBeenCalled();
  });
  it('an unresolved request can only be retried with the identical original body and key',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.api.create.mockRejectedValueOnce(new Error('lost'));await h.confirm();
    h.api.request.mockRejectedValueOnce({status:404});await h.controller.refresh();expect(h.controller.getState().hasPendingRequest).toBe(true);
    h.setSignature('different mutable form');await h.controller.retryPending();expect(h.api.create.mock.calls[1]).toEqual(h.api.create.mock.calls[0]);expect(h.open).not.toHaveBeenCalled();
  });
  it('never projects pharmacy-rate fields out of an already saved create retry or resolution',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.api.create.mockRejectedValueOnce(new Error('lost'));await h.confirm();
    await h.store.update(()=>true,record=>{
      const pending=record.pending!;if(pending.kind!=='create')throw Error('Expected saved create');
      return {...record,pending:{...pending,body:{...pending.body,posting_payload:{...pending.body.posting_payload,
        rate_weekday:'65',rate_saturday:'70',rate_sunday:'80',rate_public_holiday:'100',rate_early_morning:null,rate_late_night:null}}}};
    });
    const original=(await h.store.load()).pending!;expect(original.kind).toBe('create');
    const exact=JSON.stringify(original.body);
    h.api.request.mockRejectedValueOnce({status:404});await h.controller.refresh();h.setSignature('fresh projected form');
    h.api.create.mockRejectedValueOnce({status:400});await h.controller.retryPending();
    expect(JSON.stringify(h.api.create.mock.calls[1][0])).toBe(exact);
    h.api.resolve.mockRejectedValueOnce({status:400});await h.controller.resolvePending();
    expect(JSON.stringify(h.api.resolve.mock.calls[0][0])).toBe(exact);
    expect(JSON.stringify((await h.store.load()).pending!.body)).toBe(exact);
    expect(h.api.quote).toHaveBeenCalledOnce();expect(h.open).not.toHaveBeenCalled();
  });
  it('blocks provider and create requests when storage write/readback fails',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.storage.setItem.mockRejectedValueOnce(new Error('quota'));
    await h.confirm();expect(h.api.create).not.toHaveBeenCalled();expect(h.open).not.toHaveBeenCalled();
  });
  it('binds the storage partition to environment, user, pharmacy, surface and platform',()=>{
    for(const variation of [{userId:8},{pharmacyId:2},{surface:'admin' as const},{platform:'mobile' as const},{environment:'https://other.invalid'}])
      expect(postingPurchaseStorageScope({...scope,...variation})).not.toBe(postingPurchaseStorageScope(scope));
  });
  it('blocks corrupted local state instead of assuming there was no purchase',async()=>{
    const h=harness();h.data.set(h.store.key,'{"version":1}');await h.controller.activate();expect(h.controller.getState().error).toContain('could not be read safely');
    expect(await h.controller.allowLegacy()).toBe(false);expect(h.api.create).not.toHaveBeenCalled();
  });
  it('rejects a stale form or quote handler before persisting a create command',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.setSignature('edited');await h.confirm();
    expect(h.api.create).not.toHaveBeenCalled();expect((await h.store.load()).pending).toBeNull();h.setSignature(signature);
    await h.controller.confirm(signature,'older-token');expect(h.api.create).not.toHaveBeenCalled();
  });
  it('does not dispatch after a scope/session change during private draft persistence',async()=>{
    const h=harness();await h.controller.activate();const save=deferred<PrivatePostingDraft>();h.drafts.save.mockReturnValueOnce(save.promise);
    const pending=h.review();await vi.waitFor(()=>expect(h.drafts.save).toHaveBeenCalledOnce());h.setCurrent(false);h.controller.deactivate();
    save.resolve({id:id(1),pharmacy_id:1,revision:1,payload:{} as any,created_at:'',updated_at:''});await pending;
    expect(h.api.quote).not.toHaveBeenCalled();expect(h.controller.getState().quote).toBeNull();
  });
  it('rejects a retained action for a different selected purchase',async()=>{
    const h=harness();await h.controller.activate();await h.controller.select(id(2));const old=postingPurchaseSelection(h.controller.getState().purchase!);
    h.api.get.mockResolvedValue(receipt({id:id(5)}));await h.controller.select(id(5));await h.controller.resume(old);
    expect(h.api.resume).not.toHaveBeenCalled();expect(h.open).not.toHaveBeenCalled();
  });
  it('removes trusted contents on permission loss and never opens payment',async()=>{
    const h=harness();await h.controller.activate();await h.controller.select(id(2));h.api.get.mockRejectedValueOnce({status:403});
    await h.controller.resume(postingPurchaseSelection(h.controller.getState().purchase!));expect(h.controller.getState().purchase).toBeNull();expect(h.api.resume).not.toHaveBeenCalled();
  });
  it('does not open a response that completes after focus is lost',async()=>{
    const h=harness();await h.controller.activate();await h.controller.select(id(2));const response=deferred<PostingPurchaseStatus>();h.api.resume.mockReturnValueOnce(response.promise);
    const pending=h.controller.resume(postingPurchaseSelection(h.controller.getState().purchase!));await vi.waitFor(()=>expect(h.api.resume).toHaveBeenCalledOnce());
    h.controller.deactivate();response.resolve(receipt({attempt:{id:id(3),state:'open',expires_at:null,checkout_url:'https://checkout.stripe.com/c/synthetic'}}));await pending;
    expect(h.open).not.toHaveBeenCalled();expect(h.controller.getState().purchase).toBeNull();
  });
  it.each([{payment_state:'paid',publication_state:'pending'},{payment_state:'reconciliation',publication_state:'reconciliation'},{payment_state:'unpaid',publication_state:'pending'}] as const)('requires actual expiry before replacement: %j',async status=>{
    const h=harness();await h.controller.activate();h.api.get.mockResolvedValue(receipt(status));await h.controller.select(id(2));
    await h.controller.replace(postingPurchaseSelection(h.controller.getState().purchase!));expect(h.api.replace).not.toHaveBeenCalled();
  });
  it('persists an explicit replacement only for the currently reviewed expired and unpaid attempt',async()=>{
    const h=harness();await h.controller.activate();h.api.get.mockResolvedValue(receipt({attempt:{id:id(3),state:'expired',expires_at:null}}));await h.controller.select(id(2));
    h.api.replace.mockImplementationOnce(async()=>{expect((await h.store.load()).pending?.kind).toBe('replacement');return receipt({attempt:{id:id(4),state:'prepared',expires_at:null}});});
    await h.controller.replace(postingPurchaseSelection(h.controller.getState().purchase!));expect(h.api.replace).toHaveBeenCalledWith(id(2),{expired_attempt_id:id(3),request_key:id(1),reviewed_policy_hash:'b'.repeat(64)});expect(h.open).not.toHaveBeenCalled();
  });
  it('a returned/cancelled URL triggers only current GET and never proves payment',async()=>{
    const h=harness();h.setApplicable(false);h.setLocator({kind:'purchase',purchaseId:id(2),pharmacyId:1,outcome:'returned'});await h.controller.activate();
    expect(h.controller.getState().purchase?.payment_state).toBe('unpaid');expect(h.api.create).not.toHaveBeenCalled();expect(h.api.resume).not.toHaveBeenCalled();expect(h.open).not.toHaveBeenCalled();
  });
  it('invalid return scope does not even fetch a purchase or choose a fallback pharmacy',async()=>{
    const h=harness();h.setLocator({kind:'invalid',message:'Invalid scope'});await h.controller.activate();expect(h.api.capability).not.toHaveBeenCalled();expect(h.api.get).not.toHaveBeenCalled();
  });
  it('does not display a cached unresolved posting when current pharmacy authority has been revoked',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.api.create.mockRejectedValueOnce(new Error('lost'));await h.confirm();
    h.controller.deactivate();h.api.request.mockRejectedValueOnce({status:404});h.api.list.mockRejectedValueOnce({status:403});await h.controller.activate();
    expect(h.controller.getState().pendingReview).toBeNull();expect(h.controller.getState().purchase).toBeNull();expect(h.controller.getState().hasPendingRequest).toBe(true);
  });
  it('prevents a second create while the original durable request is in flight',async()=>{
    const h=harness();await h.controller.activate();await h.review();const response=deferred<PostingPurchaseStatus>();h.api.create.mockReturnValueOnce(response.promise);
    const first=h.confirm();await vi.waitFor(()=>expect(h.api.create).toHaveBeenCalledOnce());await h.confirm();
    expect(h.api.create).toHaveBeenCalledOnce();response.resolve(receipt());await first;
  });
  it('does not open a fresh response whose retained policy differs from the selected review',async()=>{
    const h=harness();await h.controller.activate();await h.controller.select(id(2));const selected=postingPurchaseSelection(h.controller.getState().purchase!);
    h.api.get.mockResolvedValueOnce(receipt({policy_hash:'c'.repeat(64)}));await h.controller.resume(selected);expect(h.api.resume).not.toHaveBeenCalled();expect(h.open).not.toHaveBeenCalled();
  });
  it('shows the canonical quote snapshot while retaining the original exact create payload',async()=>{
    const h=harness();await h.controller.activate();const canonical={...payload,description:'Canonical server snapshot',min_hourly_rate:'50.00'};
    h.api.quote.mockResolvedValueOnce({...quote,posting_payload:canonical});h.api.create.mockImplementationOnce(async()=>receipt({posting_payload:canonical}));
    await h.review();expect(h.controller.getState().reviewedPayload).toEqual(canonical);await h.confirm();
    expect(h.api.create.mock.calls[0][0].posting_payload).toEqual(payload);expect(h.controller.getState().purchase?.posting_payload).toEqual(canonical);
  });
  it('a conflict requires a fresh purchase read and fences a retained payment handler',async()=>{
    const h=harness();await h.controller.activate();await h.controller.select(id(2));const selected=postingPurchaseSelection(h.controller.getState().purchase!);
    h.api.resume.mockRejectedValueOnce({status:409,payload:{detail:'Payment status changed'}});await h.controller.resume(selected);
    expect(h.controller.getState().purchase).toBeNull();await h.controller.resume(selected);expect(h.api.resume).toHaveBeenCalledOnce();expect(h.open).not.toHaveBeenCalled();
    await h.controller.refresh();expect(h.controller.getState().purchase?.id).toBe(id(2));
  });
  it('only an authoritative matching expired resolution releases an uncertain create, without creating or opening anything',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.api.create.mockRejectedValueOnce(new Error('lost'));await h.confirm();
    const pending=(await h.store.load()).pending!;
    h.api.resolve.mockResolvedValueOnce({resolution:'not_committed',request_key:pending.body.request_key,request_fingerprint:'e'.repeat(64),reason:'POSTING_QUOTE_EXPIRED',expires_at:quote.expires_at});
    await h.controller.resolvePending();expect(h.api.resolve).toHaveBeenCalledWith(pending.body);expect((await h.store.load()).pending).toBeNull();
    expect((await h.store.load()).savedDraft?.id).toBe(id(1));expect(h.controller.getState().notice).toContain('did not create a purchase');
    expect(h.api.create).toHaveBeenCalledOnce();expect(h.api.quote).toHaveBeenCalledOnce();expect(h.open).not.toHaveBeenCalled();
  });
  it.each([400,403,404,409,503])('a resolver %s never discards the exact pending request',async status=>{
    const h=harness();await h.controller.activate();await h.review();h.api.create.mockRejectedValueOnce(new Error('lost'));await h.confirm();const pending=(await h.store.load()).pending;
    h.api.resolve.mockRejectedValueOnce({status});await h.controller.resolvePending();expect((await h.store.load()).pending).toEqual(pending);expect(h.api.create).toHaveBeenCalledOnce();
  });
  it('a mismatched expiry or changed stored request cannot be released by an older resolution',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.api.create.mockRejectedValueOnce(new Error('lost'));await h.confirm();const pending=(await h.store.load()).pending!;
    h.api.resolve.mockResolvedValueOnce({resolution:'not_committed',request_key:pending.body.request_key,request_fingerprint:'e'.repeat(64),reason:'POSTING_QUOTE_EXPIRED',expires_at:'2098-01-01T00:00:00Z'});
    await h.controller.resolvePending();expect((await h.store.load()).pending).toEqual(pending);
    const response=deferred<any>();h.api.resolve.mockReturnValueOnce(response.promise);const resolving=h.controller.resolvePending();await vi.waitFor(()=>expect(h.api.resolve).toHaveBeenCalledTimes(2));
    await h.store.update(()=>true,record=>({...record,pending:{...pending,body:{...pending.body,request_key:id(9)}}}));
    response.resolve({resolution:'not_committed',request_key:pending.body.request_key,request_fingerprint:'e'.repeat(64),reason:'POSTING_QUOTE_EXPIRED',expires_at:quote.expires_at});await resolving;
    expect((await h.store.load()).pending?.body.request_key).toBe(id(9));
  });
  it('a committed resolution hydrates the purchase instead of clearing its durable locator',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.api.create.mockRejectedValueOnce(new Error('lost'));await h.confirm();const pending=(await h.store.load()).pending!;
    h.api.resolve.mockResolvedValueOnce({resolution:'committed',request_key:pending.body.request_key,request_fingerprint:'e'.repeat(64),purchase:receipt()});
    await h.controller.resolvePending();expect((await h.store.load()).purchaseId).toBe(id(2));expect(h.controller.getState().purchase?.id).toBe(id(2));expect(h.open).not.toHaveBeenCalled();
  });
  it('a resolution returning after account/focus loss cannot clear the saved body',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.api.create.mockRejectedValueOnce(new Error('lost'));await h.confirm();const pending=(await h.store.load()).pending!;
    const response=deferred<any>();h.api.resolve.mockReturnValueOnce(response.promise);const resolving=h.controller.resolvePending();await vi.waitFor(()=>expect(h.api.resolve).toHaveBeenCalledOnce());
    h.setCurrent(false);h.controller.deactivate();response.resolve({resolution:'not_committed',request_key:pending.body.request_key,request_fingerprint:'e'.repeat(64),reason:'POSTING_QUOTE_EXPIRED',expires_at:quote.expires_at});
    await resolving;expect((await h.store.load()).pending).toEqual(pending);expect(h.controller.getState().notice).toBe('');
  });
  it('a private-draft revision conflict is explicitly refreshed before another quote review',async()=>{
    const h=harness();await h.controller.activate();await h.review();h.drafts.save.mockRejectedValueOnce({status:409,payload:{code:'DRAFT_CHANGED'}});
    await h.review();expect(h.controller.getState().quote).toBeNull();expect((await h.store.load()).draftWrite).toBeNull();
    expect(h.controller.getState().error).toContain('visible form is kept');expect(h.api.quote).toHaveBeenCalledOnce();
    await h.review();expect(h.api.quote).toHaveBeenCalledTimes(2);
  });
  it.each([undefined, id(90)])('retries scope contention on the same retained draft without quoting (%s)',async fresh=>{
    const h=harness(fresh);
    if(fresh)h.api.quote.mockResolvedValue({...quote,draft_id:fresh});
    await h.controller.activate(); await h.review();
    const previous=(await h.store.load()).savedDraft;
    h.drafts.get.mockClear();
    h.drafts.save.mockRejectedValueOnce({status:409,payload:{code:'DRAFT_SCOPE_BUSY',detail:'Try changing this private draft again.'}});
    await h.review();
    const failed=(await h.store.load());
    expect(failed.savedDraft).toEqual(previous);
    expect(failed.draftWrite).toMatchObject({id:previous!.id,expected_revision:previous!.revision});
    expect(h.controller.getState().error).toContain('Try changing this private draft again.');
    expect(h.drafts.get).not.toHaveBeenCalled();
    expect(h.api.quote).toHaveBeenCalledTimes(1);
    await h.review();
    expect(h.drafts.save.mock.calls[2][0]).toEqual(h.drafts.save.mock.calls[1][0]);
    expect(h.api.quote).toHaveBeenCalledTimes(2);
    expect(h.api.create).not.toHaveBeenCalled();
  });
  it('accepts JSONB object reordering while preserving semantic posting equality',()=>{
    expect(postingPurchaseDraftSignature({b:2,a:{z:1,x:3}})).toBe(postingPurchaseDraftSignature({a:{x:3,z:1},b:2}));
  });
});

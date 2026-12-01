import { capturePrivatePostingDraft, type PrivatePostingDraft, type PrivatePostingDraftWrite } from '../shifts/privateDrafts';
import type { ShiftPostingDraft } from '../shifts/postingDraft';
import type { PostingPurchaseApi, PostingPurchaseListItem, PostingPurchasePolicy, PostingPurchaseQuote, PostingPurchaseReturn, PostingPurchaseStatus } from './postingPurchases';
import type { PendingPostingPurchase, PostingPurchaseRecovery, PostingPurchaseRecoveryStore, PostingPurchaseScope } from './postingPurchaseRecovery';

export interface PostingPurchaseView {
  capability:'not_needed'|'checking'|'enabled'|'disabled'|'unavailable'; busy:boolean; error:string;
  notice:string;
  quote:PostingPurchaseQuote|null; reviewedPayload:Record<string,unknown>|null; formSignature:string|null;
  purchase:PostingPurchaseStatus|null; purchases:PostingPurchaseListItem[]; nextBefore:string|null; discoveryLoaded:boolean;
  hasPendingRequest:boolean; hasRecovery:boolean;
  pendingReview:{policy:PostingPurchasePolicy;postingPayload:Record<string,unknown>}|null;
}
export const emptyPostingPurchaseView=():PostingPurchaseView=>({capability:'not_needed',busy:false,error:'',notice:'',quote:null,reviewedPayload:null,formSignature:null,
  purchase:null,purchases:[],nextBefore:null,discoveryLoaded:false,hasPendingRequest:false,hasRecovery:false,pendingReview:null});
const blank=emptyPostingPurchaseView;
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const withoutUrl=(value:PostingPurchaseStatus):PostingPurchaseStatus=>{
  const result=clone(value); if(result.attempt) delete result.attempt.checkout_url; return result;
};
const code=(cause:any)=>cause?.status ?? cause?.response?.status;
const errorMessage=(cause:any)=>typeof cause?.payload?.detail==='string' ? cause.payload.detail
  : typeof cause?.message==='string' ? cause.message : 'Unable to verify the posting purchase. Keep the saved request and retry.';
/** JSON object order is not meaningful, including after PostgreSQL JSONB storage. */
export function postingPurchaseDraftSignature(value:unknown):string {
  const ordered=(item:any):any=>Array.isArray(item)?item.map(ordered)
    :item&&typeof item==='object'?Object.fromEntries(Object.keys(item).sort().map(key=>[key,ordered(item[key])])):item;
  return JSON.stringify(ordered(value));
}
const same=(a:unknown,b:unknown)=>postingPurchaseDraftSignature(a)===postingPurchaseDraftSignature(b);
export type PostingPurchaseSelection = { id:string; attemptId:string|null; policyHash:string };
export const postingPurchaseSelection = (purchase:PostingPurchaseStatus):PostingPurchaseSelection =>
  ({id:purchase.id,attemptId:purchase.attempt?.id??null,policyHash:purchase.policy_hash});

/** Shared command ordering and recovery; hosts provide storage, focus/session fences and the external browser. */
export function createPostingPurchaseController(options:{
  scope:PostingPurchaseScope; api:PostingPurchaseApi; store:PostingPurchaseRecoveryStore;
  drafts:{save:(body:PrivatePostingDraftWrite)=>Promise<PrivatePostingDraft>;get:(id:string)=>Promise<PrivatePostingDraft>};
  newKey:()=>string; isCurrent:()=>boolean; isApplicable:()=>boolean; getReturn:()=>PostingPurchaseReturn;
  getFormSignature:()=>string;
  openCheckout:(url:string)=>Promise<unknown>|void; onDraftSaved?:(draft:PrivatePostingDraft)=>void;
}) {
  const {scope,api,store}=options;
  let state=blank(), active=false, epoch=0, busy=false;
  let record:PostingPurchaseRecovery|null=null;
  let quotedRequest:Record<string,unknown>|null=null;
  const listeners=new Set<(next:PostingPurchaseView)=>void>();
  const publish=(patch:Partial<PostingPurchaseView>)=>{state={...state,...patch};for(const listener of listeners) listener(state);};
  const scoped=(value:PostingPurchaseStatus)=>{
    if(value.pharmacy_id!==scope.pharmacyId) throw new Error('The purchase belongs to a different pharmacy. Select its authorized workspace.');
    return withoutUrl(value);
  };
  const showRecord=()=>publish({hasPendingRequest:!!record?.pending,hasRecovery:!!(record?.pending||record?.purchaseId),
    ...(!record?.pending?{pendingReview:null}:{})});
  const showPendingReview=(pending:PendingPostingPurchase)=>{
    if(pending.kind==='create')publish({pendingReview:{policy:clone(pending.quote.policy),postingPayload:clone(pending.quote.posting_payload)}});
  };
  async function run<T>(action:(current:()=>boolean,step:<R>(operation:()=>Promise<R>)=>Promise<R>)=>Promise<T>):Promise<T|undefined> {
    if(!active || !options.isCurrent() || busy) return;
    const generation=epoch, current=()=>active&&epoch===generation&&options.isCurrent();
    const assert=()=>{if(!current()) throw new Error('The posting workspace changed.');};
    const step=async<R>(operation:()=>Promise<R>)=>{assert();try{const result=await operation();assert();return result;}catch(cause){assert();throw cause;}};
    busy=true;publish({busy:true,error:'',notice:''});
    try{return await action(current,step);}catch(cause){
      if(current()) {
        if([401,403,404].includes(code(cause))) publish({quote:null,reviewedPayload:null,formSignature:null,purchase:null,purchases:[],nextBefore:null,pendingReview:null,capability:'unavailable'});
        if(code(cause)===409)publish({quote:null,reviewedPayload:null,formSignature:null,purchase:null});
        publish({error:errorMessage(cause)});
      }
      return undefined;
    } finally {if(current()){busy=false;publish({busy:false});}}
  }
  async function persist(current:()=>boolean, change:(previous:PostingPurchaseRecovery)=>PostingPurchaseRecovery) {
    const next=await store.update(current,change);
    if(!current())throw new Error('The posting workspace changed.');
    record=next;showRecord();return record;
  }
  function selected(expected:PostingPurchaseSelection) {
    const purchase=state.purchase;
    if(!purchase || !same(postingPurchaseSelection(purchase),expected)) throw new Error('The selected purchase changed. Review it before continuing.');
    return purchase;
  }
  function verifyPending(pending:PendingPostingPurchase,value:PostingPurchaseStatus) {
    scoped(value);
    if(pending.kind==='create') {
      const {body,quote}=pending;
      if(value.draft_id!==body.draft_id || value.draft_revision!==body.draft_revision
          || value.payload_hash!==quote.payload_hash || !same(value.billing_account,quote.billing_account) || !same(value.policy,quote.policy)
          || !same(value.posting_payload,quote.posting_payload)) {
        throw new Error('The retained purchase does not match the reviewed posting and price. Keep the saved request and contact support.');
      }
    } else if(value.id!==pending.purchaseId || value.policy_hash!==pending.body.reviewed_policy_hash || value.attempt?.id===pending.body.expired_attempt_id) {
      throw new Error('The replacement receipt changed. Refresh the original purchase before continuing.');
    }
  }
  const actions={
    getState:()=>state,
    canAct:()=>active&&options.isCurrent(),
    subscribe(listener:(next:PostingPurchaseView)=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
    deactivate(){active=false;epoch++;busy=false;state={...blank(),hasRecovery:state.hasRecovery,hasPendingRequest:state.hasPendingRequest};for(const listener of listeners) listener(state);},
    activate(){active=true;epoch++;busy=false;publish({...blank(),hasRecovery:state.hasRecovery,hasPendingRequest:state.hasPendingRequest});return actions.refresh();},
    refresh(){return run(async(current,step)=>{
      publish({quote:null,reviewedPayload:null,formSignature:null,purchase:null,purchases:[],nextBefore:null,discoveryLoaded:false,pendingReview:null});
      const locator=options.getReturn();
      if(locator.kind==='invalid' || (locator.kind==='purchase'&&locator.pharmacyId!==scope.pharmacyId)) {
        publish({capability:'unavailable',hasRecovery:true});
        throw new Error(locator.kind==='invalid'?locator.message:'Choose the pharmacy named in the posting payment link.');
      }
      record=await step(()=>store.load());showRecord();
      if(!options.isApplicable()&&!record.pending&&!record.purchaseId&&locator.kind==='none') {publish({capability:'not_needed'});return;}
      publish({capability:'checking'});
      try {const capability=await step(()=>api.capability());publish({capability:capability.enabled?'enabled':'disabled'});}
      catch(cause){publish({capability:'unavailable'});throw cause;}
      if(record.pending) {
        const pending=record.pending;
        let receipt:PostingPurchaseStatus;
        try{receipt=await step(()=>api.request(pending.body.request_key));}
        catch(cause){
          if(code(cause)!==404)throw cause;
          // A global capability flag is not pharmacy authority. Authorize the
          // workspace before displaying a cached unresolved posting snapshot.
          if(pending.kind==='create')await step(()=>api.list(scope.pharmacyId));
          else publish({purchase:scoped(await step(()=>api.get(pending.purchaseId)))});
          showPendingReview(pending);
          throw new Error('Your earlier request is not confirmed yet. Check again or retry that exact saved request; do not start a second purchase.');
        }
        verifyPending(pending,receipt);
        await step(()=>persist(current,previous=>{
          if(previous.pending?.body.request_key!==pending.body.request_key) throw new Error('The saved request changed. Refresh it.');
          return {...previous,pending:null,purchaseId:receipt.id};
        }));
      }
      const selected=locator.kind==='purchase'?locator.purchaseId:record?.purchaseId;
      if(selected) {
        const purchase=scoped(await step(()=>api.get(selected)));
        await step(()=>persist(current,previous=>({...previous,purchaseId:purchase.id})));
        publish({purchase});
      } else if(state.capability==='enabled') {
        const page=await step(()=>api.list(scope.pharmacyId));publish({purchases:page.results,nextBefore:page.next_before,discoveryLoaded:true});
      }
    });},
    discover(more=false){return run(async(_current,step)=>{
      const before=more?state.nextBefore:null;
      if(more&&!before)return;
      const page=await step(()=>api.list(scope.pharmacyId,before?{before}:{}));
      const rows=more?[...state.purchases,...page.results]:page.results;
      publish({purchases:[...new Map(rows.map(row=>[row.id,row])).values()],nextBefore:page.next_before,discoveryLoaded:true});
    });},
    select(id:string){return run(async(current,step)=>{
      record=await step(()=>store.load());showRecord();
      if(record.pending)throw new Error('Resolve the exact saved request before selecting another purchase.');
      publish({quote:null,reviewedPayload:null,formSignature:null,purchase:null});
      const purchase=scoped(await step(()=>api.get(id)));
      await step(()=>persist(current,previous=>({...previous,purchaseId:purchase.id})));
      publish({purchase});
    });},
    async allowLegacy(payload?:Record<string,unknown>):Promise<boolean> {
      const result=await run(async(_current,step)=>{
        record=await step(()=>store.load());showRecord();
        if(record.pending||record.purchaseId||options.getReturn().kind!=='none') throw new Error('Recover the existing posting purchase before submitting another post.');
        publish({capability:'checking'});
        try{
          const capability=await step(()=>api.capability());publish({capability:capability.enabled?'enabled':'disabled'});
          if(!capability.enabled)return true;
          if(!payload)return false;
          const eligibility=await step(()=>api.eligibility(scope.pharmacyId,payload));
          if(!eligibility.purchase_required)publish({notice:'Internal staff recruitment is free. The server will recheck the exact audience when you post.'});
          return !eligibility.purchase_required;
        }
        catch(cause){publish({capability:'unavailable'});throw cause;}
      });
      return result===true;
    },
    review(draft:ShiftPostingDraft,payload:Record<string,unknown>,signature:string,saved?:PrivatePostingDraft|null){return run(async(current,step)=>{
      quotedRequest=null;
      publish({quote:null,reviewedPayload:null,formSignature:null});
      record=await step(()=>store.load());showRecord();
      if(record.pending||record.purchaseId||options.getReturn().kind!=='none') throw new Error('Recover the existing purchase before reviewing another posting.');
      if(!options.isApplicable()||signature!==options.getFormSignature())throw new Error('The posting changed. Review it again.');
      let capability:{enabled:boolean};
      try{capability=await step(()=>api.capability());publish({capability:capability.enabled?'enabled':'disabled'});}
      catch(cause){publish({capability:'unavailable'});throw cause;}
      if(!capability.enabled)return;
      const eligibility=await step(()=>api.eligibility(scope.pharmacyId,payload));
      if(!eligibility.purchase_required){
        publish({notice:'Internal staff recruitment is free. Use the posting action to submit the exact staff-only advertisement.'});
        return;
      }
      const privatePayload=capturePrivatePostingDraft(draft);
      const previous=saved ?? record.savedDraft ?? null;
      const body=record.draftWrite ?? {id:previous?.id??options.newKey(),pharmacy_id:scope.pharmacyId,
        expected_revision:previous?.revision??0,payload:privatePayload};
      await step(()=>persist(current,latest=>{
        if(latest.pending||latest.purchaseId)throw new Error('Another view has an existing purchase. Recover it first.');
        if(latest.draftWrite&&!same(latest.draftWrite,body))throw new Error('A different draft save is still unresolved. Retry its saved request.');
        return {...latest,draftWrite:body};
      }));
      let row:PrivatePostingDraft;
      try{row=await step(()=>options.drafts.save(body));}
      catch(cause){
        if(code(cause)!==409)throw cause;
        const latest=await step(()=>options.drafts.get(body.id));
        if(latest.id!==body.id||latest.pharmacy_id!==scope.pharmacyId||!Number.isSafeInteger(latest.revision)||latest.revision<1)throw cause;
        await step(()=>persist(current,previous=>{
          if(!same(previous.draftWrite,body))throw new Error('The saved draft request changed. Refresh before continuing.');
          return {...previous,draftWrite:null,savedDraft:latest};
        }));
        options.onDraftSaved?.(latest);
        throw new Error('The saved private draft changed. Your visible form is kept. Review again to save it against the current draft revision.');
      }
      if(row.id!==body.id||row.pharmacy_id!==scope.pharmacyId||!Number.isSafeInteger(row.revision)||row.revision<1||!same(row.payload,body.payload)) throw new Error('The saved draft could not be verified. No purchase was created.');
      await step(()=>persist(current,latest=>({...latest,draftWrite:null,savedDraft:row})));
      options.onDraftSaved?.(row);
      if(!same(body.payload,privatePayload))throw new Error('Your earlier draft was recovered. Review again to save the newer form before checking its price.');
      const currentDraft=await step(()=>options.drafts.get(row.id));
      if(currentDraft.pharmacy_id!==scope.pharmacyId||currentDraft.revision!==row.revision||!same(currentDraft.payload,row.payload)) throw new Error('The private draft changed on another device. Review it before paying.');
      const quote=await step(()=>api.quote({pharmacy_id:scope.pharmacyId,draft_id:row.id,draft_revision:row.revision,posting_payload:clone(payload)}));
      quotedRequest=clone(payload);
      publish({quote,reviewedPayload:clone(quote.posting_payload),formSignature:signature});
    });},
    confirm(signature:string,quoteToken:string){return run(async(current,step)=>{
      const quote=state.quote,payload=quotedRequest;
      if(!quote||!payload||quoteToken!==quote.quote_token||signature!==state.formSignature||signature!==options.getFormSignature()||!options.isApplicable()) throw new Error('The posting changed. Review its current price and terms again.');
      if(Date.parse(quote.expires_at)<=Date.now())throw new Error('The quoted terms expired. Review the current posting terms again.');
      const pending:PendingPostingPurchase={kind:'create',quote:clone(quote),body:{pharmacy_id:scope.pharmacyId,
        draft_id:quote.draft_id,draft_revision:quote.draft_revision,posting_payload:clone(payload),quote_token:quote.quote_token,
        request_key:options.newKey(),platform:scope.platform,surface:scope.surface}};
      await step(()=>persist(current,previous=>{
        if(previous.pending||previous.purchaseId)throw new Error('A saved purchase already exists. Recover it before continuing.');
        return {...previous,pending};
      }));
      showPendingReview(pending);
      if(signature!==options.getFormSignature()||!options.isApplicable())throw new Error('Your form changed while saving the request. Review the retained posting before retrying that exact request.');
      // A committed create receipt never opens a provider URL. Opening payment
      // is a separate explicit action after an authorized GET below.
      const purchase=await step(()=>api.create(pending.body));verifyPending(pending,purchase);
      await step(()=>persist(current,previous=>{
        if(previous.pending?.body.request_key!==pending.body.request_key)throw new Error('The saved request changed. Refresh it.');
        return {...previous,pending:null,purchaseId:purchase.id};
      }));
      publish({purchase:scoped(purchase),quote:null,reviewedPayload:null,formSignature:null});
    });},
    retryPending(){return run(async(current,step)=>{
      record=await step(()=>store.load());showRecord();const pending=record.pending;
      if(!pending)throw new Error('There is no saved request to retry. Refresh the purchase.');
      const result=await step(()=>pending.kind==='create'?api.create(pending.body):api.replace(pending.purchaseId,pending.body));
      verifyPending(pending,result);
      await step(()=>persist(current,previous=>{
        if(previous.pending?.body.request_key!==pending.body.request_key)throw new Error('The saved request changed. Refresh it.');
        return {...previous,pending:null,purchaseId:result.id};
      }));
      publish({purchase:scoped(await step(()=>api.get(result.id))),quote:null,reviewedPayload:null,formSignature:null});
    });},
    resolvePending(){return run(async(current,step)=>{
      record=await step(()=>store.load());showRecord();const pending=record.pending;
      if(!pending||pending.kind!=='create')throw new Error('Check the existing purchase status to resolve this payment attempt.');
      const resolution=await step(()=>api.resolve(pending.body));
      if(resolution.request_key!==pending.body.request_key)throw new Error('The resolution belongs to a different request. Keep the saved request.');
      if(resolution.resolution==='committed')verifyPending(pending,resolution.purchase);
      else if(resolution.reason!=='POSTING_QUOTE_EXPIRED'||Date.parse(resolution.expires_at)!==Date.parse(pending.quote.expires_at))
        throw new Error('The saved request could not be conclusively resolved. Keep it and check again.');
      await step(()=>persist(current,previous=>{
        if(previous.pending?.kind!=='create'||!same(previous.pending,pending))throw new Error('The saved request changed. Refresh it before continuing.');
        return {...previous,pending:null,purchaseId:resolution.resolution==='committed'?resolution.purchase.id:null};
      }));
      publish({quote:null,reviewedPayload:null,formSignature:null,purchase:resolution.resolution==='committed'
        ?scoped(await step(()=>api.get(resolution.purchase.id))):null,
        notice:resolution.resolution==='not_committed'?'The server confirmed that the expired request did not create a purchase. Your draft is kept. Review the current posting price and terms before continuing.':''});
    });},
    resume(expected:PostingPurchaseSelection){return run(async(_current,step)=>{
      const displayed=selected(expected);
      if(!displayed?.attempt||state.hasPendingRequest)throw new Error('Resolve the saved posting request before opening payment.');
      const fresh=scoped(await step(()=>api.get(displayed.id)));publish({purchase:fresh});
      if(!same(postingPurchaseSelection(fresh),expected))throw new Error('The payment attempt or retained terms changed. Review the current purchase before opening it.');
      if(fresh.payment_state!=='unpaid'||fresh.publication_state!=='pending'||!['prepared','open','unknown'].includes(fresh.attempt?.state??''))throw new Error('A new payment cannot be opened for this purchase. Check its current status.');
      const resumed=await step(()=>api.resume(fresh.id,fresh.attempt!.id));publish({purchase:scoped(resumed)});
      if(!resumed.attempt?.checkout_url)throw new Error('Payment is not available to open. Refresh the purchase status.');
      await step(async()=>options.openCheckout(resumed.attempt!.checkout_url!));
    });},
    expire(expected:PostingPurchaseSelection){return run(async(_current,step)=>{
      const displayed=selected(expected);
      if(!displayed?.attempt||state.hasPendingRequest)throw new Error('Resolve the saved request before changing its payment attempt.');
      const fresh=scoped(await step(()=>api.get(displayed.id)));publish({purchase:fresh});
      if(!same(postingPurchaseSelection(fresh),expected))throw new Error('The payment attempt or retained terms changed. Review it again.');
      if(fresh.payment_state!=='unpaid'||fresh.publication_state!=='pending')throw new Error('A paid or reconciled purchase cannot be expired here.');
      if(fresh.attempt?.state==='expired')return;
      publish({purchase:scoped(await step(()=>api.expire(fresh.id,fresh.attempt!.id)))});
    });},
    replace(expected:PostingPurchaseSelection){return run(async(current,step)=>{
      const displayed=selected(expected),reviewedPolicyHash=expected.policyHash;
      if(!displayed?.attempt||state.hasPendingRequest)throw new Error('Resolve the saved request before starting another attempt.');
      const fresh=scoped(await step(()=>api.get(displayed.id)));publish({purchase:fresh});
      if(fresh.attempt?.id!==displayed.attempt.id||fresh.policy_hash!==reviewedPolicyHash||fresh.payment_state!=='unpaid'
          ||fresh.publication_state!=='pending'||fresh.attempt?.state!=='expired')throw new Error('A new attempt requires a verified expired, unpaid purchase and its current reviewed terms.');
      const pending:PendingPostingPurchase={kind:'replacement',purchaseId:fresh.id,body:{expired_attempt_id:fresh.attempt.id,
        request_key:options.newKey(),reviewed_policy_hash:reviewedPolicyHash}};
      await step(()=>persist(current,previous=>{if(previous.pending||previous.purchaseId!==fresh.id)throw new Error('The saved purchase changed. Refresh it first.');return {...previous,pending};}));
      const result=await step(()=>api.replace(fresh.id,pending.body));verifyPending(pending,result);
      await step(()=>persist(current,previous=>{
        if(previous.pending?.body.request_key!==pending.body.request_key)throw new Error('The saved request changed. Refresh it.');
        return {...previous,pending:null,purchaseId:result.id};
      }));
      publish({purchase:scoped(result)});
    });},
    recoverPublication(expected:PostingPurchaseSelection){return run(async(_current,step)=>{
      const displayed=selected(expected);
      if(state.hasPendingRequest)throw new Error('Resolve the saved request first.');
      const fresh=scoped(await step(()=>api.get(displayed.id)));publish({purchase:fresh});
      if(!same(postingPurchaseSelection(fresh),expected)||fresh.shift_id||fresh.publication_refund)
        throw new Error('The posting or refund state changed. Review the current purchase.');
      publish({purchase:scoped(await step(()=>api.recoverPublication(fresh.id,expected.policyHash)))});
    });},
    prepareRefund(expected:PostingPurchaseSelection,reason:string){return run(async(_current,step)=>{
      const displayed=selected(expected);
      if(state.hasPendingRequest)throw new Error('Resolve the saved request first.');
      const fresh=scoped(await step(()=>api.get(displayed.id)));publish({purchase:fresh});
      if(!same(postingPurchaseSelection(fresh),expected)||fresh.shift_id||fresh.reconciliation_reason!=='PUBLICATION_REVIEW_REQUIRED')
        throw new Error('Only an unresolved paid system publication failure can be reviewed for this refund.');
      publish({purchase:scoped(await step(()=>api.prepareRefund(fresh.id,{request_key:options.newKey(),
        reviewed_policy_hash:expected.policyHash,reason:reason.trim()})))});
    });},
    submitRefund(expected:PostingPurchaseSelection,refundId:string){return run(async(_current,step)=>{
      const displayed=selected(expected);
      if(state.hasPendingRequest)throw new Error('Resolve the saved request first.');
      const fresh=scoped(await step(()=>api.get(displayed.id)));publish({purchase:fresh});
      if(!same(postingPurchaseSelection(fresh),expected)||fresh.publication_refund?.id!==refundId||fresh.shift_id)
        throw new Error('The retained refund changed. Review its current details.');
      publish({purchase:scoped(await step(()=>api.submitRefund(fresh.id,refundId)))});
    });},
    startAnother(expected:PostingPurchaseSelection){return run(async(current,step)=>{
      const displayed=selected(expected);
      if(state.hasPendingRequest)throw new Error('Resolve the saved request before starting another post.');
      const fresh=scoped(await step(()=>api.get(displayed.id)));publish({purchase:fresh});
      if(!((fresh.payment_state==='paid'&&fresh.publication_state==='published')
          ||(fresh.payment_state==='refunded'&&fresh.publication_refund?.state==='succeeded')
          ||(fresh.payment_state==='unpaid'&&fresh.publication_state==='pending'&&fresh.attempt?.state==='expired')))throw new Error('Finish or verify expiry of this purchase before starting another post.');
      await step(()=>persist(current,previous=>{
        if(previous.pending||previous.purchaseId!==fresh.id)throw new Error('The saved purchase changed. Refresh it.');
        return {...previous,purchaseId:null,pending:null,draftWrite:null,savedDraft:null};
      }));
      publish({purchase:null,quote:null,reviewedPayload:null,formSignature:null,hasRecovery:false});return true;
    });},
  };
  return actions;
}
export type PostingPurchaseController=ReturnType<typeof createPostingPurchaseController>;

import { capturePrivatePostingDraft, type PrivatePostingDraft, type PrivatePostingDraftWrite } from '../shifts/privateDrafts';
import type { ShiftPostingDraft } from '../shifts/postingDraft';
import { isPostingPurchaseId } from './postingPurchases';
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
  freshCopyDraftId?:string;
}) {
  const {scope,api,store,freshCopyDraftId}=options;
  const isFreshCopy=freshCopyDraftId!==undefined;
  let state=blank(), active=false, epoch=0, busy=false;
  let record:PostingPurchaseRecovery|null=null;
  let copySavedDraft:PrivatePostingDraft|null=null, copyManualDraft:PrivatePostingDraft|null=null, copyPurchaseId:string|null=null;
  let copyDraftConflict=false;
  let quotedRequest:Record<string,unknown>|null=null;
  const listeners=new Set<(next:PostingPurchaseView)=>void>();
  const publish=(patch:Partial<PostingPurchaseView>)=>{state={...state,...patch};for(const listener of listeners) listener(state);};
  const scoped=(value:PostingPurchaseStatus)=>{
    if(value.pharmacy_id!==scope.pharmacyId) throw new Error('The purchase belongs to a different pharmacy. Select its authorized workspace.');
    if(isFreshCopy&&value.draft_id!==freshCopyDraftId)throw reviewEarlier();
    return withoutUrl(value);
  };
  const ownsPending=(pending:PendingPostingPurchase)=>pending.kind==='create'
    ? pending.body.draft_id===freshCopyDraftId : pending.purchaseId===copyPurchaseId;
  const foreignRecovery=(retained:PostingPurchaseRecovery)=>isFreshCopy && (
    !!retained.pending&&!ownsPending(retained.pending) || !!retained.purchaseId&&retained.purchaseId!==copyPurchaseId
    || !!retained.draftWrite&&retained.draftWrite.id!==freshCopyDraftId
  );
  const reviewEarlier=()=>new Error('Review your earlier posting purchase or unresolved draft outside this fresh copy before continuing.');
  const checkCopyRecovery=(retained:PostingPurchaseRecovery)=>{
    if(isFreshCopy&&!isPostingPurchaseId(freshCopyDraftId))throw new Error('Start the copy again to create a new private draft.');
    if(foreignRecovery(retained))throw reviewEarlier();
  };
  const showRecord=()=>{
    const pending=record?.pending, isForeign=!!record&&foreignRecovery(record);
    const showPending=!!pending&&(!isFreshCopy||(!isForeign&&ownsPending(pending)));
    publish({hasPendingRequest:showPending,
      hasRecovery:!!record&&(!!(record.pending||record.purchaseId)||isForeign||copyDraftConflict),
      ...(!showPending?{pendingReview:null}:{})});
  };
  const checkCopyWrite=(latest:PostingPurchaseRecovery,observed:PostingPurchaseRecovery,write:PrivatePostingDraftWrite|null)=>{
    if(!isFreshCopy)return;
    if(latest.pending||latest.purchaseId||!same(latest.savedDraft,observed.savedDraft)||!same(latest.draftWrite,write))throw reviewEarlier();
  };
  const showPendingReview=(pending:PendingPostingPurchase)=>{
    if(pending.kind==='create')publish({pendingReview:{policy:clone(pending.quote.policy),postingPayload:clone(pending.quote.posting_payload)}});
  };
  async function requireCopyPendingAuthority(pending:PendingPostingPurchase,step:<R>(operation:()=>Promise<R>)=>Promise<R>) {
    if(!isFreshCopy)return;
    publish({hasPendingRequest:false,pendingReview:null});
    if(!ownsPending(pending))throw reviewEarlier();
    if(pending.kind==='create') {
      const row=await step(()=>options.drafts.get(pending.body.draft_id));
      if(row.id!==freshCopyDraftId||row.pharmacy_id!==scope.pharmacyId||row.revision!==pending.body.draft_revision
          ||(copySavedDraft&&!same(copySavedDraft,row)))throw reviewEarlier();
    } else {
      const purchase=scoped(await step(()=>api.get(pending.purchaseId)));
      if(purchase.id!==pending.purchaseId)throw reviewEarlier();
    }
    publish({hasPendingRequest:true});
    showPendingReview(pending);
  }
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
      if(isFreshCopy) {
        // Opening a fresh copy is not permission to resolve another form's
        // retained commands or discover its purchases.
        checkCopyRecovery(record);
        if(copyDraftConflict)throw reviewEarlier();
        if(locator.kind==='purchase'&&locator.purchaseId!==copyPurchaseId) {
          publish({hasRecovery:true});throw reviewEarlier();
        }
        if(record.pending)await requireCopyPendingAuthority(record.pending,step);
        if(record.purchaseId) {
          const purchase=scoped(await step(()=>api.get(record!.purchaseId!)));
          publish({purchase,capability:'enabled'});
        }
        return;
      }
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
      if(isFreshCopy)throw reviewEarlier();
      const before=more?state.nextBefore:null;
      if(more&&!before)return;
      const page=await step(()=>api.list(scope.pharmacyId,before?{before}:{}));
      const rows=more?[...state.purchases,...page.results]:page.results;
      publish({purchases:[...new Map(rows.map(row=>[row.id,row])).values()],nextBefore:page.next_before,discoveryLoaded:true});
    });},
    select(id:string){return run(async(current,step)=>{
      if(isFreshCopy)throw reviewEarlier();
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
        checkCopyRecovery(record);
        if(record.pending||record.purchaseId||options.getReturn().kind!=='none') throw new Error('Recover the existing posting purchase before submitting another post.');
        publish({capability:'checking'});
        try{
          const capability=await step(()=>api.capability());publish({capability:capability.enabled?'enabled':'disabled'});
          if(!capability.enabled){
            if(isFreshCopy&&record.draftWrite)throw reviewEarlier();
            return true;
          }
          if(!payload)return false;
          const eligibility=await step(()=>api.eligibility(scope.pharmacyId,payload));
          if(!eligibility.purchase_required){
            if(isFreshCopy&&record.draftWrite)throw reviewEarlier();
            publish({notice:'Internal staff recruitment is free. The server will recheck the exact audience when you post.'});
          }
          return !eligibility.purchase_required;
        }
        catch(cause){publish({capability:'unavailable'});throw cause;}
      });
      return result===true;
    },
    review(draft:ShiftPostingDraft,payload:Record<string,unknown>,signature:string,saved?:PrivatePostingDraft|null){return run(async(current,step)=>{
      quotedRequest=null;
      publish({quote:null,reviewedPayload:null,formSignature:null});
      if(isFreshCopy&&copyDraftConflict)throw reviewEarlier();
      record=await step(()=>store.load());showRecord();
      checkCopyRecovery(record);
      if(record.pending||record.purchaseId||options.getReturn().kind!=='none') throw new Error('Recover the existing purchase before reviewing another posting.');
      const observed=record;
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
      let body:PrivatePostingDraftWrite;
      if(isFreshCopy) {
        // A harmless old saved draft stays a distinct server row. Only a
        // revision already verified by this copy can be updated.
        let previousCopy=copySavedDraft;
        // A lost response may already have advanced the server revision.
        // Retry the exact body from the previously verified manual revision.
        if(copyManualDraft&&observed.draftWrite?.expected_revision===copyManualDraft.revision)previousCopy=copyManualDraft;
        if(saved&&saved.id===freshCopyDraftId&&!same(saved,previousCopy)) {
          if(saved.pharmacy_id!==scope.pharmacyId||!Number.isSafeInteger(saved.revision)||saved.revision<1
              ||(copySavedDraft&&saved.revision<copySavedDraft.revision)||observed.draftWrite)throw reviewEarlier();
          const serverDraft=await step(()=>options.drafts.get(freshCopyDraftId));
          if(!same(serverDraft,saved))throw reviewEarlier();
          copyManualDraft=clone(serverDraft);
          previousCopy=copyManualDraft;
        }
        if((copySavedDraft||observed.savedDraft?.id===freshCopyDraftId)
            &&!same(observed.savedDraft,copySavedDraft)&&!same(observed.savedDraft,previousCopy))throw reviewEarlier();
        const proposed={id:freshCopyDraftId,pharmacy_id:scope.pharmacyId,
          expected_revision:previousCopy?.revision??0,payload:privatePayload};
        if(observed.draftWrite&&!same(observed.draftWrite,proposed))throw reviewEarlier();
        body=observed.draftWrite??proposed;
      } else {
        const previous=saved ?? observed.savedDraft ?? null;
        body=observed.draftWrite ?? {id:previous?.id??options.newKey(),pharmacy_id:scope.pharmacyId,
          expected_revision:previous?.revision??0,payload:privatePayload};
      }
      await step(()=>persist(current,latest=>{
        checkCopyWrite(latest,observed,observed.draftWrite);
        if(latest.pending||latest.purchaseId)throw new Error('Another view has an existing purchase. Recover it first.');
        if(latest.draftWrite&&!same(latest.draftWrite,body))throw new Error('A different draft save is still unresolved. Retry its saved request.');
        return {...latest,draftWrite:body};
      }));
      let row:PrivatePostingDraft;
      try{row=await step(()=>options.drafts.save(body));}
      catch(cause){
        if(code(cause)!==409)throw cause;
        const draftErrorCode=cause&&typeof cause==='object'&&'payload' in cause&&cause.payload
          &&typeof cause.payload==='object'&&'code' in cause.payload ? cause.payload.code : undefined;
        // Parent scope contention is retryable without losing the same saved
        // request. Neither a quote nor another draft may replace that request.
        if(draftErrorCode==='DRAFT_SCOPE_BUSY')throw cause;
        if(isFreshCopy){
          // An exact retry already replays server success. A 409 means the
          // competing revision must not become authority for this form.
          copyDraftConflict=true;
          showRecord();
          // The drafts API's definitive DRAFT_CHANGED branch makes no write.
          // Only clear that exact rejected command, never a replacement from
          // another view or any other/uncertain transport response.
          if(draftErrorCode==='DRAFT_CHANGED'){
            await step(()=>persist(current,latest=>{
              checkCopyWrite(latest,observed,body);
              return {...latest,draftWrite:null};
            }));
          }
          throw reviewEarlier();
        }
        if(draftErrorCode!=='DRAFT_CHANGED')throw cause;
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
      if(isFreshCopy&&row.revision!==body.expected_revision+1)throw new Error('The copy draft revision could not be verified. No purchase was created.');
      await step(()=>persist(current,latest=>{
        checkCopyWrite(latest,observed,body);
        return {...latest,draftWrite:null,savedDraft:row};
      }));
      if(isFreshCopy)copySavedDraft=row;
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
        if(isFreshCopy&&(quote.draft_id!==freshCopyDraftId||quote.draft_revision!==copySavedDraft?.revision
            ||!same(previous.savedDraft,copySavedDraft)||previous.draftWrite))throw reviewEarlier();
        return {...previous,pending};
      }));
      showPendingReview(pending);
      if(signature!==options.getFormSignature()||!options.isApplicable())throw new Error('Your form changed while saving the request. Review the retained posting before retrying that exact request.');
      // A committed create receipt never opens a provider URL. Opening payment
      // is a separate explicit action after an authorized GET below.
      const purchase=await step(()=>api.create(pending.body));verifyPending(pending,purchase);
      if(isFreshCopy)copyPurchaseId=purchase.id;
      await step(()=>persist(current,previous=>{
        if(previous.pending?.body.request_key!==pending.body.request_key)throw new Error('The saved request changed. Refresh it.');
        return {...previous,pending:null,purchaseId:purchase.id};
      }));
      publish({purchase:scoped(purchase),quote:null,reviewedPayload:null,formSignature:null});
    });},
    retryPending(){return run(async(current,step)=>{
      record=await step(()=>store.load());showRecord();const pending=record.pending;
      checkCopyRecovery(record);
      if(!pending)throw new Error('There is no saved request to retry. Refresh the purchase.');
      await requireCopyPendingAuthority(pending,step);
      const result=await step(()=>pending.kind==='create'?api.create(pending.body):api.replace(pending.purchaseId,pending.body));
      verifyPending(pending,result);
      if(isFreshCopy)copyPurchaseId=result.id;
      await step(()=>persist(current,previous=>{
        if(previous.pending?.body.request_key!==pending.body.request_key)throw new Error('The saved request changed. Refresh it.');
        return {...previous,pending:null,purchaseId:result.id};
      }));
      publish({purchase:scoped(await step(()=>api.get(result.id))),quote:null,reviewedPayload:null,formSignature:null});
    });},
    resolvePending(){return run(async(current,step)=>{
      record=await step(()=>store.load());showRecord();const pending=record.pending;
      checkCopyRecovery(record);
      if(!pending||pending.kind!=='create')throw new Error('Check the existing purchase status to resolve this payment attempt.');
      await requireCopyPendingAuthority(pending,step);
      const resolution=await step(()=>api.resolve(pending.body));
      if(resolution.request_key!==pending.body.request_key)throw new Error('The resolution belongs to a different request. Keep the saved request.');
      if(resolution.resolution==='committed')verifyPending(pending,resolution.purchase);
      else if(resolution.reason!=='POSTING_QUOTE_EXPIRED'||Date.parse(resolution.expires_at)!==Date.parse(pending.quote.expires_at))
        throw new Error('The saved request could not be conclusively resolved. Keep it and check again.');
      if(isFreshCopy&&resolution.resolution==='committed')copyPurchaseId=resolution.purchase.id;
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
        if(isFreshCopy&&(previous.draftWrite||!same(previous.savedDraft,copySavedDraft)))throw reviewEarlier();
        return {...previous,purchaseId:null,pending:null,draftWrite:null,savedDraft:null};
      }));
      publish({purchase:null,quote:null,reviewedPayload:null,formSignature:null,hasRecovery:false});return true;
    });},
  };
  return actions;
}
export type PostingPurchaseController=ReturnType<typeof createPostingPurchaseController>;

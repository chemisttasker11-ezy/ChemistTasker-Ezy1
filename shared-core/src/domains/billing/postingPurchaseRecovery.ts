import type { PitchIntentLock, PitchIntentStorage } from '../talent/pendingPitch';
import type { PrivatePostingDraft, PrivatePostingDraftWrite } from '../shifts/privateDrafts';
import { isPostingPurchaseId, validatePostingPurchaseQuote, type PostingPurchaseCreate,
  type PostingPurchasePlatform, type PostingPurchaseQuote, type PostingPurchaseReplacement,
  type PostingPurchaseSurface } from './postingPurchases';

export interface PostingPurchaseScope {
  environment: string; userId: string | number; pharmacyId: number;
  platform: PostingPurchasePlatform; surface: PostingPurchaseSurface;
}
export type PendingPostingPurchase =
  | { kind:'create'; body:PostingPurchaseCreate; quote:PostingPurchaseQuote }
  | { kind:'replacement'; purchaseId:string; body:PostingPurchaseReplacement };
export interface PostingPurchaseRecovery {
  version:1; scope:string; purchaseId:string|null; pending:PendingPostingPurchase|null;
  draftWrite:PrivatePostingDraftWrite|null; savedDraft:PrivatePostingDraft|null;
}
const object = (value: unknown): value is Record<string, any> => !!value && typeof value==='object' && !Array.isArray(value);
const integer = (value: unknown, minimum=1) => Number.isSafeInteger(value) && Number(value)>=minimum;
const corrupt = ():never => { throw new Error('Your saved posting request could not be read safely. Review your existing purchases before continuing.'); };
const requireCurrent = (current:()=>boolean) => { if (!current()) throw new Error('Your account or workspace changed. Reopen the posting purchase to continue.'); };
export function postingPurchaseStorageScope(scope:PostingPurchaseScope):string {
  if (!scope.environment || !String(scope.userId) || !integer(scope.pharmacyId)
      || !['web','mobile'].includes(scope.platform) || !['owner','organization','admin'].includes(scope.surface)) return corrupt();
  return `posting.purchase:v1:${JSON.stringify([scope.environment,String(scope.userId),scope.pharmacyId,scope.surface,scope.platform])}`;
}

export function validatePostingPurchaseRecovery(scope: PostingPurchaseScope, value: unknown): PostingPurchaseRecovery {
  const key = postingPurchaseStorageScope(scope);
    if (!object(value) || value.version!==1 || value.scope!==key || !(value.purchaseId===null || isPostingPurchaseId(value.purchaseId))) return corrupt();
    if(Object.keys(value).sort().join(',')!==['version','scope','purchaseId','pending','draftWrite','savedDraft'].sort().join(','))return corrupt();
    const pending=value.pending;
    if (pending!==null) {
      if (!object(pending) || !object(pending.body) || !isPostingPurchaseId(pending.body.request_key)) return corrupt();
      if (pending.kind==='create') {
        if(Object.keys(pending).sort().join(',')!==['kind','body','quote'].sort().join(','))return corrupt();
        const body=pending.body;
        if (body.pharmacy_id!==scope.pharmacyId || body.platform!==scope.platform || body.surface!==scope.surface
            || !isPostingPurchaseId(body.draft_id) || !integer(body.draft_revision) || !object(body.posting_payload)
            || body.posting_payload.pharmacy!==scope.pharmacyId || !['FULL_TIME','PART_TIME'].includes(body.posting_payload.employment_type)
            || typeof body.quote_token!=='string'
            || Object.keys(body).sort().join(',')!==['pharmacy_id','draft_id','draft_revision','posting_payload','quote_token','request_key','platform','surface'].sort().join(',')) return corrupt();
        const quote=validatePostingPurchaseQuote(pending.quote);
        if (quote.quote_token!==body.quote_token || quote.pharmacy_id!==scope.pharmacyId
            || quote.draft_id!==body.draft_id || quote.draft_revision!==body.draft_revision) return corrupt();
      } else if (pending.kind==='replacement') {
        if(Object.keys(pending).sort().join(',')!==['kind','body','purchaseId'].sort().join(','))return corrupt();
        if (!isPostingPurchaseId(pending.purchaseId) || !isPostingPurchaseId(pending.body.expired_attempt_id)
            || typeof pending.body.reviewed_policy_hash!=='string' || !/^[a-f0-9]{64}$/.test(pending.body.reviewed_policy_hash)
            || Object.keys(pending.body).sort().join(',')!==['expired_attempt_id','request_key','reviewed_policy_hash'].sort().join(',')) return corrupt();
      } else return corrupt();
    }
    for (const [field,revision] of [['draftWrite','expected_revision'],['savedDraft','revision']] as const) {
      const row=value[field];
      if (row!==null && (!object(row) || !isPostingPurchaseId(row.id) || row.pharmacy_id!==scope.pharmacyId
          || !integer(row[revision],revision==='expected_revision'?0:1) || !object(row.payload))) return corrupt();
    }
    return value as PostingPurchaseRecovery;
}

/** Exact command bodies survive a lost response; a cached URL or status never becomes payment authority. */
export function createPostingPurchaseRecoveryStore(options:{
  scope:PostingPurchaseScope; storage:PitchIntentStorage; lock:PitchIntentLock;
}) {
  const {scope,storage,lock}=options, key=postingPurchaseStorageScope(scope);
  const empty=():PostingPurchaseRecovery=>({version:1,scope:key,purchaseId:null,pending:null,draftWrite:null,savedDraft:null});
  const validate = (value: unknown) => validatePostingPurchaseRecovery(scope, value);
  const read=async()=>{
    const raw=await storage.getItem(key);
    if(raw===null) return empty();
    try { return validate(JSON.parse(raw)); } catch { return corrupt(); }
  };
  return {
    key, load:read,
    async update(current:()=>boolean, change:(previous:PostingPurchaseRecovery)=>PostingPurchaseRecovery) {
      return lock(key,async()=>{
        requireCurrent(current);
        const previous=await read(); requireCurrent(current);
        const next=validate(change(previous));
        const bytes=JSON.stringify(next);
        if(bytes.length>1024*1024) throw new Error('This saved posting request is too large. Keep your draft and contact support.');
        requireCurrent(current); await storage.setItem(key,bytes); requireCurrent(current);
        const stored=await storage.getItem(key); requireCurrent(current);
        if(stored!==bytes) throw new Error('Your posting request could not be saved safely. No new payment has been opened.');
        return validate(JSON.parse(bytes));
      });
    },
  };
}
export type PostingPurchaseRecoveryStore = ReturnType<typeof createPostingPurchaseRecoveryStore>;

export function createBrowserPostingPurchaseRecoveryStore(scope:PostingPurchaseScope) {
  return createPostingPurchaseRecoveryStore({scope,storage:{
    getItem:async key=>window.localStorage.getItem(key),
    setItem:async(key,value)=>window.localStorage.setItem(key,value),
    removeItem:async key=>window.localStorage.removeItem(key),
  },lock:async(key,run)=>{
    if(!navigator.locks) throw new Error('This browser cannot safely retain a payment request. Use a supported browser before continuing.');
    return navigator.locks.request(key,run);
  }});
}

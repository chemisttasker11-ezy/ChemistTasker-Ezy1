import { fetchApi } from '../../transport/application';
import type { ApiClient } from '../../transport/client';

export type PostingPurchaseSurface = 'owner' | 'organization' | 'admin';
export type PostingPurchasePlatform = 'web' | 'mobile';
export interface PostingPurchaseAccount {
  billing_scope: 'owner' | 'organization'; owner_id: number | null; organization_id: number | null;
}
export interface PostingPurchasePolicy {
  version: string; amount_cents: number; currency: 'aud'; charging_unit: string;
  entitlement: Record<string, unknown>; later_fee_terms: string; publication_terms: string;
  refund_resolution_terms: string; lifecycle_terms: string; subscriber_trial_terms: string;
}
export interface PostingPurchaseDraft {
  pharmacy_id: number; draft_id: string; draft_revision: number; posting_payload: Record<string, unknown>;
}
export interface PostingPurchaseQuote {
  quote_token: string; expires_at: string; pharmacy_id: number; draft_id: string; draft_revision: number;
  payload_hash: string; billing_account: PostingPurchaseAccount; policy: PostingPurchasePolicy;
  posting_payload: Record<string,unknown>;
}
export interface PostingPurchaseCreate extends PostingPurchaseDraft {
  quote_token: string; request_key: string; platform: PostingPurchasePlatform; surface: PostingPurchaseSurface;
}
export interface PostingPurchaseReplacement {
  expired_attempt_id: string; request_key: string; reviewed_policy_hash: string;
}
export interface PostingPurchaseAttempt {
  id: string; state: 'prepared' | 'open' | 'unknown' | 'expired' | 'paid'; expires_at: string | null;
  /** Present only on the response to an explicit resume command. Never persisted by clients. */
  checkout_url?: string;
}
export interface RecruitmentEntitlement {
  vacancy_count:number; filled_vacancies:number; published_at:string|null;
  advertising_expires_at:string|null; advertisement_expired:boolean;
}
export interface PublicationFailureRefund {
  id:string; state:'prepared'|'unknown'|'submitted'|'succeeded'|'review';
  amount_cents:number; reason:string; created_at:string;
}
export interface PostingPurchaseStatus {
  id: string; pharmacy_id: number; draft_id: string; draft_revision: number; payload_hash: string;
  billing_account: PostingPurchaseAccount; policy: PostingPurchasePolicy; policy_hash: string;
  amount_cents: number; currency: 'aud'; payment_state: 'unpaid' | 'paid' | 'reconciliation' | 'refunded';
  publication_state: 'pending' | 'published' | 'reconciliation'; shift_id: number | null;
  reconciliation_reason: string | null; attempt: PostingPurchaseAttempt | null;
  posting_payload: Record<string, unknown>;
  recruitment?:RecruitmentEntitlement;
  publication_refund?:PublicationFailureRefund|null;
}
export type PostingPurchaseListItem = Omit<PostingPurchaseStatus, 'posting_payload'>;
export interface PostingPurchasePage { results: PostingPurchaseListItem[]; next_before: string | null; }
export type PostingPurchaseResolution =
  | {resolution:'committed';request_key:string;request_fingerprint:string;purchase:PostingPurchaseStatus}
  | {resolution:'not_committed';request_key:string;request_fingerprint:string;reason:'POSTING_QUOTE_EXPIRED';expires_at:string};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const hash = /^[a-f0-9]{64}$/;
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const object = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
const date = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const digest = (value: unknown): value is string => typeof value === 'string' && hash.test(value);
const invalid = (): never => { throw new Error('The posting purchase could not be verified. Refresh before continuing.'); };
export const isPostingPurchaseId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
export function requirePostingPurchaseId(value: unknown): string { return isPostingPurchaseId(value) ? value : invalid(); }
const requirePharmacy = (value: unknown): number => positive(value) ? value : invalid();

function account(value: unknown): PostingPurchaseAccount {
  if (!object(value) || !['owner','organization'].includes(value.billing_scope)
      || !(value.owner_id === null || positive(value.owner_id))
      || !(value.organization_id === null || positive(value.organization_id))
      || (value.billing_scope === 'owner' && (!positive(value.owner_id) || value.organization_id !== null))
      || (value.billing_scope === 'organization' && !positive(value.organization_id))) return invalid();
  return { billing_scope:value.billing_scope, owner_id:value.owner_id, organization_id:value.organization_id };
}
function policy(value: unknown): PostingPurchasePolicy {
  if (!object(value) || !text(value.version) || !positive(value.amount_cents) || value.amount_cents > 9999999999
      || value.currency !== 'aud' || !object(value.entitlement) || !Object.keys(value.entitlement).length
      || ['charging_unit','later_fee_terms','publication_terms','refund_resolution_terms','lifecycle_terms','subscriber_trial_terms']
        .some(key => !text(value[key]))) return invalid();
  return { version:value.version, amount_cents:value.amount_cents, currency:'aud', entitlement:value.entitlement,
    charging_unit:value.charging_unit, later_fee_terms:value.later_fee_terms, publication_terms:value.publication_terms,
    refund_resolution_terms:value.refund_resolution_terms, lifecycle_terms:value.lifecycle_terms, subscriber_trial_terms:value.subscriber_trial_terms };
}
export function postingCheckoutUrl(value: unknown): string {
  if (typeof value !== 'string') return invalid();
  let url: URL;
  try { url = new URL(value); } catch { return invalid(); }
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com' || url.username || url.password || url.port) return invalid();
  return value;
}
export function validatePostingPurchaseQuote(value: unknown): PostingPurchaseQuote {
  if (!object(value) || !text(value.quote_token) || value.quote_token.length > 8192 || !date(value.expires_at)
      || !isPostingPurchaseId(value.draft_id) || !positive(value.draft_revision) || !digest(value.payload_hash)
      || !object(value.posting_payload)||value.posting_payload.pharmacy!==value.pharmacy_id
      || !['FULL_TIME','PART_TIME'].includes(value.posting_payload.employment_type)) return invalid();
  return { quote_token:value.quote_token, expires_at:value.expires_at, pharmacy_id:requirePharmacy(value.pharmacy_id),
    draft_id:value.draft_id, draft_revision:value.draft_revision, payload_hash:value.payload_hash,
    billing_account:account(value.billing_account), policy:policy(value.policy),posting_payload:value.posting_payload };
}
function status(value: unknown, detail: true, allowCheckout?: boolean): PostingPurchaseStatus;
function status(value: unknown, detail: false, allowCheckout?: boolean): PostingPurchaseListItem;
function status(value: unknown, detail: boolean, allowCheckout = false): PostingPurchaseStatus | PostingPurchaseListItem {
  if (!object(value) || !isPostingPurchaseId(value.id) || !isPostingPurchaseId(value.draft_id)
      || !positive(value.draft_revision) || !digest(value.payload_hash) || !digest(value.policy_hash)
      || !['unpaid','paid','reconciliation','refunded'].includes(value.payment_state)
      || !['pending','published','reconciliation'].includes(value.publication_state)
      || !(value.shift_id === null || positive(value.shift_id))
      || !(value.reconciliation_reason === null || typeof value.reconciliation_reason === 'string')
      || (detail && (!object(value.posting_payload) || value.posting_payload.pharmacy !== value.pharmacy_id
        || !['FULL_TIME','PART_TIME'].includes(value.posting_payload.employment_type)))) return invalid();
  const terms = policy(value.policy);
  if (value.amount_cents !== terms.amount_cents || value.currency !== terms.currency) return invalid();
  let attempt: PostingPurchaseAttempt | null = null;
  if (value.attempt !== null) {
    const row = value.attempt;
    if (!object(row) || !isPostingPurchaseId(row.id) || !['prepared','open','unknown','expired','paid'].includes(row.state)
        || !(row.expires_at === null || date(row.expires_at))) return invalid();
    attempt = { id:row.id, state:row.state, expires_at:row.expires_at };
    if (Object.prototype.hasOwnProperty.call(row,'checkout_url')) {
      if (!allowCheckout || row.state !== 'open' || value.payment_state !== 'unpaid' || value.publication_state !== 'pending') return invalid();
      attempt.checkout_url = postingCheckoutUrl(row.checkout_url);
    }
  }
  const result: PostingPurchaseListItem = { id:value.id, pharmacy_id:requirePharmacy(value.pharmacy_id), draft_id:value.draft_id,
    draft_revision:value.draft_revision, payload_hash:value.payload_hash, billing_account:account(value.billing_account), policy:terms,
    policy_hash:value.policy_hash, amount_cents:value.amount_cents, currency:'aud', payment_state:value.payment_state,
    publication_state:value.publication_state, shift_id:value.shift_id, reconciliation_reason:value.reconciliation_reason, attempt };
  if (value.recruitment !== undefined) {
    const row=value.recruitment;
    if (!object(row)||!positive(row.vacancy_count)||row.vacancy_count>1000
        ||row.vacancy_count!==terms.entitlement.vacancy_count||!Number.isSafeInteger(row.filled_vacancies)
        ||row.filled_vacancies<0||row.filled_vacancies>row.vacancy_count||typeof row.advertisement_expired!=='boolean'
        ||!((row.published_at===null&&row.advertising_expires_at===null)
          ||(date(row.published_at)&&date(row.advertising_expires_at)&&Date.parse(row.advertising_expires_at)>Date.parse(row.published_at)))) return invalid();
    if (value.publication_state==='published'&&!row.published_at) return invalid();
    result.recruitment={vacancy_count:row.vacancy_count,filled_vacancies:row.filled_vacancies,
      published_at:row.published_at,advertising_expires_at:row.advertising_expires_at,advertisement_expired:row.advertisement_expired};
  } else if (terms.version==='recruitment-20261201-v1') return invalid();
  if (value.publication_refund !== undefined) {
    const row=value.publication_refund;
    if (row===null) result.publication_refund=null;
    else {
      if (!object(row)||!isPostingPurchaseId(row.id)||!['prepared','unknown','submitted','succeeded','review'].includes(row.state)
          ||row.amount_cents!==terms.amount_cents||!text(row.reason)||row.reason.length>1000||!date(row.created_at)) return invalid();
      result.publication_refund={id:row.id,state:row.state,amount_cents:row.amount_cents,reason:row.reason,created_at:row.created_at};
    }
  }
  if (value.payment_state==='refunded'&&result.publication_refund?.state!=='succeeded') return invalid();
  if (detail) return { ...result, posting_payload:value.posting_payload };
  if (Object.prototype.hasOwnProperty.call(value,'posting_payload')) return invalid();
  return result;
}

/** Request-scoped clients may use this factory; Vite and Expo use their configured session below. */
export function createPostingPurchaseApi(client: Pick<ApiClient,'request'>) {
  const root = '/billing/posting-purchases/';
  const detail = (id: string) => root + encodeURIComponent(requirePostingPurchaseId(id)) + '/';
  return {
    async capability(): Promise<{ enabled:boolean }> {
      const value = await client.request<unknown>(root+'capability/');
      if (!object(value) || typeof value.enabled !== 'boolean') return invalid();
      return { enabled:value.enabled };
    },
    async eligibility(pharmacyId:number, postingPayload:Record<string,unknown>):Promise<{enabled:boolean;purchase_required:boolean;reason:string}> {
      requirePharmacy(pharmacyId);
      const value=await client.request<unknown>(root+'eligibility/',{method:'POST',body:{pharmacy_id:pharmacyId,posting_payload:postingPayload}});
      if(!object(value)||value.pharmacy_id!==pharmacyId||typeof value.enabled!=='boolean'
        ||typeof value.purchase_required!=='boolean'||!['internal_staff','external_advertising','feature_disabled'].includes(value.reason)
        ||(value.purchase_required&&(!value.enabled||value.reason!=='external_advertising'))) return invalid();
      return {enabled:value.enabled,purchase_required:value.purchase_required,reason:value.reason};
    },
    async recoverPublication(id:string, policyHash:string):Promise<PostingPurchaseStatus> {
      if(!digest(policyHash))return invalid();
      const result=status(await client.request(detail(id)+'recover-publication/',{method:'POST',body:{reviewed_policy_hash:policyHash}}),true);
      if(result.id!==id||result.policy_hash!==policyHash)return invalid();
      return result;
    },
    async prepareRefund(id:string, body:{request_key:string;reviewed_policy_hash:string;reason:string}):Promise<PostingPurchaseStatus> {
      requirePostingPurchaseId(body.request_key);
      if(!digest(body.reviewed_policy_hash)||!text(body.reason)||body.reason.trim().length<10||body.reason.length>1000)return invalid();
      const result=status(await client.request(detail(id)+'refund/',{method:'POST',body}),true);
      if(result.id!==id||result.policy_hash!==body.reviewed_policy_hash||!result.publication_refund)return invalid();
      return result;
    },
    async submitRefund(id:string, refundId:string):Promise<PostingPurchaseStatus> {
      requirePostingPurchaseId(refundId);
      const result=status(await client.request(detail(id)+'refund/submit/',{method:'POST',body:{refund_id:refundId}}),true);
      if(result.id!==id||result.publication_refund?.id!==refundId)return invalid();
      return result;
    },
    async quote(body: PostingPurchaseDraft): Promise<PostingPurchaseQuote> {
      requirePharmacy(body.pharmacy_id); requirePostingPurchaseId(body.draft_id);
      const result = validatePostingPurchaseQuote(await client.request(root+'quote/', { method:'POST', body }));
      if (result.pharmacy_id !== body.pharmacy_id || result.draft_id !== body.draft_id || result.draft_revision !== body.draft_revision) return invalid();
      return result;
    },
    async create(body: PostingPurchaseCreate): Promise<PostingPurchaseStatus> {
      requirePostingPurchaseId(body.request_key); requirePostingPurchaseId(body.draft_id); requirePharmacy(body.pharmacy_id);
      if (!positive(body.draft_revision) || !['web','mobile'].includes(body.platform) || !['owner','organization','admin'].includes(body.surface)) return invalid();
      const result = status(await client.request(root, { method:'POST', body }), true);
      if (result.pharmacy_id !== body.pharmacy_id || result.draft_id !== body.draft_id || result.draft_revision !== body.draft_revision) return invalid();
      return result;
    },
    async get(id: string): Promise<PostingPurchaseStatus> {
      const result = status(await client.request(detail(id)), true);
      if (result.id.toLowerCase() !== id.toLowerCase()) return invalid();
      return result;
    },
    async request(requestKey: string): Promise<PostingPurchaseStatus> {
      return status(await client.request(root+'requests/'+encodeURIComponent(requirePostingPurchaseId(requestKey))+'/'), true);
    },
    async resolve(body:PostingPurchaseCreate):Promise<PostingPurchaseResolution> {
      const key=requirePostingPurchaseId(body.request_key);
      const value=await client.request<unknown>(root+'requests/'+encodeURIComponent(key)+'/resolve/',{method:'POST',body});
      if(!object(value)||value.request_key!==key||!digest(value.request_fingerprint))return invalid();
      if(value.resolution==='committed')return {resolution:'committed',request_key:key,request_fingerprint:value.request_fingerprint,purchase:status(value.purchase,true)};
      if(value.resolution==='not_committed'&&value.reason==='POSTING_QUOTE_EXPIRED'&&date(value.expires_at))
        return {resolution:'not_committed',request_key:key,request_fingerprint:value.request_fingerprint,reason:'POSTING_QUOTE_EXPIRED',expires_at:value.expires_at};
      return invalid();
    },
    async list(pharmacyId: number, options: { before?:string; draft_id?:string } = {}): Promise<PostingPurchasePage> {
      const query: Record<string,string|number> = { pharmacy_id:requirePharmacy(pharmacyId) };
      if (options.before !== undefined) query.before=requirePostingPurchaseId(options.before);
      if (options.draft_id !== undefined) query.draft_id=requirePostingPurchaseId(options.draft_id);
      const value = await client.request<unknown>(root, { query });
      if (!object(value) || !Array.isArray(value.results) || value.results.length>25
          || !(value.next_before === null || isPostingPurchaseId(value.next_before))) return invalid();
      const results = value.results.map(row=>status(row,false));
      if (results.some(row=>row.pharmacy_id!==pharmacyId) || new Set(results.map(row=>row.id)).size!==results.length
          || (value.next_before !== null && (!results.length || results[results.length-1].id!==value.next_before))) return invalid();
      return { results, next_before:value.next_before };
    },
    async resume(id: string, attemptId: string): Promise<PostingPurchaseStatus> {
      const result = status(await client.request(detail(id)+'resume/', { method:'POST', body:{attempt_id:requirePostingPurchaseId(attemptId)} }), true, true);
      if (result.id!==id || result.attempt?.id!==attemptId) return invalid();
      return result;
    },
    async expire(id: string, attemptId: string): Promise<PostingPurchaseStatus> {
      const result = status(await client.request(detail(id)+'expire/', { method:'POST', body:{attempt_id:requirePostingPurchaseId(attemptId)} }), true);
      if (result.id!==id || result.attempt?.id!==attemptId) return invalid();
      return result;
    },
    async replace(id: string, body: PostingPurchaseReplacement): Promise<PostingPurchaseStatus> {
      requirePostingPurchaseId(body.expired_attempt_id); requirePostingPurchaseId(body.request_key);
      const result = status(await client.request(detail(id)+'attempts/', { method:'POST', body }), true);
      if (result.id!==id || result.attempt?.id===body.expired_attempt_id) return invalid();
      return result;
    },
  };
}
export type PostingPurchaseApi = ReturnType<typeof createPostingPurchaseApi>;
export const postingPurchases = createPostingPurchaseApi({ request:fetchApi });

export type PostingPurchaseReturn = { kind:'none' } | { kind:'invalid'; message:string }
  | { kind:'purchase'; purchaseId:string; pharmacyId:number; outcome:'returned'|'cancelled'|null };
/** URL values are locators only. Preserve duplicate/malformed scope as an error, never a fallback. */
export function parsePostingPurchaseReturn(values: { posting_purchase_id?:unknown; pharmacy_id?:unknown; posting_checkout?:unknown }): PostingPurchaseReturn {
  const present = (value:unknown) => value !== undefined && value !== null && !(Array.isArray(value) && value.length===0);
  if (!present(values.posting_purchase_id) && !present(values.posting_checkout)) return {kind:'none'};
  const single = (value:unknown):unknown => Array.isArray(value) ? value.length===1 ? value[0] : undefined : value;
  const id=single(values.posting_purchase_id), pharmacy=single(values.pharmacy_id), outcome=single(values.posting_checkout);
  if (!isPostingPurchaseId(id) || typeof pharmacy!=='string' || !/^[1-9]\d*$/.test(pharmacy) || !positive(Number(pharmacy))
      || (present(values.posting_checkout) && outcome!=='returned' && outcome!=='cancelled')) {
    return {kind:'invalid',message:'This posting payment link is incomplete or has an invalid pharmacy. Open your saved posting purchases to continue.'};
  }
  return {kind:'purchase',purchaseId:id,pharmacyId:Number(pharmacy),outcome:outcome==='returned'||outcome==='cancelled'?outcome:null};
}

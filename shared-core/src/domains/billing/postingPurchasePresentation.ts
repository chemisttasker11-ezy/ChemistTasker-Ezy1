import type { PostingPurchasePolicy, PostingPurchaseStatus } from './postingPurchases';
import { ROLE_LABELS, USER_ROLE_LABELS } from '../../constants/roles';
import { getShiftAudienceLevel } from '../shifts/audience';
const title=(key:string)=>key.replace(/_/g,' ').replace(/\b\w/g,letter=>letter.toUpperCase());
export function postingPurchaseValue(value:unknown):string {
  if(value===null||value===undefined)return 'Not specified';
  if(typeof value==='boolean')return value?'Yes':'No';
  if(Array.isArray(value))return value.length?value.map(postingPurchaseValue).join('; '):'None';
  if(typeof value==='object')return Object.entries(value).map(([key,item])=>`${title(key)}: ${postingPurchaseValue(item)}`).join('; ');
  return String(value);
}
export const postingPurchaseAmount=(policy:PostingPurchasePolicy)=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(policy.amount_cents/100)+' AUD';
export const postingPurchaseTerms=(policy:PostingPurchasePolicy)=>[
  ['Price',postingPurchaseAmount(policy)],['Charging unit',policy.charging_unit],['Included entitlement',
    policy.version==='recruitment-20261201-v1'
      ?`${policy.entitlement.vacancy_count} permanent ${policy.entitlement.vacancy_count===1?'vacancy':'vacancies'} · 30 days of advertising from first publication · no additional successful-hire platform fee`
      :postingPurchaseValue(policy.entitlement)],
  ['Later fees',policy.later_fee_terms],['Publication',policy.publication_terms],['Refunds and resolution',policy.refund_resolution_terms],
  ['Posting lifecycle',policy.lifecycle_terms],['Subscriptions and trials',policy.subscriber_trial_terms],
];
function snapshotValue(key:string,value:unknown):string {
  // Display only exact known codes. Never coerce, rewrite or default the retained facts.
  if(typeof value==='string') {
    if(key==='role_needed') {
      if(Object.prototype.hasOwnProperty.call(ROLE_LABELS,value))return ROLE_LABELS[value as keyof typeof ROLE_LABELS];
      if(value==='EXPLORER')return USER_ROLE_LABELS.EXPLORER;
    }
    if(key==='employment_type'&&value==='FULL_TIME')return 'Full-time';
    if(key==='employment_type'&&value==='PART_TIME')return 'Part-time';
    if(key==='visibility')return getShiftAudienceLevel(value)?.label??postingPurchaseValue(value);
  }
  return postingPurchaseValue(value);
}
export const postingPurchaseSnapshot=(payload:Record<string,unknown>)=>Object.entries(payload).map(([key,value])=>[title(key),snapshotValue(key,value)]);
export function postingPurchaseMessage(purchase:PostingPurchaseStatus):string {
  if(purchase.payment_state==='refunded')return 'The payment provider confirmed the publication-failure refund. This advertisement was not published.';
  if(purchase.publication_refund)return purchase.publication_refund.state==='review'
    ?'The retained refund needs billing review. No new refund or advertisement will be created here.'
    :'A publication-failure refund instruction is retained. Check or resume that instruction; do not make another payment.';
  if(purchase.recruitment?.advertisement_expired)return 'The 30-day advertisement has ended. Existing candidates and hiring history remain available; a new advertisement needs its own purchase.';
  if(purchase.reconciliation_reason==='PUBLICATION_REVIEW_REQUIRED')return 'Payment is confirmed, but a system failure prevented publication. Retry publication or ask an authorized billing administrator to review a publication-failure refund.';
  if(purchase.payment_state==='reconciliation'||purchase.publication_state==='reconciliation')return 'This purchase needs review. Check its status or contact support before making another payment.';
  if(purchase.payment_state==='paid'&&purchase.publication_state==='published')return 'Payment confirmed. Your posting is published.';
  if(purchase.payment_state==='paid')return 'Payment confirmed. Publication is pending. Check the status before taking further action.';
  if(purchase.attempt?.state==='expired')return 'This payment attempt is confirmed expired and unpaid. Review the retained terms before starting another attempt.';
  return 'Your posting purchase is saved. Payment has not been confirmed. Opening or returning from checkout does not confirm payment.';
}

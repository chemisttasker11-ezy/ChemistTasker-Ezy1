import type {MarketplaceAgreementTerms, MarketplaceExchange} from './contracts/marketplace';

export interface MarketplaceTermsDraft {
  mode: string;
  quantity: number;
  amount: string;
  desired_swap: string;
  notes: string;
  method: string;
  postage_payer: string;
  postage_organiser: string;
  known_cost: string;
  quote_required: boolean;
  delivery_notes: string;
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const string = (value: unknown) => typeof value === 'string' ? value : '';

export function marketplaceTermsDraft(row: MarketplaceExchange): MarketplaceTermsDraft {
  const proposal = object(row.terms_defaults ?? row.proposed_terms), delivery = object(proposal.delivery);
  const mode = string(proposal.mode) || row.listing_mode || '';
  return {mode, quantity: row.quantity || 1, amount: string(proposal.amount) || (mode === 'FREE' || mode === 'SWAP' ? '0.00' : ''),
    desired_swap: string(proposal.desired_swap), notes: string(proposal.notes), method: string(delivery.method),
    postage_payer: string(delivery.postage_payer), postage_organiser: string(delivery.postage_organiser),
    known_cost: string(delivery.known_cost), quote_required: delivery.quote_required === true,
    delivery_notes: string(delivery.notes)};
}

function decimal(value: string, max: number): string | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 && amount <= max ? amount.toFixed(2) : null;
}

export function marketplaceTermsPayload(draft: MarketplaceTermsDraft): {terms: MarketplaceAgreementTerms | null; error: string} {
  const fail = (error: string) => ({terms: null, error});
  if (!['SELL', 'SWAP', 'FREE'].includes(draft.mode)) return fail('Refresh the exchange to load its listing mode.');
  const amount = decimal(draft.amount, 99999999.99);
  if (amount === null || (draft.mode === 'SELL' ? Number(amount) <= 0 : Number(amount) !== 0))
    return fail(draft.mode === 'SELL' ? 'Enter a positive goods amount with up to two decimal places.' : 'Free and swap goods have no goods charge.');
  if (!Number.isInteger(draft.quantity) || draft.quantity < 1) return fail('Refresh the exchange to load its quantity.');
  if (draft.mode === 'SWAP' && !draft.desired_swap.trim()) return fail('Describe the agreed swap.');
  if ([draft.notes, draft.desired_swap, draft.delivery_notes].some(value => value.trim().length > 4000))
    return fail('Keep each agreement note to 4,000 characters or fewer.');
  if (!['PICKUP', 'POSTAGE', 'BOTH'].includes(draft.method)) return fail('Choose pickup, postage or both.');
  const postage = draft.method !== 'PICKUP';
  const cost = postage && draft.known_cost.trim() ? decimal(draft.known_cost, 999999.99) : null;
  if (postage && (!['BUYER', 'SELLER'].includes(draft.postage_payer) || !['BUYER', 'SELLER'].includes(draft.postage_organiser)))
    return fail('Choose who pays and who organises postage independently.');
  if (postage && draft.known_cost.trim() && cost === null) return fail('Enter a valid postage cost with up to two decimal places.');
  if (postage && (draft.quote_required ? !!draft.known_cost.trim() : cost === null))
    return fail('Provide a known postage cost or request a quote, not both.');
  return {error: '', terms: {schema_version: 1, mode: draft.mode as MarketplaceAgreementTerms['mode'], amount,
    desired_swap: draft.mode === 'SWAP' ? draft.desired_swap.trim() : '', quantity: draft.quantity, notes: draft.notes.trim(),
    delivery: {method: draft.method as MarketplaceAgreementTerms['delivery']['method'],
      postage_payer: postage ? draft.postage_payer as 'BUYER' | 'SELLER' : '',
      postage_organiser: postage ? draft.postage_organiser as 'BUYER' | 'SELLER' : '',
      known_cost: postage ? cost : null, quote_required: postage && draft.quote_required, notes: draft.delivery_notes.trim()}}};
}

export function marketplaceAgreementSummary(value: unknown): Array<{label: string; value: string}> {
  const terms = object(value), delivery = object(terms.delivery);
  if (!Object.keys(terms).length) return [{label: 'Terms', value: 'No structured agreement has been recorded.'}];
  if (terms.schema_version !== 1 || !Object.keys(delivery).length)
    return [{label: 'Earlier terms', value: JSON.stringify(terms)}];
  const rows = [{label: 'Goods amount', value: terms.mode === 'FREE' ? 'Free' : terms.mode === 'SWAP' ? 'Swap — no goods charge' : `AUD ${string(terms.amount)}`},
    {label: 'Quantity', value: String(terms.quantity ?? '')},
    {label: 'Delivery', value: ({PICKUP: 'Pickup', POSTAGE: 'Postage', BOTH: 'Pickup or postage'} as Record<string, string>)[string(delivery.method)] ?? 'Not recorded'}];
  if (terms.mode === 'SWAP') rows.push({label: 'Swap details', value: string(terms.desired_swap)});
  if (delivery.method !== 'PICKUP') rows.push(
    {label: 'Postage paid by', value: string(delivery.postage_payer).toLowerCase()},
    {label: 'Postage organised by', value: string(delivery.postage_organiser).toLowerCase()},
    {label: 'Postage cost', value: delivery.quote_required ? 'Quote required before agreement' : `AUD ${string(delivery.known_cost)}`});
  if (delivery.notes) rows.push({label: 'Delivery notes', value: string(delivery.notes)});
  if (terms.notes) rows.push({label: 'Agreement notes', value: string(terms.notes)});
  return rows;
}

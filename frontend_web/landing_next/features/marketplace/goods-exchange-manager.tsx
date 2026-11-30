'use client';

import {useEffect, useRef, useState} from 'react';
import {marketplaceAgreementSummary, marketplaceTermsDraft, marketplaceTermsPayload, type MarketplaceAgreementTerms, type MarketplaceExchange, type MarketplaceTermsDraft} from '@chemisttasker/shared-core';
import {getSessionGeneration} from '@/shared/browser-session';
import {marketplaceApi} from './api';

const labels: Record<string, string> = {
  accept: 'Accept terms', decline: 'Decline offer', cancel: 'Cancel interest or offer',
  'confirm-completion': 'Confirm completion',
};

export default function GoodsExchangeManager({initial}: {initial: unknown[]}) {
  const [rows, setRows] = useState(initial as MarketplaceExchange[]), [error, setError] = useState('');
  const [busy, setBusy] = useState(false), sending = useRef(false), active = useRef(true);
  const session = useRef(getSessionGeneration()).current;
  const pending = useRef<{fingerprint: string; key: string} | null>(null);
  useEffect(() => {active.current = true; return () => {active.current = false;};}, []);
  const current = () => active.current && session === getSessionGeneration();
  async function act(row: MarketplaceExchange, action: string, terms?: MarketplaceAgreementTerms) {
    if (!current() || sending.current || !row.allowed_actions.includes(action)) return;
    const fingerprint = `${row.id}:${row.version}:${action}:${JSON.stringify(terms ?? null)}`;
    if (pending.current?.fingerprint !== fingerprint) pending.current = {fingerprint, key: crypto.randomUUID()};
    sending.current = true; setBusy(true); setError('');
    try {
      await marketplaceApi.actOnExchange(row.id, action, {expected_version: row.version, client_request_id: pending.current.key, ...(terms ? {terms} : {})});
      if (!current()) return;
      const updated = await marketplaceApi.getExchange(row.id);
      if (current()) {setRows(items => items.map(item => item.id === row.id ? updated : item)); pending.current = null;}
    } catch {
      if (current()) setError('The exchange changed or the response was interrupted. Refresh its status or retry this action.');
    } finally {sending.current = false; if (current()) setBusy(false);}
  }
  async function send(row: MarketplaceExchange, form: HTMLFormElement) {
    if (!current() || sending.current) return;
    const body = String(new FormData(form).get('body') ?? '').trim();
    if (!body) return;
    sending.current = true; setBusy(true); setError('');
    try {
      const message = await marketplaceApi.sendExchangeMessage(row.id, body);
      if (current()) {setRows(items => items.map(item => item.id === row.id ? {...item, messages: [...item.messages, message]} : item)); form.reset();}
    } catch {if (current()) setError('The message could not be sent. Check the conversation before retrying.');}
    finally {sending.current = false; if (current()) setBusy(false);}
  }
  return <section className="workspace-section"><h2>Exchange conversations</h2>
    {error && <p role="alert" className="workspace-alert">{error}</p>}
    <div className="exchange-list">{rows.map(row => <article key={row.id}>
      <header><span>{row.state.replaceAll('_', ' ').toLowerCase()}</span><h3>{row.listing_title}</h3></header>
      <AgreementTerms key={`${row.id}:${row.version}`} row={row} busy={busy} onPropose={terms => act(row, 'propose-terms', terms)}/>
      {row.messages.length ? <div className="exchange-messages">{row.messages.slice(-3).map(message => <p key={message.id}>
        <strong>{message.author_label}</strong>{message.body}</p>)}</div> : <p>No messages yet.</p>}
      {row.allowed_actions.includes('message') && <form onSubmit={event => {event.preventDefault(); void send(row, event.currentTarget);}}>
        <input name="body" placeholder="Write a private marketplace message" required maxLength={4000} disabled={busy}/>
        <button type="submit" disabled={busy}>Send</button>
      </form>}
      <footer>{row.allowed_actions.filter(action => action in labels).map(action => <button key={action} disabled={busy}
        className={action === 'cancel' || action === 'decline' ? 'quiet' : undefined} onClick={() => void act(row, action)}>{labels[action]}</button>)}</footer>
      {['ACCEPTED', 'AWAITING_COMPLETION'].includes(row.state) && <p>This exchange is accepted. Cancelling an enquiry cannot release its reserved goods.</p>}
    </article>)}</div>
  </section>;
}

function AgreementTerms({row, busy, onPropose}: {row: MarketplaceExchange; busy: boolean; onPropose: (terms: MarketplaceAgreementTerms) => Promise<void>}) {
  const [draft, setDraft] = useState(() => marketplaceTermsDraft(row)), [error, setError] = useState('');
  const patch = (change: Partial<MarketplaceTermsDraft>) => {if (!busy) {setDraft(value => ({...value, ...change})); setError('');}};
  const postage = draft.method === 'POSTAGE' || draft.method === 'BOTH';
  const accepted = ['ACCEPTED', 'AWAITING_COMPLETION', 'COMPLETED'].includes(row.state);
  const section = (title: string, terms: unknown) => <section className="agreement-snapshot"><h4>{title}</h4><dl>
    {marketplaceAgreementSummary(terms).map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
  </dl></section>;
  return <>
    {section('Proposed terms', row.proposed_terms)}
    {accepted && section('Agreed terms', row.agreed_terms)}
    <p>Payment and handover are arranged between the parties. The platform charges no goods fee.</p>
    {row.delivery_legs?.map(leg => <p key={leg.id}>Delivery confirmation: buyer {leg.confirmed_by_buyer ? 'confirmed' : 'pending'}; seller {leg.confirmed_by_seller ? 'confirmed' : 'pending'}.</p>)}
    {row.acceptance_blocker && <p role="status">{row.acceptance_blocker}</p>}
    {row.allowed_actions.includes('propose-terms') && <details className="agreement-editor"><summary>Propose updated terms</summary>
      <form className="agreement-form" onSubmit={event => {event.preventDefault(); const result = marketplaceTermsPayload(draft); setError(result.error); if (result.terms) void onPropose(result.terms);}}>
        <fieldset disabled={busy}><legend>Goods and delivery agreement</legend>
          <p className="agreement-full">Listing mode: {draft.mode.toLowerCase() || 'unavailable'}. Exchange quantity: {draft.quantity}. Acceptance holds this listing until completion.</p>
          {draft.mode === 'SELL' && <label>Goods amount (AUD)<input aria-label="Goods amount (AUD)" inputMode="decimal" value={draft.amount} onChange={event => patch({amount: event.target.value})}/></label>}
          {draft.mode === 'SWAP' && <label>Swap details<textarea aria-label="Swap details" value={draft.desired_swap} maxLength={4000} onChange={event => patch({desired_swap: event.target.value})}/></label>}
          <label>Delivery method<select aria-label="Delivery method" value={draft.method} onChange={event => patch({method: event.target.value, ...(event.target.value === 'PICKUP' ? {postage_payer: '', postage_organiser: '', known_cost: '', quote_required: false} : {})})}>
            <option value="">Choose delivery</option><option value="PICKUP">Pickup</option><option value="POSTAGE">Postage</option><option value="BOTH">Pickup or postage</option>
          </select></label>
          {postage && <>
            <label>Postage paid by<select aria-label="Postage paid by" value={draft.postage_payer} onChange={event => patch({postage_payer: event.target.value})}><option value="">Choose payer</option><option value="BUYER">Buyer</option><option value="SELLER">Seller</option></select></label>
            <label>Postage organised by<select aria-label="Postage organised by" value={draft.postage_organiser} onChange={event => patch({postage_organiser: event.target.value})}><option value="">Choose organiser</option><option value="BUYER">Buyer</option><option value="SELLER">Seller</option></select></label>
            <label>Known postage cost (AUD)<input aria-label="Known postage cost (AUD)" inputMode="decimal" value={draft.known_cost} disabled={draft.quote_required} onChange={event => patch({known_cost: event.target.value})}/></label>
            <label><input aria-label="Quote required before agreement" type="checkbox" checked={draft.quote_required} onChange={event => patch({quote_required: event.target.checked, ...(event.target.checked ? {known_cost: ''} : {})})}/>Quote required before agreement</label>
          </>}
          <label className="agreement-full">Delivery notes<textarea aria-label="Delivery notes" value={draft.delivery_notes} maxLength={4000} onChange={event => patch({delivery_notes: event.target.value})}/></label>
          <label className="agreement-full">Agreement notes<textarea aria-label="Agreement notes" value={draft.notes} maxLength={4000} onChange={event => patch({notes: event.target.value})}/></label>
          {error && <p className="agreement-full" role="alert">{error}</p>}
          <button type="submit" disabled={busy}>Propose terms</button>
        </fieldset>
      </form>
    </details>}
  </>;
}

'use client';

import {useEffect, useRef, useState} from 'react';
import {marketplaceAgreementSummary, marketplaceTermsDraft, marketplaceTermsPayload,
  type MarketplaceAgreementTerms, type MarketplaceExchange, type MarketplaceTermsDraft} from '@chemisttasker/shared-core';
import {getSessionGeneration} from '@/shared/browser-session';
import {marketplaceApi} from './api';

const labels: Record<string, string> = {
  accept: 'Accept terms', decline: 'Decline offer', cancel: 'Cancel interest or offer',
  'confirm-completion': 'Confirm completion',
};

const completion = 'confirm-completion';
type CompletionCheck = {
  submittedVersion: number;
  minimumVersion: number;
  outcome: 'unknown' | 'recorded' | 'rejected' | 'unavailable';
  // Kept only while the outcome is unknown, so a retry replays the same server receipt.
  requestId?: string;
};
type CompletionChecks = Map<string, CompletionCheck>;
let inMemory: {account: number; session: number; checks: CompletionChecks} | undefined;
const checkKey = (account: number) => `ct:goods-completion:v1:${account}`;
const exchangeId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const safeVersion = (value: number) => Number.isSafeInteger(value) && value >= 0;

function getCompletionChecks(account?: number, session = getSessionGeneration()): CompletionChecks {
  if (!account || typeof window === 'undefined') return new Map();
  if (inMemory?.account === account && inMemory.session === session) return inMemory.checks;
  inMemory = undefined;
  try {
    if (sessionStorage.getItem('ct:storage-owner') !== String(account)) return new Map();
    const data = sessionStorage.getItem(checkKey(account)) ?? '[]';
    const raw: unknown = data.length <= 24_000 ? JSON.parse(data) : [];
    if (!Array.isArray(raw)) return new Map();
    return new Map(raw.filter((item): item is [string, CompletionCheck] => {
      if (!Array.isArray(item) || item.length !== 2 || typeof item[0] !== 'string' || !exchangeId.test(item[0])) return false;
      const value = item[1] as CompletionCheck | null;
      return Boolean(value && safeVersion(value.submittedVersion) && safeVersion(value.minimumVersion) &&
        value.minimumVersion >= value.submittedVersion &&
        ['unknown', 'recorded', 'rejected', 'unavailable'].includes(value.outcome) &&
        (value.requestId === undefined || (value.outcome === 'unknown' && exchangeId.test(value.requestId))));
    }).map(([id, {submittedVersion, minimumVersion, outcome, requestId}]) =>
      [id, {submittedVersion, minimumVersion, outcome, ...(requestId ? {requestId} : {})}]));
  } catch {
    return new Map();
  }
}

function retainCompletionChecks(account: number | undefined, session: number, checks: CompletionChecks) {
  if (!account || typeof window === 'undefined') return;
  inMemory = {account, session, checks};
  try {
    if (sessionStorage.getItem('ct:storage-owner') !== String(account)) return;
    if (checks.size) sessionStorage.setItem(checkKey(account), JSON.stringify([...checks]));
    else sessionStorage.removeItem(checkKey(account));
  } catch { /* The verified account keeps its same-document in-memory check. */ }
}

const responseStatus = (error: unknown) => (error as {status?: number} | null)?.status;
const unavailableStatus = (error: unknown) => [401, 403, 404, 410].includes(responseStatus(error) ?? 0);
const rejectedConfirmation = (error: unknown) => responseStatus(error) === 409
  && ['STALE_VERSION', 'INVALID_TRANSITION'].includes((error as {payload?: {code?: string}}).payload?.code ?? '');

function readMatches(row: MarketplaceExchange, fresh: MarketplaceExchange | null, check: CompletionCheck): fresh is MarketplaceExchange {
  if (!fresh || fresh.id !== row.id || fresh.listing !== row.listing || fresh.buying_pharmacy !== row.buying_pharmacy ||
    !safeVersion(fresh.version) || fresh.version < check.minimumVersion || !Array.isArray(fresh.allowed_actions) ||
    !Array.isArray(fresh.messages) || (fresh.delivery_legs != null && !Array.isArray(fresh.delivery_legs)) ||
    typeof fresh.state !== 'string' || typeof fresh.listing_title !== 'string' ||
    typeof fresh.buyer_confirmed !== 'boolean' || typeof fresh.seller_confirmed !== 'boolean') return false;
  // A same-version or still-actionable read cannot establish that an ambiguous write was recorded.
  // Only a definitive refusal can restore fresh, server-authorized controls from this attempt.
  return check.outcome === 'rejected' || (!fresh.allowed_actions.includes(completion) &&
    (fresh.buyer_confirmed === true || fresh.seller_confirmed === true));
}

export default function GoodsExchangeManager({initial, accountId}: {initial: unknown[]; accountId?: number}) {
  const [rows, setRows] = useState(initial as MarketplaceExchange[]), [error, setError] = useState('');
  const [busy, setBusy] = useState(false), sending = useRef(false), active = useRef(true);
  const session = useRef(getSessionGeneration()).current;
  const pending = useRef<{fingerprint: string; key: string} | null>(null);
  const [checks, setChecks] = useState(() => getCompletionChecks(accountId, session));
  const checkRef = useRef(checks), [checkingId, setCheckingId] = useState<string | null>(null);
  const focusRow = useRef<string | null>(null);
  const [updatedRows, setUpdatedRows] = useState(new Set<string>());
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (inMemory?.session === session && session !== getSessionGeneration()) inMemory = undefined;
    };
  }, [session]);
  const current = () => active.current && session === getSessionGeneration();
  useEffect(() => {
    const id = focusRow.current;
    if (busy || !id || typeof document === 'undefined') return;
    focusRow.current = null;
    if (document.activeElement === document.body) document.getElementById(`exchange-next-${id}`)?.focus();
  }, [busy]);
  function setCheck(id: string, check: CompletionCheck | null) {
    const next = new Map(checkRef.current);
    if (check) next.set(id, check);
    else next.delete(id);
    checkRef.current = next;
    retainCompletionChecks(accountId, session, next);
    setChecks(next);
  }
  async function readCompletion(row: MarketplaceExchange, check: CompletionCheck) {
    try {
      const fresh = await marketplaceApi.getExchange(row.id);
      if (!current() || checkRef.current.get(row.id) !== check || !readMatches(row, fresh, check)) return;
      setRows(items => items.map(item => item.id === row.id ? fresh : item));
      setUpdatedRows(previous => new Set(previous).add(row.id));
      setCheck(row.id, null);
    } catch (cause) {
      if (current() && checkRef.current.get(row.id) === check && unavailableStatus(cause)) {
        setCheck(row.id, {submittedVersion: check.submittedVersion, minimumVersion: check.minimumVersion, outcome: 'unavailable'});
      }
    }
  }
  async function confirmCompletion(row: MarketplaceExchange) {
    if (!current() || sending.current || checkRef.current.has(row.id) ||
      !row.allowed_actions.includes(completion) || !exchangeId.test(row.id) || !safeVersion(row.version)) return;
    await submitCompletion(row, {submittedVersion: row.version, minimumVersion: row.version + 1, outcome: 'unknown',
      requestId: crypto.randomUUID()});
  }
  async function retryCompletion(row: MarketplaceExchange) {
    // Only this account's stored unknown attempt for this exchange is resent, with its original key and version.
    const check = checkRef.current.get(row.id);
    if (!current() || sending.current || check?.outcome !== 'unknown' || !check.requestId) return;
    await submitCompletion(row, {...check, requestId: check.requestId});
  }
  async function submitCompletion(row: MarketplaceExchange, initial: CompletionCheck & {requestId: string}) {
    const {submittedVersion, requestId} = initial;
    sending.current = true;
    setBusy(true);
    setCheckingId(row.id);
    focusRow.current = row.id;
    // Save the read fence and request key before submitting; the key leaves storage once the outcome is known.
    setCheck(row.id, initial);
    try {
      let check: CompletionCheck = initial;
      const settled = {submittedVersion, minimumVersion: initial.minimumVersion};
      try {
        const response = await marketplaceApi.confirmExchangeCompletion(row.id, {expected_version: submittedVersion, client_request_id: requestId});
        if (response?.id === row.id && safeVersion(response.version) && response.version >= submittedVersion + 1) {
          check = {...settled, minimumVersion: response.version, outcome: 'recorded'};
        }
      } catch (cause) {
        if (unavailableStatus(cause)) check = {...settled, outcome: 'unavailable'};
        else if (rejectedConfirmation(cause)) check = {...settled, minimumVersion: submittedVersion, outcome: 'rejected'};
      }
      if (!current()) return;
      setCheck(row.id, check);
      if (check.outcome !== 'unavailable') await readCompletion(row, check);
    } finally {
      sending.current = false;
      if (current()) {setBusy(false); setCheckingId(null);}
    }
  }
  async function checkCompletion(row: MarketplaceExchange) {
    const check = checkRef.current.get(row.id);
    if (!current() || sending.current || !check || check.outcome === 'unavailable') return;
    sending.current = true;
    setBusy(true);
    setCheckingId(row.id);
    focusRow.current = row.id;
    try { await readCompletion(row, check); }
    finally {sending.current = false; if (current()) {setBusy(false); setCheckingId(null);}}
  }
  async function act(row: MarketplaceExchange, action: string, terms?: MarketplaceAgreementTerms) {
    if (!current() || sending.current || checkRef.current.has(row.id) || !row.allowed_actions.includes(action)) return;
    if (action === completion) {await confirmCompletion(row); return;}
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
    if (!current() || sending.current || checkRef.current.has(row.id)) return;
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
    <div className="exchange-list">{rows.map(row => {
      const check = checks.get(row.id);
      if (check?.outcome === 'unavailable') return <article key={row.id}>
        <h3 id={`exchange-next-${row.id}`} tabIndex={-1}>This exchange is no longer available</h3>
        <p>We can’t show or check this exchange for your current account.</p>
        <a className="workspace-inline-link" href="/marketplace">Back to marketplace</a>
      </article>;
      const checking = checkingId === row.id;
      return <article key={row.id}>
        <header><span>{check ? 'Status not yet verified' : row.state.replaceAll('_', ' ').toLowerCase()}</span>
          <h3 id={check ? undefined : `exchange-next-${row.id}`} tabIndex={-1}>{row.listing_title}</h3></header>
        {check && <div className="exchange-status-check">
          <p role="status">{checking ? 'Checking this exchange…' : check.outcome === 'recorded'
            ? 'Your confirmation was received. Check the exchange for the latest status.'
            : check.outcome === 'rejected' ? 'The confirmation was not recorded. Check the exchange before taking another action.'
              : check.requestId
                ? 'We couldn’t tell whether your confirmation was recorded. Check the exchange, or retry the same confirmation. It won’t be recorded twice.'
                : 'We couldn’t tell whether your confirmation was recorded. Check the exchange before taking another action.'}</p>
          {!checking && <button id={`exchange-next-${row.id}`} disabled={busy} onClick={() => void checkCompletion(row)}>Check exchange status</button>}
          {!checking && check.outcome === 'unknown' && check.requestId &&
            <button className="quiet" disabled={busy} onClick={() => void retryCompletion(row)}>Retry confirmation</button>}
        </div>}
        {!check && updatedRows.has(row.id) && <p role="status">Exchange status updated.</p>}
        <AgreementTerms key={`${row.id}:${row.version}`} row={row} busy={busy || Boolean(check)} checkingCompletion={Boolean(check)}
          onPropose={terms => act(row, 'propose-terms', terms)}/>
        {row.messages.length ? <div className="exchange-messages">{row.messages.slice(-3).map(message => <p key={message.id}>
          <strong>{message.author_label}</strong>{message.body}</p>)}</div> : <p>No messages yet.</p>}
        {row.allowed_actions.includes('message') && <form onSubmit={event => {event.preventDefault(); void send(row, event.currentTarget);}}>
          <input name="body" aria-label="Private marketplace message" placeholder="Write a private marketplace message" required maxLength={4000} disabled={busy || Boolean(check)}/>
          <button type="submit" disabled={busy || Boolean(check)}>Send</button>
        </form>}
        {!check && <footer>{row.allowed_actions.filter(action => action in labels).map(action => <button key={action} disabled={busy}
          className={action === 'cancel' || action === 'decline' ? 'quiet' : undefined} onClick={() => void act(row, action)}>{labels[action]}</button>)}</footer>}
        {!check && ['ACCEPTED', 'AWAITING_COMPLETION'].includes(row.state) && <p>This exchange is accepted. Cancelling an enquiry cannot release its reserved goods.</p>}
      </article>;
    })}</div>
  </section>;
}

function AgreementTerms({row, busy, checkingCompletion, onPropose}: {row: MarketplaceExchange; busy: boolean; checkingCompletion: boolean; onPropose: (terms: MarketplaceAgreementTerms) => Promise<void>}) {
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
    {!checkingCompletion && row.delivery_legs?.map(leg => <p key={leg.id}>Delivery confirmation: buyer {leg.confirmed_by_buyer ? 'confirmed' : 'pending'}; seller {leg.confirmed_by_seller ? 'confirmed' : 'pending'}.</p>)}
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

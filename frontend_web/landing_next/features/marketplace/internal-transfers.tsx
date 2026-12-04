'use client';

import Link from 'next/link';
import {useCallback, useEffect, useRef, useState} from 'react';
import type {MarketplaceInternalTransfer, MarketplaceInternalTransferAction} from '@chemisttasker/shared-core';
import {useSession} from '@/shared/session-provider';
import {getSessionGeneration, loginHref} from '@/shared/browser-session';
import {marketplaceApi} from './api';

const labels: Record<MarketplaceInternalTransferAction, string> = {
  authorise: 'Approve receiving', decline: 'Decline transfer', dispatch: 'Confirm dispatched',
  receive: 'Confirm received', cancel: 'Cancel proposal',
};

export default function InternalTransfers() {
  const {user, status, reload} = useSession();
  if (status === 'anonymous') return <main className="market-workspace"><div className="container workspace-panel"><h1>Internal transfers</h1><a href={loginHref('/marketplace/transfers')}>Sign in to view transfers</a></div></main>;
  if (status === 'unavailable') return <main className="market-workspace"><div className="container workspace-panel"><h1>Internal transfers</h1><p>Your account could not be checked. Reconnect before viewing transfers.</p><button onClick={() => void reload()}>Try again</button></div></main>;
  if (status !== 'authenticated' || !user) return <main className="market-workspace"><div className="container">Checking your account…</div></main>;
  return <TransferInbox key={`${user.id}:${getSessionGeneration()}`} />;
}

function TransferInbox() {
  const [rows, setRows] = useState<MarketplaceInternalTransfer[]>([]);
  const [page, setPage] = useState(1), [next, setNext] = useState(false), [loading, setLoading] = useState(true);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const generation = useRef(0), session = useRef(getSessionGeneration()).current, sending = useRef(false);
  const load = useCallback(async () => {
    const request = ++generation.current;
    const current = () => request === generation.current && session === getSessionGeneration();
    setRows([]); setLoading(true); setError('');
    try {
      const result = await marketplaceApi.listInternalTransfers(page);
      if (current()) {setRows(result.results); setNext(Boolean(result.next));}
    } catch {if (current()) setError('Transfers could not be loaded. Please refresh.');}
    finally {if (current()) setLoading(false);}
  }, [page, session]);
  useEffect(() => {
    void load(); const refresh = () => {void load();}; window.addEventListener('focus', refresh);
    return () => {generation.current++; window.removeEventListener('focus', refresh);};
  }, [load]);
  async function act(row: MarketplaceInternalTransfer, action: MarketplaceInternalTransferAction) {
    if (sending.current || session !== getSessionGeneration()) return;
    sending.current = true; setBusy(true); setError('');
    const request = generation.current;
    try {
      await marketplaceApi.actOnInternalTransfer(row.id, action, row.version, crypto.randomUUID());
      if (request === generation.current && session === getSessionGeneration()) await load();
    } catch {
      if (request === generation.current && session === getSessionGeneration()) {setRows([]); setError('The transfer changed or your access is no longer available. Refresh before continuing.');}
    } finally {sending.current = false; if (session === getSessionGeneration()) setBusy(false);}
  }
  return <main className="market-workspace"><div className="container">
    <header className="workspace-header"><h1>Internal transfers</h1><p>The receiving manager decides whether to accept the goods. The source owner confirms dispatch.</p><Link href="/marketplace">Back to marketplace</Link></header>
    <button disabled={loading || busy} onClick={() => void load()}>Refresh</button>
    {error && <p role="alert" className="workspace-alert">{error}</p>}
    {loading ? <p role="status">Loading transfers…</p> : rows.length === 0 && !error ? <p>No transfers are available in your current pharmacy scope.</p> : null}
    <div className="transfer-list">{rows.map(row => <article key={row.id}><div>
      <h2>{row.listing_title}</h2><p>{row.source_pharmacy.label} → {row.destination_pharmacy.label}</p>
      <p>{row.state.replaceAll('_', ' ').toLowerCase()}</p>
      {typeof row.transport_terms.instructions === 'string' && <p style={{whiteSpace: 'pre-wrap'}}>{row.transport_terms.instructions}</p>}
      <div>{row.allowed_actions.map(action => <button key={action} disabled={busy || loading} onClick={() => void act(row, action)}>{labels[action]}</button>)}</div>
    </div></article>)}</div>
    <div><button disabled={page === 1 || loading || busy} onClick={() => setPage(value => value - 1)}>Previous</button> Page {page} <button disabled={!next || loading || busy} onClick={() => setPage(value => value + 1)}>Next</button></div>
  </div></main>;
}

export function InternalTransferProposal({listing, pharmacies}: {
  listing: {id: string; pharmacy?: {id: number} | null}; pharmacies: {id: number; label: string}[];
}) {
  const choices = pharmacies.filter(row => row.id !== listing.pharmacy?.id);
  const [destination, setDestination] = useState(''), [instructions, setInstructions] = useState('');
  const [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const active = useRef(true), sending = useRef(false), session = useRef(getSessionGeneration()).current;
  useEffect(() => {active.current = true; return () => {active.current = false;};}, []);
  if (!choices.length) return null;
  return <form className="workspace-form compact" onSubmit={event => {
    event.preventDefault();
    if (sending.current || !choices.some(row => row.id === Number(destination)) || session !== getSessionGeneration()) return;
    sending.current = true; setBusy(true); setMessage('');
    void marketplaceApi.createInternalTransfer(listing.id, {destination_pharmacy: Number(destination), transport_terms: {instructions}}, crypto.randomUUID())
      .then(() => {if (active.current && session === getSessionGeneration()) setMessage('Transfer proposed. The receiving manager can review it in Internal transfers.');})
      .catch(() => {if (active.current && session === getSessionGeneration()) setMessage('The transfer could not be proposed. Refresh to check its current state.');})
      .finally(() => {sending.current = false; if (active.current && session === getSessionGeneration()) setBusy(false);});
  }}>
    <label><span>Transfer to an owned pharmacy</span><select value={destination} disabled={busy} required onChange={event => setDestination(event.target.value)}><option value="">Choose destination</option>{choices.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}</select></label>
    <label><span>Transport instructions</span><textarea value={instructions} disabled={busy} maxLength={2000} onChange={event => setInstructions(event.target.value)}/></label>
    <button disabled={busy || !destination}>Propose internal transfer</button>{message && <p role="status">{message}</p>}
  </form>;
}

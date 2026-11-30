'use client';

import {useEffect, useRef, useState} from 'react';
import type {MarketplaceExchange} from '@chemisttasker/shared-core';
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
  async function act(row: MarketplaceExchange, action: string) {
    if (!current() || sending.current || !row.allowed_actions.includes(action)) return;
    const fingerprint = `${row.id}:${row.version}:${action}`;
    if (pending.current?.fingerprint !== fingerprint) pending.current = {fingerprint, key: crypto.randomUUID()};
    sending.current = true; setBusy(true); setError('');
    try {
      await marketplaceApi.actOnExchange(row.id, action, {expected_version: row.version, client_request_id: pending.current.key});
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

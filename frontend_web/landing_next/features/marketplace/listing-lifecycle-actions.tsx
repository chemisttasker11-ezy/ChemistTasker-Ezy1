'use client';

import {useEffect, useRef, useState} from 'react';
import {getSessionGeneration} from '@/shared/browser-session';
import {marketplaceApi} from './api';

type Action = 'submit' | 'withdraw' | 'relist';
const labels: Record<Action, string> = {submit: 'Publish listing', withdraw: 'Withdraw', relist: 'Relist and make available'};

export default function ListingLifecycleActions({row, onSaved}: {
  row: {id: string; version: number; allowed_actions?: Action[]}; onSaved: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const sending = useRef(false), active = useRef(true), session = useRef(getSessionGeneration()).current;
  const pending = useRef<{fingerprint: string; key: string} | null>(null);
  useEffect(() => {active.current = true; return () => {active.current = false;};}, []);
  const current = () => active.current && session === getSessionGeneration();
  async function act(action: Action) {
    if (!current() || sending.current || !row.allowed_actions?.includes(action)) return;
    const fingerprint = `${row.id}:${row.version}:${action}`;
    if (pending.current?.fingerprint !== fingerprint) pending.current = {fingerprint, key: crypto.randomUUID()};
    sending.current = true; setBusy(true); setError('');
    try {
      await marketplaceApi.actOnListing(row.id, action, row.version, pending.current.key);
      if (current()) {pending.current = null; await onSaved();}
    } catch {
      if (current()) setError('The listing changed or the response was interrupted. Refresh its status or retry this action.');
    } finally {sending.current = false; if (current()) setBusy(false);}
  }
  return <div>{(row.allowed_actions ?? []).map(action => <button key={action} disabled={busy}
    className={action === 'withdraw' ? 'quiet' : undefined} onClick={() => void act(action)}>{labels[action]}</button>)}
    {row.allowed_actions?.includes('relist') && <p>Relisting keeps this listing’s audience. Accepted exchanges and transfers stay protected.</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

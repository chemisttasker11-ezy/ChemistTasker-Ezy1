'use client';

import {useEffect, useRef, useState} from 'react';
import {marketplaceApi} from './api';

export default function ListingPriceEditor({listing, onSaved}: {
  listing: {id: string; amount: string; version: number}; onSaved: () => Promise<void>;
}) {
  const [draft, setDraft] = useState({amount: listing.amount, version: listing.version, dirty: false});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true), sending = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    setDraft(current => current.dirty ? current : {amount: listing.amount, version: listing.version, dirty: false});
  }, [listing.amount, listing.version]);
  async function save() {
    if (sending.current) return;
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(draft.amount) || Number(draft.amount) <= 0) {
      setError('Enter a positive price in AUD with at most two decimal places.'); return;
    }
    sending.current = true; setBusy(true); setError('');
    try {
      const updated = await marketplaceApi.updateListing(listing.id, {
        amount: draft.amount, expected_version: draft.version,
      });
      if (!alive.current) return;
      setDraft({amount: updated.amount, version: updated.version, dirty: false});
      await onSaved();
    } catch (reason) {
      if (alive.current) setError((reason as Error).message || 'The price could not be changed. Refresh the listing before retrying.');
    } finally { sending.current = false; if (alive.current) setBusy(false); }
  }
  return <form className="workspace-form compact" onSubmit={event => { event.preventDefault(); void save(); }}>
    <label><span>Price (AUD)</span><input inputMode="decimal" value={draft.amount} disabled={busy}
      onChange={event => setDraft(current => ({...current, amount: event.target.value, dirty: true}))}/></label>
    <small>You can change the price until a deal is accepted.</small>
    {error && <p role="alert">{error}</p>}
    <button disabled={busy || !draft.dirty} type="submit">{busy ? 'Saving price…' : 'Save price'}</button>
    {draft.dirty && draft.version !== listing.version && <button type="button" disabled={busy}
      onClick={() => {setDraft({amount: listing.amount, version: listing.version, dirty: false}); setError('');}}>
      Use current saved price
    </button>}
  </form>;
}

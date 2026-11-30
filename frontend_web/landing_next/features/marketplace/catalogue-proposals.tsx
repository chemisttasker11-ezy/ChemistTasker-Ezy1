'use client';

import Link from 'next/link';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import type {MarketplaceCatalogueProposal, MarketplaceCatalogueProposalInput, MarketplaceListingOptions} from '@chemisttasker/shared-core';
import {useSession} from '@/shared/session-provider';
import {getSessionGeneration, loginHref} from '@/shared/browser-session';
import {marketplaceApi} from './api';

export default function CatalogueProposals() {
  const {user, status, reload} = useSession();
  if (status === 'anonymous') return <main className="market-workspace"><div className="container workspace-panel"><h1>Catalogue suggestions</h1><a href={loginHref('/marketplace/catalogue')}>Sign in to suggest a product</a></div></main>;
  if (status === 'unavailable') return <main className="market-workspace"><div className="container workspace-panel"><h1>Catalogue suggestions</h1><p>Your account could not be checked. Reconnect to view your suggestions.</p><button onClick={() => void reload()}>Try again</button></div></main>;
  if (status !== 'authenticated' || !user) return <main className="market-workspace"><div className="container">Checking your account…</div></main>;
  return <CatalogueWorkspace key={`${user.id}:${getSessionGeneration()}`} />;
}

function CatalogueWorkspace() {
  const [options, setOptions] = useState<MarketplaceListingOptions | null>(null);
  const [rows, setRows] = useState<MarketplaceCatalogueProposal[]>([]), [page, setPage] = useState(1), [next, setNext] = useState(false);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [context, setContext] = useState<'PERSONAL' | 'PHARMACY'>('PERSONAL'), [pharmacy, setPharmacy] = useState(''), [category, setCategory] = useState('');
  const [name, setName] = useState(''), [brand, setBrand] = useState(''), [description, setDescription] = useState('');
  const [barcode, setBarcode] = useState(''), [provenance, setProvenance] = useState(''), [rights, setRights] = useState(false);
  const alive = useRef(true), generation = useRef(0), sending = useRef(false), session = useRef(getSessionGeneration()).current;
  const pending = useRef<MarketplaceCatalogueProposalInput | null>(null);
  const current = () => alive.current && session === getSessionGeneration();
  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true); setError(''); setRows([]);
    try {
      const [access, proposals] = await Promise.all([marketplaceApi.getListingOptions(), marketplaceApi.listCatalogueProposals(page)]);
      if (!alive.current || request !== generation.current || session !== getSessionGeneration()) return;
      setOptions(access); setRows(proposals.results); setNext(Boolean(proposals.next));
      if (!access.can_trade_personally && access.can_trade_for_pharmacy) setContext('PHARMACY');
      setPharmacy(value => access.eligible_pharmacies.some(row => String(row.id) === value) ? value : String(access.eligible_pharmacies[0]?.id || ''));
    } catch {
      if (alive.current && request === generation.current && session === getSessionGeneration()) {setOptions(null); setError('Your catalogue suggestions could not be loaded. Reconnect and refresh.');}
    } finally {if (alive.current && request === generation.current && session === getSessionGeneration()) setLoading(false);}
  }, [page, session]);
  useEffect(() => {alive.current = true; void load(); return () => {alive.current = false; generation.current++;};}, [load]);
  const categories = context === 'PHARMACY' ? options?.pharmacy_categories || [] : options?.personal_categories || [];
  const allowed = context === 'PHARMACY' ? Boolean(options?.can_trade_for_pharmacy && options.eligible_pharmacies.some(row => String(row.id) === pharmacy)) : Boolean(options?.can_trade_personally);
  const ready = allowed && categories.some(row => String(row.id) === category) && name.trim() && provenance.trim() && rights;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current || !current() || (!pending.current && !ready)) return;
    if (!navigator.onLine) {setError('Reconnect to submit your suggestion. Your entries are kept here.'); return;}
    sending.current = true; setBusy(true); setError(''); setNotice('');
    const body = pending.current || {
      client_request_id: crypto.randomUUID(), name: name.trim(), brand: brand.trim(), description: description.trim(),
      barcode: barcode.trim(), provenance: provenance.trim(), rights_attested: rights, category: Number(category),
      seller_context: context, pharmacy: context === 'PHARMACY' ? Number(pharmacy) : null,
    };
    pending.current = body;
    try {
      const result = await marketplaceApi.proposeCatalogueProduct(body);
      if (!current()) return;
      pending.current = null; setUncertain(false);
      setNotice(result.status === 'PENDING' ? 'Suggestion submitted for platform review. It becomes available in the catalogue only after approval.' : `Your existing suggestion is ${result.status.toLowerCase()}.`);
      setName(''); setBrand(''); setDescription(''); setBarcode(''); setProvenance(''); setRights(false);
      await load();
    } catch (reason) {
      if (!current()) return;
      const status = (reason as {status?: number})?.status;
      if (status && status >= 400 && status < 500) {
        pending.current = null; setUncertain(false);
        setError((reason as Error).message || 'Review the product details and your current marketplace access.');
      } else {
        setUncertain(true); setError('The submission result could not be confirmed. Retry the same suggestion to recover its result.');
      }
    } finally {sending.current = false; if (current()) setBusy(false);}
  }

  return <main className="market-workspace"><div className="container">
    <header className="workspace-header"><h1>Catalogue suggestions</h1><p>Suggest an ordinary, non-medicine product. Platform staff review the information before it can appear in catalogue lookup.</p><Link href="/marketplace">Back to marketplace</Link></header>
    {error && <p role="alert" className="workspace-alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <button disabled={loading || busy} onClick={() => void load()}>Refresh suggestions</button>
    {loading ? <p role="status">Loading suggestions…</p> : null}
    {options && <form className="workspace-panel workspace-form" onSubmit={submit}>
      <h2>Suggest a product</h2>
      <fieldset disabled={busy || uncertain} style={{border: 0, padding: 0}}>
        <label><span>Seller context</span><select value={context} onChange={event => {setContext(event.target.value as 'PERSONAL' | 'PHARMACY'); setCategory('');}}>
          {options.can_trade_personally && <option value="PERSONAL">My personal marketplace</option>}{options.can_trade_for_pharmacy && <option value="PHARMACY">My pharmacy</option>}
        </select></label>
        {context === 'PHARMACY' && <label><span>Pharmacy</span><select value={pharmacy} onChange={event => setPharmacy(event.target.value)}>{options.eligible_pharmacies.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}</select></label>}
        <label><span>Category</span><select required value={category} onChange={event => setCategory(event.target.value)}><option value="">Choose category</option>{categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label><span>Product name</span><input required maxLength={240} value={name} onChange={event => setName(event.target.value)}/></label>
        <label><span>Brand (optional)</span><input maxLength={120} value={brand} onChange={event => setBrand(event.target.value)}/></label>
        <label><span>Description (optional)</span><textarea maxLength={4000} value={description} onChange={event => setDescription(event.target.value)}/></label>
        <label><span>Barcode (optional)</span><input maxLength={100} value={barcode} onChange={event => setBarcode(event.target.value)}/></label>
        <label><span>Source of product information</span><input required maxLength={255} value={provenance} placeholder="For example: the product packaging or manufacturer website" onChange={event => setProvenance(event.target.value)}/></label>
        <label><input type="checkbox" checked={rights} onChange={event => setRights(event.target.checked)}/> I have permission to share this product information.</label>
      </fieldset>
      {!allowed && <p>Your current marketplace access does not permit suggestions in this seller context.</p>}
      <button disabled={busy || loading || (!uncertain && !ready)} type="submit">{busy ? 'Submitting…' : uncertain ? 'Retry same suggestion' : 'Submit for review'}</button>
    </form>}
    <section className="workspace-panel"><h2>My suggestions</h2><p>Only your suggestions and their review results appear here.</p>
      {!loading && !rows.length && !error && <p>You have not submitted any suggestions.</p>}
      {rows.map(row => <article key={row.id}><h3>{[row.brand, row.name].filter(Boolean).join(' ')}</h3><p>{row.status === 'PENDING' ? 'Awaiting platform review' : row.status === 'APPROVED' ? 'Approved for catalogue use' : 'Not approved'}</p>
        {row.review_note && <p>{row.review_note}</p>}{row.barcode && <p>Barcode: {row.barcode}</p>}
        {row.status === 'APPROVED' && <Link href="/marketplace/new">Create a listing{row.barcode ? ' using barcode lookup' : ''}</Link>}
      </article>)}
      <div><button disabled={page === 1 || loading || busy} onClick={() => setPage(value => value - 1)}>Previous</button> Page {page} <button disabled={!next || loading || busy} onClick={() => setPage(value => value + 1)}>Next</button></div>
    </section>
  </div></main>;
}

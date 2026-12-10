import React, {useCallback, useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Button, Checkbox, Text} from 'react-native-paper';
import NetInfo from '@react-native-community/netinfo';
import {useFocusEffect, useRouter} from 'expo-router';
import type {MarketplaceCatalogueProposal, MarketplaceCatalogueProposalInput, MarketplaceListingOptions} from '@chemisttasker/shared-core';
import {useAuth} from '@/context/AuthContext';
import {chemistTaskerApi} from '@/config/api';
import {getSessionGeneration, watchSessionGeneration} from '@/utils/authSession';
import {ContentState} from '@/components/ui/ContentState';
import {ActionButtons, ChoiceChips, Field, InfoNote, ParityPage, Section} from '@/features/parity/ParityUI';
import {idempotencyKey} from '@/features/parity/utils';

const api = chemistTaskerApi.marketplace;

export default function CatalogueProposalsScreen() {
  const {user, isLoading, identityGeneration} = useAuth();
  const router = useRouter();
  const session = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  if (isLoading || (user && identityGeneration !== session)) return <ParityPage title="Catalogue suggestions" loading>{null}</ParityPage>;
  if (!user?.id) return <ParityPage title="Catalogue suggestions">
    <ContentState kind="forbidden" title="Sign in to suggest a product"
      description="Your suggestions and their review results stay with your account."
      actionLabel="Sign in" onAction={() => router.push('/login')}/>
    <Button mode="outlined" contentStyle={{minHeight:44}} onPress={() => router.replace('/marketplace')}>Browse Marketplace</Button>
  </ParityPage>;
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  return <CatalogueWorkspace key={`${user.id}:${session}:${authority}`} />;
}

function CatalogueWorkspace() {
  const router = useRouter();
  const [options, setOptions] = useState<MarketplaceListingOptions | null>(null);
  const [rows, setRows] = useState<MarketplaceCatalogueProposal[]>([]), [page, setPage] = useState(1), [next, setNext] = useState(false);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [availability, setAvailability] = useState<'check' | 'sign-in' | 'denied'>('check');
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [context, setContext] = useState<'PERSONAL' | 'PHARMACY'>('PERSONAL'), [pharmacy, setPharmacy] = useState(''), [category, setCategory] = useState('');
  const [name, setName] = useState(''), [brand, setBrand] = useState(''), [description, setDescription] = useState('');
  const [barcode, setBarcode] = useState(''), [provenance, setProvenance] = useState(''), [rights, setRights] = useState(false);
  const alive = useRef(true), focused = useRef(false), generation = useRef(0), sending = useRef(false), session = useRef(getSessionGeneration()).current;
  const pending = useRef<MarketplaceCatalogueProposalInput | null>(null);
  const sameAccount = () => alive.current && session === getSessionGeneration();
  useEffect(() => {alive.current = true; return () => {alive.current = false; generation.current++;};}, []);
  const load = useCallback(async () => {
    const request = ++generation.current;
    const current = () => alive.current && focused.current && request === generation.current && session === getSessionGeneration();
    if (!current()) return;
    setLoading(true); setError(''); setRows([]); setAvailability('check');
    try {
      const [access, proposals] = await Promise.all([api.getListingOptions(), api.listCatalogueProposals(page)]);
      if (!current()) return;
      if (typeof access?.can_trade_personally !== 'boolean' || typeof access?.can_trade_for_pharmacy !== 'boolean'
        || !Array.isArray(access.eligible_pharmacies) || !Array.isArray(access.personal_categories)
        || !Array.isArray(access.pharmacy_categories) || !Array.isArray(proposals?.results)) {
        throw new Error('Unconfirmed catalogue suggestions');
      }
      setOptions(access); setRows(proposals.results); setNext(Boolean(proposals.next));
      if (!access.can_trade_personally && access.can_trade_for_pharmacy) setContext('PHARMACY');
      else if (access.can_trade_personally && !access.can_trade_for_pharmacy) setContext('PERSONAL');
      setPharmacy(value => access.eligible_pharmacies.some(row => String(row.id) === value) ? value : String(access.eligible_pharmacies[0]?.id || ''));
    } catch (failure) {
      if (current()) {
        setOptions(null);
        const status = (failure as {status?:number} | null)?.status;
        if (status === 401 || status === 403) setAvailability(status === 401 ? 'sign-in' : 'denied');
        else setError('We couldn’t load your catalogue suggestions.');
      }
    } finally {if (current()) setLoading(false);}
  }, [page, session]);
  useFocusEffect(useCallback(() => {
    focused.current = true; void load();
    return () => {focused.current = false; generation.current++; setRows([]); if (pending.current) setUncertain(true);};
  }, [load]));
  const categories = context === 'PHARMACY' ? options?.pharmacy_categories || [] : options?.personal_categories || [];
  const allowed = context === 'PHARMACY' ? Boolean(options?.can_trade_for_pharmacy && options.eligible_pharmacies.some(row => String(row.id) === pharmacy)) : Boolean(options?.can_trade_personally);
  const ready = allowed && categories.some(row => String(row.id) === category) && name.trim() && provenance.trim() && rights;

  async function submit() {
    if (sending.current || !sameAccount() || !focused.current || (!pending.current && !ready)) return;
    const request = generation.current;
    const current = () => sameAccount() && focused.current && request === generation.current;
    sending.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const network = await NetInfo.fetch();
      if (!current()) return;
      if (network.isConnected === false || network.isInternetReachable === false) {setError('Reconnect to submit your suggestion. Your entries are kept here.'); return;}
      const body = pending.current || {
        client_request_id: idempotencyKey(), name: name.trim(), brand: brand.trim(), description: description.trim(),
        barcode: barcode.trim(), provenance: provenance.trim(), rights_attested: rights, category: Number(category),
        seller_context: context, pharmacy: context === 'PHARMACY' ? Number(pharmacy) : null,
      };
      pending.current = body;
      const result = await api.proposeCatalogueProduct(body);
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
    } finally {sending.current = false; if (sameAccount()) setBusy(false);}
  }

  const disabled = busy || uncertain;
  const browse = () => router.replace('/marketplace');
  if (availability !== 'check') return <ParityPage title="Catalogue suggestions">
    <ContentState kind="forbidden" title={availability === 'sign-in' ? 'Sign in to see your suggestions' : 'Catalogue suggestions aren’t available'}
      description="You can still browse approved Marketplace listings."
      actionLabel={availability === 'sign-in' ? 'Sign in' : 'Browse Marketplace'}
      onAction={availability === 'sign-in' ? () => router.push('/login') : browse}/>
    {availability === 'sign-in' ? <Button mode="outlined" contentStyle={{minHeight:44}} onPress={browse}>Browse Marketplace</Button> : null}
  </ParityPage>;
  const hasSellerContext = Boolean(options?.can_trade_personally || (options?.can_trade_for_pharmacy && options.eligible_pharmacies.length));
  return <ParityPage title="Catalogue suggestions" subtitle="Suggest an ordinary, non-medicine product for platform review." loading={loading} error={error} onRetry={load}>
    {notice ? <InfoNote title="Suggestion received">{notice}</InfoNote> : null}
    {options ? <Button disabled={loading || busy} onPress={() => void load()}>Refresh suggestions</Button> : null}
    {options && !hasSellerContext ? <ContentState kind="forbidden" title="You can’t suggest products from this account"
      description="You can still check your past suggestions or browse approved listings."
      actionLabel="Browse Marketplace" onAction={browse}/> : null}
    {error && !options ? <Button mode="outlined" contentStyle={{minHeight:44}} onPress={browse}>Browse Marketplace</Button> : null}
    {options && hasSellerContext ? <Section title="Suggest a product" description="The information becomes available in catalogue lookup only after platform approval.">
      <Text>Seller context</Text><ChoiceChips disabled={disabled} value={context} onChange={value => {setContext(value as 'PERSONAL' | 'PHARMACY'); setCategory('');}} options={[
        ...(options.can_trade_personally ? [{value: 'PERSONAL', label: 'Personal'}] : []), ...(options.can_trade_for_pharmacy ? [{value: 'PHARMACY', label: 'Pharmacy'}] : []),
      ]}/>
      {context === 'PHARMACY' ? <><Text>Pharmacy</Text><ChoiceChips disabled={disabled} value={pharmacy} onChange={setPharmacy} options={options.eligible_pharmacies.map(row => ({value: String(row.id), label: row.label}))}/></> : null}
      <Text>Category</Text><ChoiceChips disabled={disabled} value={category} onChange={setCategory} options={categories.map(row => ({value: String(row.id), label: row.name}))}/>
      <Field label="Product name" disabled={disabled} value={name} onChangeText={value => setName(value.slice(0, 240))}/>
      <Field label="Brand (optional)" disabled={disabled} value={brand} onChangeText={value => setBrand(value.slice(0, 120))}/>
      <Field label="Description (optional)" disabled={disabled} value={description} multiline onChangeText={value => setDescription(value.slice(0, 4000))}/>
      <Field label="Barcode (optional)" disabled={disabled} value={barcode} onChangeText={value => setBarcode(value.slice(0, 100))}/>
      <Field label="Source of product information" placeholder="Product packaging or manufacturer website" disabled={disabled} value={provenance} onChangeText={value => setProvenance(value.slice(0, 255))}/>
      <Checkbox.Item label="I have permission to share this product information." disabled={disabled} status={rights ? 'checked' : 'unchecked'} onPress={() => setRights(value => !value)}/>
      {!allowed ? <Text>Your current marketplace access does not permit suggestions in this seller context.</Text> : null}
      <Button mode="contained" loading={busy} disabled={busy || loading || (!uncertain && !ready)} onPress={() => void submit()}>{uncertain ? 'Retry same suggestion' : 'Submit for review'}</Button>
    </Section> : null}
    <Section title="My suggestions" description="Only your suggestions and their review results appear here.">
      {!loading && !rows.length && !error ? <Text>You have not submitted any suggestions.</Text> : null}
      {rows.map(row => <Section key={row.id} title={[row.brand, row.name].filter(Boolean).join(' ')}>
        <Text>{row.status === 'PENDING' ? 'Awaiting platform review' : row.status === 'APPROVED' ? 'Approved for catalogue use' : 'Not approved'}</Text>
        {row.review_note ? <Text>{row.review_note}</Text> : null}{row.barcode ? <Text>Barcode: {row.barcode}</Text> : null}
        {row.status === 'APPROVED' ? <Button onPress={() => router.push('/marketplace/new/seller' as any)}>Create a listing{row.barcode ? ' using barcode lookup' : ''}</Button> : null}
      </Section>)}
      <ActionButtons><Button disabled={page === 1 || loading || busy} onPress={() => setPage(value => value - 1)}>Previous</Button><Text>Page {page}</Text><Button disabled={!next || loading || busy} onPress={() => setPage(value => value + 1)}>Next</Button></ActionButtons>
    </Section>
  </ParityPage>;
}

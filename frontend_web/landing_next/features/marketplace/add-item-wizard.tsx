'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  ImagePlus,
  LockKeyhole,
  PackagePlus,
  ScanLine,
  ShieldCheck,
  Shirt,
  Store,
  Tag,
  Truck,
  UserRound,
  X,
} from 'lucide-react';
import { loginHref } from '@/shared/browser-session';
import { useSession } from '@/shared/session-provider';
import { marketplaceApi, type Blocker } from './api';
import MarketplaceAccessSteps from './access-steps';
import styles from './add-item-wizard.module.css';

type PharmacyOption = { id: number; label: string; suburb: string; state: string };
type Category = {
  id: number;
  slug: string;
  name: string;
  description: string;
  context: string;
  permitted_modes: string[];
  maximum_buyer_roles: string[];
};
type ListingOptions = {
  can_trade_personally: boolean;
  can_trade_for_pharmacy: boolean;
  role_code: string | null;
  role_label: string | null;
  blockers: Blocker[];
  eligible_pharmacies: PharmacyOption[];
  role_guidance: string[];
  personal_categories: Category[];
  pharmacy_categories: Category[];
  ethical_entry_available: boolean;
};
type Context = 'PERSONAL' | 'PHARMACY';

const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Pharmacy owners',
  PHARMACIST: 'Pharmacists',
  INTERN: 'Intern pharmacists',
  TECHNICIAN: 'Dispensary technicians',
  ASSISTANT: 'Pharmacy assistants',
  STUDENT: 'Pharmacy students',
  EXPLORER: 'People new to pharmacy',
  CAREER_SWITCHER: 'Career explorers',
};

type OptionsFailure = 'retry' | 'denied' | 'sign-in';
type OptionsResult = { account: string; value: ListingOptions } | { account: string; failure: OptionsFailure };

const STEP_TITLES = [
  'What are you listing?',
  'Listing mode',
  'Choose category',
  'Item details & photos',
  'Audience & visibility',
  'Location & delivery',
  'Privacy-safe preview',
  'Save draft or submit',
];

export default function AddItemWizard() {
  const session = useSession();
  // A different verified seller cannot inherit this seller’s fields, photos or result.
  // Rechecking options for the same seller keeps their unsaved draft intact.
  return <ListingForm key={session.user?.id ?? 'guest'} session={session} />;
}

function ListingForm({ session }: { session: ReturnType<typeof useSession> }) {
  const router = useRouter();

  const [optionsResult, setOptionsResult] = useState<OptionsResult>();
  const optionsRequest = useRef(0);
  const [error, setError] = useState('');
  const [context, setContext] = useState<Context>();
  const [step, setStep] = useState(1);
  const [categoryId, setCategoryId] = useState<number>();
  const [mode, setMode] = useState('SELL');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [condition, setCondition] = useState('Used');
  const [quantity, setQuantity] = useState(1);
  const [brandModel, setBrandModel] = useState('');
  const [amount, setAmount] = useState('');
  const [desiredSwap, setDesiredSwap] = useState('');
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const photoUrls = useRef(new Set<string>());

  const [suburb, setSuburb] = useState('');
  const [state, setState] = useState('QLD');
  const [postcode, setPostcode] = useState('');
  const [pickup, setPickup] = useState('');
  const [delivery, setDelivery] = useState('PICKUP');
  const [postagePayer, setPostagePayer] = useState('BUYER');
  const [postageOrganiser, setPostageOrganiser] = useState('SELLER');
  const [quoteRequired, setQuoteRequired] = useState(false);

  const [buyerRoles, setBuyerRoles] = useState<string[]>([]);
  const [pharmacyId, setPharmacyId] = useState<number>();
  const [maximumCircle, setMaximumCircle] = useState('PLATFORM');
  const [barcode, setBarcode] = useState('');
  const [lookupMessage, setLookupMessage] = useState('');
  const [catalogueProduct, setCatalogueProduct] = useState<{id: number; category: number} | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const lookupSending = useRef(false);
  const [created, setCreated] = useState<{ id: string; publication_status?: string }>();
  const [busy, setBusy] = useState(false);
  // One receipt per draft, including retries after an uncertain create response.
  const createReceipt = useRef<string>(crypto.randomUUID());
  const durable = useRef<{ id: string; version: number; audienceCircle: string | null } | null>(null);
  const uploaded = useRef(new Map<string, number | undefined>());
  // One upload key per chosen photo, so a retry after an unobserved response replays it instead of adding a copy.
  const photoKeys = useRef(new Map<string, string>());
  const removingPhoto = useRef(false);
  const completing = useRef(false);
  const generation = useRef(0);
  const account = String(session.user?.id ?? 'anonymous');
  const accountRef = useRef(account);
  const currentOptions = session.status === 'authenticated' && optionsResult?.account === account
    ? optionsResult : undefined;
  const options = currentOptions && 'value' in currentOptions ? currentOptions.value : undefined;
  const optionsFailure = currentOptions && 'failure' in currentOptions ? currentOptions.failure : undefined;
  if (accountRef.current !== account) {
    // Changing identity invalidates both the in-flight continuation and any
    // durable listing receipt; a new user must never PATCH the previous user's ID.
    generation.current++;
    optionsRequest.current++;
    completing.current = false;
    durable.current = null;
    uploaded.current.clear();
    photoKeys.current.clear();
    createReceipt.current = crypto.randomUUID();
    accountRef.current = account;
  }
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      completing.current = false;
    };
  }, []);
  useEffect(() => {
    generation.current++;
    completing.current = false;
    setCatalogueProduct(null);
    setLookupMessage('');
    setLookupBusy(false);
    lookupSending.current = false;
    return () => { generation.current++; completing.current = false; };
  }, [account]);
  useEffect(() => () => {
    for (const url of photoUrls.current) URL.revokeObjectURL(url);
    photoUrls.current.clear();
  }, []);

  const refreshOptions = useCallback(async () => {
    if (session.status !== 'authenticated') return;
    const request = ++optionsRequest.current;
    const ownsRequest = () => mounted.current && optionsRequest.current === request && accountRef.current === account;
    setOptionsResult(undefined);
    try {
      const next = await marketplaceApi.getListingOptions();
      if (!ownsRequest()) return;
      setOptionsResult({ account, value: next });
      setPharmacyId(next.eligible_pharmacies[0]?.id);
    } catch (reason) {
      if (!ownsRequest()) return;
      const status = (reason as { status?: number } | null)?.status;
      const failure = status === 401 ? 'sign-in' : status === 403 || status === 404 ? 'denied' : 'retry';
      setOptionsResult({ account, failure });
    }
  }, [account, session.status]);

  useEffect(() => {
    if (session.status !== 'authenticated') return;
    let active = true;
    // Skip the read if this mount is synchronously discarded (e.g. Strict Mode).
    void Promise.resolve().then(() => { if (active) return refreshOptions(); });
    return () => { active = false; optionsRequest.current++; };
  }, [session.status, refreshOptions]);

  const categories = useMemo(
    () => (context === 'PHARMACY' ? options?.pharmacy_categories || [] : options?.personal_categories || []),
    [context, options]
  );
  const category = categories.find((row) => row.id === categoryId);

  useEffect(() => {
    if (!category) return;
    setBuyerRoles(context === 'PHARMACY' ? ['OWNER'] : [...category.maximum_buyer_roles]);
    if (!category.permitted_modes.includes(mode)) setMode(category.permitted_modes[0] || 'SELL');
  }, [categoryId, context]);

  function handlePhotoAdd(files: FileList | null) {
    if (!files) return;
    const incoming = Array.from(files).slice(0, 6 - photos.length);
    const newItems = incoming.map((file) => {
      const url = URL.createObjectURL(file);
      photoUrls.current.add(url);
      return { file, url };
    });
    setPhotos((prev) => [...prev, ...newItems].slice(0, 6));
  }

  async function handlePhotoRemove(index: number) {
    const target = photos[index];
    if (!target || removingPhoto.current) return;
    removingPhoto.current = true;
    setBusy(true);
    try {
      const id = uploaded.current.get(target.url);
      if (uploaded.current.has(target.url)) {
        if (id == null) throw new Error('This uploaded photo cannot be removed here.');
        await marketplaceApi.deleteImage(id);
        uploaded.current.delete(target.url);
      }
      URL.revokeObjectURL(target.url);
      photoUrls.current.delete(target.url);
      setPhotos((prev) => prev.filter((item) => item !== target));
    } catch (reason) {
      setError((reason as Error).message || 'Unable to remove photo.');
    } finally {
      removingPhoto.current = false;
      setBusy(false);
    }
  }

  async function lookup() {
    if (!barcode.trim() || lookupSending.current || busy) return;
    const capturedAccount = account, attempt = generation.current;
    const current = () => mounted.current && accountRef.current === capturedAccount && generation.current === attempt;
    lookupSending.current = true;
    setLookupBusy(true);
    setLookupMessage('Looking up barcode…');
    try {
      const data = await marketplaceApi.lookupCatalogue({ barcode: barcode.trim() });
      if (!current()) return;
      const product = data.results?.[0];
      if (!product) {
        setCatalogueProduct(null);
        setLookupMessage('No reviewed ordinary product matched. Enter it manually.');
        return;
      }
      const matched = categories.find((row) => row.slug === product.category?.slug);
      if (!matched) {setCatalogueProduct(null); setLookupMessage('This product is not available in the selected seller context. Choose an eligible category or enter manual details.'); return;}
      setTitle(product.name);
      if (product.description) setDescription(product.description);
      setCategoryId(matched.id);
      setCatalogueProduct({id: product.id, category: matched.id});
      setLookupMessage('Product details added from the reviewed catalogue.');
    } catch (reason) {
      if (current()) setLookupMessage((reason as Error).message);
    } finally {lookupSending.current = false; if (current()) setLookupBusy(false);}
  }

  async function handleComplete(submitForReview: boolean) {
    if (!context || !category || completing.current || session.status !== 'authenticated') return;
    const capturedAccount = account, attempt = ++generation.current;
    const current = () => mounted.current && accountRef.current === capturedAccount
      && generation.current === attempt;
    completing.current = true;
    setBusy(true);
    setError('');
    try {
      const createBody = {
        seller_context: context,
        pharmacy: context === 'PHARMACY' ? pharmacyId : null,
        category: category.id,
        catalogue_product: catalogueProduct?.category === category.id ? catalogueProduct.id : null,
        mode,
        title,
        description: brandModel ? `${description}\n\nBrand/Model: ${brandModel}` : description,
        attributes: { barcode: barcode || undefined, brand_model: brandModel || undefined },
        condition,
        quantity,
        unit: 'item',
        amount: mode === 'SELL' ? amount : '0',
        desired_swap: mode === 'SWAP' ? desiredSwap : '',
        suburb,
        state,
        postcode,
        private_pickup_details: pickup,
        allowed_buyer_roles: buyerRoles,
        delivery: {
          method: delivery,
          postage_payer: delivery === 'PICKUP' ? '' : postagePayer,
          postage_organiser: delivery === 'PICKUP' ? '' : postageOrganiser,
          quote_required: quoteRequired,
        },
        client_request_id: createReceipt.current,
      } as Parameters<typeof marketplaceApi.createListing>[0];


      if (!current()) return;
      let receipt = durable.current;
      if (receipt) {
        const revised = await marketplaceApi.updateListing(receipt.id, {
          ...createBody, expected_version: receipt.version,
        });
        if (!current()) return;
        receipt = { ...receipt, version: revised.version };
        durable.current = receipt;
      } else {
        const listing = await marketplaceApi.createListing(createBody);
        if (!current()) return;
        receipt = { id: String(listing.id), version: listing.version, audienceCircle: null };
        durable.current = receipt;
      }

      if (context === 'PHARMACY' && receipt.audienceCircle !== maximumCircle) {
        const audience = await marketplaceApi.updateAudience(receipt.id, {
          expected_version: receipt.version,
          current_circle: 'OWNED_CHAIN', maximum_circle: maximumCircle, schedule: [],
        });
        if (!current()) return;
        receipt = { ...receipt, version: audience.version, audienceCircle: maximumCircle };
        durable.current = receipt;
      }

      for (const item of photos) {
        if (uploaded.current.has(item.url)) continue;
        if (!current()) return;
        const formData = new FormData();
        formData.append('image', item.file);
        // Never swallow an upload failure or claim publication with missing photos.
        const key = photoKeys.current.get(item.url) ?? crypto.randomUUID();
        photoKeys.current.set(item.url, key);
        const image = await marketplaceApi.uploadImage(receipt.id, formData, key);
        if (!current()) return;
        uploaded.current.set(item.url, image?.id);
      }

      let finalStatus = 'DRAFT';
      if (submitForReview) {
        if (!current()) return;
        const result = await marketplaceApi.actOnListing(receipt.id, 'submit', receipt.version);
        if (!current()) return;
        finalStatus = result.publication_status || 'PENDING_REVIEW';
        durable.current = { ...receipt, version: result.version ?? receipt.version };
      }
      if (!current()) return;
      setCreated({ id: receipt.id, publication_status: finalStatus });
      for (const url of photoUrls.current) URL.revokeObjectURL(url);
      photoUrls.current.clear();
      setPhotos([]);
    } catch (reason) {
      if (current()) setError((reason as Error).message || 'Listing could not be completed. Retry your draft.');
    } finally {
      if (current()) {
        completing.current = false;
        setBusy(false);
      }
    }
  }

  if (session.status === 'loading' || (!options && !optionsFailure && session.status === 'authenticated')) {
    return (
      <main className="market-workspace">
        <div className="container workspace-loading" role="status">Preparing your marketplace listing options…</div>
      </main>
    );
  }

  if (session.status === 'anonymous') {
    return (
      <main className="market-workspace">
        <div className="container">
          <section className="workspace-panel">
            <PackagePlus />
            <h1>Sign in to add an item</h1>
            <p>We will return you to this pathway after sign-in.</p>
            <a className="button primary" href={loginHref('/marketplace/new')}>
              Sign in to list
            </a>
          </section>
        </div>
      </main>
    );
  }

  if (!options) {
    const denied = optionsFailure === 'denied';
    const signIn = optionsFailure === 'sign-in';
    return (
      <main className="market-workspace">
        <div className="container">
          <section className="workspace-panel">
            <PackagePlus aria-hidden="true" />
            <h1>{denied ? 'Listing isn’t available for this account' : signIn ? 'Sign in to add an item' : 'Marketplace unavailable'}</h1>
            <p role="status">{denied ? 'You can still browse the marketplace.' : signIn
              ? 'Sign in again to open your listing options.' : session.status === 'unavailable'
                ? 'We couldn’t check your account. Try again to continue.'
                : 'We couldn’t load your listing options. Try again to continue.'}</p>
            <div className={styles.actions}>
              {!denied && !signIn && (
                <button type="button" className="button primary"
                  onClick={() => void (session.status === 'unavailable' ? session.reload() : refreshOptions())}>Try again</button>
              )}
              {signIn && <Link className="button primary" href={loginHref('/marketplace/new')}>Sign in to list</Link>}
              <Link className="button secondary" href="/marketplace">Back to marketplace</Link>
            </div>
          </section>
        </div>
      </main>
    );
  }

  if (options.blockers.length) {
    return (
      <main className="market-workspace">
        <div className="container">
          <Header step={1} />
          <section className="workspace-panel">
            <LockKeyhole />
            <h2>Complete these steps before listing</h2>
            <MarketplaceAccessSteps blockers={options.blockers} role={options.role_code} onAccepted={refreshOptions} />
          </section>
        </div>
      </main>
    );
  }

  if (created) {
    const isSubmitted = created.publication_status && created.publication_status !== 'DRAFT';
    return (
      <main className="market-workspace">
        <div className="container">
          <section className="workspace-panel workspace-empty">
            <CheckCircle2 />
            <h1>{isSubmitted ? 'Listing published' : 'Draft created'}</h1>
            <p>
              {isSubmitted
                ? 'Your item is published. It can be reported for moderation.'
                : 'Your draft has been saved. It remains private until you publish it.'}
            </p>
            <div className={styles.actions}>
              <Link className="button primary" href="/marketplace/mine">
                Open my listings
              </Link>
              <button
                className="button secondary"
                onClick={() => {
                  durable.current = null;
                  uploaded.current.clear();
                  photoKeys.current.clear();
                  createReceipt.current = crypto.randomUUID();
                  setCreated(undefined);
                  setContext(undefined);
                  setStep(1);
                  setCategoryId(undefined);
                  setPhotos([]);
                  setTitle('');
                  setDescription('');
                }}
              >
                Add another item
              </button>
            </div>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="market-workspace">
      <div className="container">
        <Header step={step} />

        {/* Step 1: Seller Context */}
        {step === 1 && (
          <section className={styles.contextGrid}>
            {options.can_trade_personally && (
              <button
                className={styles.contextCard}
                onClick={() => {
                  setContext('PERSONAL');
                  setStep(2);
                }}
              >
                <UserRound />
                <strong>Personal item</strong>
                <span>Something you personally own, within categories available for your verified role.</span>
              </button>
            )}
            {options.can_trade_for_pharmacy && (
              <button
                className={styles.contextCard}
                onClick={() => {
                  setContext('PHARMACY');
                  setStep(2);
                }}
              >
                <Store />
                <strong>Pharmacy-owned item</strong>
                <span>Fixtures, furniture and approved ordinary stock owned by a pharmacy you currently own.</span>
              </button>
            )}
            {options.ethical_entry_available && (
              <button
                className={`${styles.contextCard} ${styles.ethical}`}
                onClick={() => router.push('/marketplace/ethical/listings/new')}
              >
                <LockKeyhole />
                <strong>Medicine / ethical stock</strong>
                <span>Private only. Pharmacy approval and exact owner/admin authority are checked.</span>
              </button>
            )}
            <aside className={styles.guidance}>
              <h2>For {options.role_label || 'your role'}</h2>
              <ul>
                {options.role_guidance.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </aside>
          </section>
        )}

        {/* Step 2: Mode (Sell, Swap, Free) */}
        {step === 2 && context && (
          <section className="workspace-panel">
            <Back onClick={() => setStep(1)} />
            <h2>How would you like to list this item?</h2>
            <p>Choose whether to sell at a set price, propose an exchange, or give it away freely.</p>
            <div className={styles.modeGrid}>
              <button
                type="button"
                className={`${styles.modeCard} ${mode === 'SELL' ? styles.selected : ''}`}
                onClick={() => setMode('SELL')}
              >
                <Tag />
                <strong>Sell</strong>
                <span>Set an asking price in AUD</span>
              </button>
              <button
                type="button"
                className={`${styles.modeCard} ${mode === 'SWAP' ? styles.selected : ''}`}
                onClick={() => setMode('SWAP')}
              >
                <Store />
                <strong>Swap</strong>
                <span>Exchange for other equipment or study gear</span>
              </button>
              <button
                type="button"
                className={`${styles.modeCard} ${mode === 'FREE' ? styles.selected : ''}`}
                onClick={() => setMode('FREE')}
              >
                <CheckCircle2 />
                <strong>Free</strong>
                <span>Pass it forward to a colleague at no cost</span>
              </button>
            </div>
            <div className={styles.actions}>
              <button className="button primary" onClick={() => setStep(3)}>
                Continue to Category <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* Step 3: Category Selection */}
        {step === 3 && context && (
          <section className="workspace-panel">
            <Back onClick={() => setStep(2)} />
            <h2>Choose the appropriate category</h2>
            <p>Only categories approved for your verified role and seller context are shown.</p>
            <div className={styles.categoryGrid}>
              {categories.map((row) => (
                <button
                  key={row.id}
                  className={`${styles.categoryCard} ${categoryId === row.id ? styles.selected : ''}`}
                  onClick={() => setCategoryId(row.id)}
                >
                  {row.slug.includes('workwear') ? (
                    <Shirt />
                  ) : row.slug.includes('fixtures') || row.slug.includes('stock') ? (
                    <Building2 />
                  ) : (
                    <BookOpen />
                  )}
                  <strong>{row.name}</strong>
                  <span>{row.description}</span>
                </button>
              ))}
            </div>
            {context === 'PHARMACY' && (
              <label className={styles.field}>
                <span>Listing pharmacy</span>
                <select value={pharmacyId || ''} onChange={(e) => setPharmacyId(Number(e.target.value))}>
                  {options.eligible_pharmacies.map((row) => (
                    <option value={row.id} key={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className={styles.actions}>
              <button className="button primary" disabled={!categoryId} onClick={() => setStep(4)}>
                Continue to Details <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* Step 4: Item Details & Photos */}
        {step === 4 && context && category && (
          <section className="workspace-panel">
            <Back onClick={() => setStep(3)} />
            <h2>Item details & photos</h2>

            <div className={styles.lookup}>
              <label>
                <span>Barcode lookup (optional)</span>
                <input
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Scan or enter barcode"
                />
              </label>
              <button className="button secondary" type="button" disabled={lookupBusy || busy} onClick={() => void lookup()}>
                <ScanLine size={16} /> Lookup
              </button>
              {lookupMessage && <p>{lookupMessage}</p>}
              <Link href="/marketplace/catalogue">Suggest a missing catalogue product</Link>
            </div>

            <div className={styles.formGrid}>
              <label>
                <span>Title</span>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. AMH 2024 Reference Guide"
                  required
                />
              </label>
              <label>
                <span>Condition</span>
                <select value={condition} onChange={(e) => setCondition(e.target.value)}>
                  <option value="New">Brand new / unused</option>
                  <option value="Like new">Like new</option>
                  <option value="Good">Good condition</option>
                  <option value="Used">Used / functional</option>
                </select>
              </label>
              <label>
                <span>Quantity</span>
                <input
                  type="number"
                  min="1"
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                  required
                />
              </label>
              <label>
                <span>Brand / Model (optional)</span>
                <input
                  value={brandModel}
                  onChange={(e) => setBrandModel(e.target.value)}
                  placeholder="e.g. Casio fx-82AU"
                />
              </label>
              {mode === 'SELL' && (
                <label>
                  <span>Price AUD ($)</span>
                  <input
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="0.00"
                    required
                  />
                </label>
              )}
              {mode === 'SWAP' && (
                <label className={styles.full}>
                  <span>Requested swap item</span>
                  <input
                    value={desiredSwap}
                    onChange={(e) => setDesiredSwap(e.target.value)}
                    placeholder="What would you like in exchange?"
                    required
                  />
                </label>
              )}
              <label className={styles.full}>
                <span>Description</span>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe condition, edition, markings, or included accessories..."
                  required
                />
              </label>
            </div>

            {/* Photo Upload Section */}
            <div className={styles.photoSection}>
              <div className={styles.photoSectionHeader}>
                <span>Photos ({photos.length}/6)</span>
                {photos.length < 6 && (
                  <label className="button secondary small" style={{ cursor: 'pointer' }}>
                    <ImagePlus size={15} /> Choose photos
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      style={{ display: 'none' }}
                      onChange={(e) => handlePhotoAdd(e.target.files)}
                    />
                  </label>
                )}
              </div>
              {photos.length > 0 ? (
                <div className={styles.photoThumbnails}>
                  {photos.map((item, idx) => (
                    <div key={idx} className={styles.photoThumb}>
                      <img src={item.url} alt={`Upload ${idx + 1}`} />
                      <button
                        type="button"
                        className={styles.photoRemove}
                        disabled={busy}
                        onClick={() => void handlePhotoRemove(idx)}
                        aria-label="Remove photo"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: 12, color: 'var(--body)' }}>
                  Adding clear photos helps items trade faster. Upload up to 6 images.
                </p>
              )}
            </div>

            <div className={styles.actions}>
              <button
                className="button primary"
                disabled={
                  !title.trim() ||
                  !description.trim() ||
                  (mode === 'SELL' && !Number(amount)) ||
                  (mode === 'SWAP' && !desiredSwap.trim())
                }
                onClick={() => setStep(5)}
              >
                Continue to Audience <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* Step 5: Audience & Visibility */}
        {step === 5 && context && category && (
          <section className="workspace-panel">
            <Back onClick={() => setStep(4)} />
            <h2>Audience & responders</h2>

            {context === 'PERSONAL' ? (
              <>
                <p>Select which verified pharmacy roles are eligible to view and respond to this listing.</p>
                <div className={styles.roleChecks}>
                  {category.maximum_buyer_roles.map((role) => (
                    <label key={role}>
                      <input
                        type="checkbox"
                        checked={buyerRoles.includes(role)}
                        onChange={(e) =>
                          setBuyerRoles((current) =>
                            e.target.checked
                              ? [...new Set([...current, role])]
                              : current.filter((v) => v !== role)
                          )
                        }
                      />
                      <span>{ROLE_LABELS[role] || role}</span>
                    </label>
                  ))}
                </div>
              </>
            ) : (
              <div className={styles.audience}>
                <h3>Owner-network escalation</h3>
                <p>
                  Pharmacy listings begin safely at your <strong>Owned Chain</strong>. Select the furthest network circle
                  it may later escalate to.
                </p>
                <label>
                  <span>Maximum audience ceiling</span>
                  <select value={maximumCircle} onChange={(e) => setMaximumCircle(e.target.value)}>
                    <option value="OWNED_CHAIN">Owned chain only</option>
                    <option value="ORGANISATION">Organisation owners</option>
                    <option value="PLATFORM">All eligible ChemistTasker pharmacy owners</option>
                  </select>
                </label>
              </div>
            )}

            <div className={styles.actions}>
              <button
                className="button primary"
                disabled={!buyerRoles.length && context === 'PERSONAL'}
                onClick={() => setStep(6)}
              >
                Continue to Delivery <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* Step 6: Location & Delivery */}
        {step === 6 && context && category && (
          <section className="workspace-panel">
            <Back onClick={() => setStep(5)} />
            <h2>Location & delivery terms</h2>
            <div className={styles.formGrid}>
              <label>
                <span>Suburb</span>
                <input
                  value={suburb}
                  onChange={(e) => setSuburb(e.target.value)}
                  placeholder="e.g. Brisbane"
                  required
                />
              </label>
              <label>
                <span>State</span>
                <select value={state} onChange={(e) => setState(e.target.value)}>
                  <option value="QLD">Queensland (QLD)</option>
                  <option value="NSW">New South Wales (NSW)</option>
                  <option value="VIC">Victoria (VIC)</option>
                  <option value="WA">Western Australia (WA)</option>
                  <option value="SA">South Australia (SA)</option>
                  <option value="TAS">Tasmania (TAS)</option>
                  <option value="ACT">Australian Capital Territory (ACT)</option>
                  <option value="NT">Northern Territory (NT)</option>
                </select>
              </label>
              <label>
                <span>Postcode</span>
                <input
                  value={postcode}
                  onChange={(e) => setPostcode(e.target.value)}
                  placeholder="e.g. 4000"
                />
              </label>
              <label>
                <span>Delivery method</span>
                <select value={delivery} onChange={(e) => setDelivery(e.target.value)}>
                  <option value="PICKUP">Pickup only</option>
                  <option value="POSTAGE">Postage only</option>
                  <option value="BOTH">Pickup or postage</option>
                </select>
              </label>

              {delivery !== 'PICKUP' && (
                <>
                  <label>
                    <span>Who pays postage?</span>
                    <select value={postagePayer} onChange={(e) => setPostagePayer(e.target.value)}>
                      <option value="BUYER">Buyer pays</option>
                      <option value="SELLER">Seller pays (included)</option>
                    </select>
                  </label>
                  <label>
                    <span>Who organises postage?</span>
                    <select value={postageOrganiser} onChange={(e) => setPostageOrganiser(e.target.value)}>
                      <option value="SELLER">Seller organises dispatch</option>
                      <option value="BUYER">Buyer provides shipping label</option>
                    </select>
                  </label>
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={quoteRequired}
                      onChange={(e) => setQuoteRequired(e.target.checked)}
                    />
                    <span>Postage quote required prior to agreement</span>
                  </label>
                </>
              )}

              <label className={styles.full}>
                <span>Private pickup instructions (hidden until agreed)</span>
                <textarea
                  value={pickup}
                  onChange={(e) => setPickup(e.target.value)}
                  placeholder="Specific room, collection times or access instructions..."
                />
              </label>
            </div>

            <div className={styles.actions}>
              <button
                className="button primary"
                disabled={!suburb.trim() || !state.trim()}
                onClick={() => setStep(7)}
              >
                Review Listing <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* Step 7: Privacy-Safe Preview */}
        {step === 7 && context && category && (
          <section className="workspace-panel">
            <Back onClick={() => setStep(6)} />
            <h2>Privacy-safe listing preview</h2>
            <p>This is what eligible members will see in the catalogue. Your private address is never exposed.</p>

            <div className={styles.preview}>
              <span className={styles.previewCategory}>
                {context === 'PHARMACY' ? 'Pharmacy-owned asset' : 'Personal item'} · {mode}
              </span>
              <h3>{title}</h3>
              <p className={styles.previewDescription}>{description}</p>

              {photos.length > 0 && (
                <div className={styles.photoThumbnails} style={{ marginBottom: 18 }}>
                  {photos.map((item, idx) => (
                    <div key={idx} className={styles.photoThumb} style={{ width: 84, height: 84 }}>
                      <img src={item.url} alt={`Preview ${idx + 1}`} />
                    </div>
                  ))}
                </div>
              )}

              <dl>
                <div>
                  <dt>Category</dt>
                  <dd>{category.name}</dd>
                </div>
                <div>
                  <dt>Condition & Quantity</dt>
                  <dd>
                    {condition} · {quantity} unit{quantity > 1 ? 's' : ''}
                  </dd>
                </div>
                <div>
                  <dt>Mode & Value</dt>
                  <dd>
                    {mode === 'SELL' ? `$${parseFloat(amount || '0').toFixed(2)} AUD` : mode === 'SWAP' ? desiredSwap : 'Free'}
                  </dd>
                </div>
                <div>
                  <dt>Public Location</dt>
                  <dd>
                    {suburb}, {state}
                  </dd>
                </div>
                <div>
                  <dt>Delivery</dt>
                  <dd>{delivery === 'PICKUP' ? 'Local pickup' : delivery === 'POSTAGE' ? 'Postage' : 'Pickup or postage'}</dd>
                </div>
                <div>
                  <dt>Eligible Responders</dt>
                  <dd>{buyerRoles.map((role) => ROLE_LABELS[role] || role).join(', ')}</dd>
                </div>
              </dl>

              <div className={styles.privacyNotice}>
                <ShieldCheck size={20} />
                <span>
                  <strong>Privacy Protected:</strong> Your private pickup details and personal identity are withheld from
                  the public catalogue and only shared once an exchange is mutually confirmed.
                </span>
              </div>
            </div>

            <div className={styles.actions}>
              <button className="button primary" onClick={() => setStep(8)}>
                Proceed to Submit <ArrowRight size={16} />
              </button>
            </div>
          </section>
        )}

        {/* Step 8: Save Draft / Submit */}
        {step === 8 && context && category && (
          <section className="workspace-panel">
            <Back onClick={() => setStep(7)} />
            <h2>Ready to finalize</h2>
            <p>You can save this listing as a private draft to edit later, or publish it now.</p>

            {error && (
              <p className="workspace-alert" role="alert">
                {error}
              </p>
            )}

            <div className={styles.actions}>
              <button
                className="button secondary"
                type="button"
                disabled={busy}
                onClick={() => void handleComplete(false)}
              >
                {busy ? 'Saving...' : 'Save as private draft'}
              </button>
              <button
                className="button primary"
                type="button"
                disabled={busy}
                onClick={() => void handleComplete(true)}
              >
                <PackagePlus size={16} />
                {busy ? 'Submitting...' : 'Publish listing'}
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

function Header({ step }: { step: number }) {
  return (
    <header className={styles.header}>
      <p>ADD TO MARKETPLACE</p>
      <h1>{STEP_TITLES[step - 1] || 'Create listing'}</h1>
      <div className={styles.stepper}>
        {STEP_TITLES.map((title, idx) => {
          const stepNum = idx + 1;
          const isActive = step === stepNum;
          const isComplete = step > stepNum;
          return (
            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div
                className={`${styles.stepDot} ${
                  isActive ? styles.stepDotActive : isComplete ? styles.stepDotComplete : ''
                }`}
              >
                <span
                  className={`${styles.stepBadge} ${
                    isActive ? styles.stepBadgeActive : isComplete ? styles.stepBadgeComplete : ''
                  }`}
                >
                  {isComplete ? '✓' : stepNum}
                </span>
                <span className="desktop-break">{title}</span>
              </div>
              {idx < STEP_TITLES.length - 1 && <div className={styles.stepLine} />}
            </div>
          );
        })}
      </div>
    </header>
  );
}

function Back({ onClick }: { onClick: () => void }) {
  return (
    <button className={styles.back} type="button" onClick={onClick}>
      <ArrowLeft size={16} /> Back
    </button>
  );
}

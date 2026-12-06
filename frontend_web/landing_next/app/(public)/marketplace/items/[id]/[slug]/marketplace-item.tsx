'use client';

import Link from 'next/link';
import {ArrowLeft, ArrowRight, MapPin, PackageOpen, RefreshCw, ShieldCheck, Truck} from 'lucide-react';
import {useCallback,useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {useSession} from '@/shared/session-provider';
import {getSessionGeneration,loginHref} from '@/shared/browser-session';
import {type GoodsAccess} from '@/features/marketplace/api';
import {chemistTaskerApi} from '@/lib/chemisttasker-api';
import {marketplaceImageUrl} from '@/lib/marketplace-image-url';
import {ApiError} from '@chemisttasker/shared-core';

type ListingImage={url?:string;derivative_url?:string;alt?:string};
type Listing={id:string|number;title:string;description?:string;summary?:string;category?:string|{name?:string};condition?:string;mode?:string;item_amount?:number|string|null;currency?:string;seller_role_label?:string;coarse_location?:string;permitted_buyer_labels?:string[];delivery_options?:string[];postage_payer?:string;postage_organiser?:string;image_url?:string;images?:ListingImage[]};

function textCategory(listing:Listing){return typeof listing.category==='string'?listing.category:listing.category?.name||'Approved goods';}
function price(listing:Listing){if(listing.mode==='FREE')return 'Free';if(listing.mode==='SWAP')return 'Swap';const amount=Number(listing.item_amount);return Number.isFinite(amount)?new Intl.NumberFormat('en-AU',{style:'currency',currency:listing.currency||'AUD',maximumFractionDigits:amount%1?2:0}).format(amount):'See listing terms';}

type EnquiryBody={client_request_id:string;buying_pharmacy:number|null;message:string};

function MarketplaceEnquiry({id}:{id:string}){
 const session=useSession();
 const [access,setAccess]=useState<GoodsAccess>();
 const [open,setOpen]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(false);
 const [sending,setSending]=useState(false),[pending,setPending]=useState(false);
 const active=useRef(false),generation=useRef(getSessionGeneration()).current;
 const status=useRef(session.status);status.current=session.status;
 const request=useRef<{busy:boolean;done:boolean;uncertain:boolean;body:EnquiryBody|null}>({busy:false,done:false,uncertain:false,body:null});
 const sameSession=()=>active.current&&generation===getSessionGeneration();
 const maySubmit=()=>sameSession()&&status.current==='authenticated';
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
  let current=true;setAccess(undefined);
  if(session.status==='authenticated')void chemistTaskerApi.marketplace.getAccess()
   .then(value=>{if(current&&maySubmit())setAccess(value as GoodsAccess);}).catch(()=>{});
  return()=>{current=false;};
 },[session.status]);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const command=request.current;
  if(!maySubmit()||command.busy||command.done)return;
  if(!command.body){
   const form=new FormData(event.currentTarget);
   command.body={client_request_id:crypto.randomUUID(),buying_pharmacy:form.get('buying_pharmacy')?Number(form.get('buying_pharmacy')):null,message:String(form.get('message'))};
  }
  command.busy=true;setSending(true);setPending(true);setError('');
  try{
   await chemistTaskerApi.marketplace.createEnquiry(id,command.body);
   if(maySubmit()){command.done=true;command.body=null;setPending(false);setDone(true);}
   else if(sameSession())command.uncertain=true;
  }catch(failure){
   if(maySubmit()){
    // A later refusal cannot disprove an earlier request whose response was lost.
    if(!command.uncertain&&[400,401,403,404,409].includes((failure as {status?:number})?.status??0)){command.body=null;setPending(false);}
    else command.uncertain=true;
    setError((failure as {message?:string})?.message||'The enquiry was not confirmed. Please retry.');
   }else if(sameSession())command.uncertain=true;
  }finally{command.busy=false;if(sameSession())setSending(false);}
 }
 return <>
  {session.status==='anonymous'?<Link className="button primary marketplace-item-action" href={loginHref(`/marketplace/items/${id}/listing`)}>Sign in to contact seller <ArrowRight size={17}/></Link>:<button className="button primary marketplace-item-action" type="button" disabled={session.status!=='authenticated'} onClick={()=>{if(maySubmit())setOpen(true);}}>Check eligibility and enquire <ArrowRight size={17}/></button>}
  {session.status==='authenticated'&&open&&!done&&<form className="marketplace-contact-form" onSubmit={submit}>
   <label><span>Message</span><textarea name="message" required maxLength={4000} disabled={sending||pending}/></label>
   {access?.eligible_pharmacies.length?<label><span>Buying context, if this is a pharmacy asset</span><select name="buying_pharmacy" disabled={sending||pending}><option value="">Personal</option>{access.eligible_pharmacies.map(pharmacy=><option value={pharmacy.id} key={pharmacy.id}>{pharmacy.label}</option>)}</select></label>:null}
   {error&&<p role="alert">{error}</p>}
   {pending&&!sending&&<p role="status">Retry the saved enquiry to confirm its result.</p>}
   <button className="button secondary" type="submit" disabled={sending}>{sending?'Sending enquiry…':pending?'Retry saved enquiry':'Send gated enquiry'}</button>
  </form>}
  {session.status==='authenticated'&&done&&<p className="marketplace-contact-success" role="status">Enquiry sent. The conversation is now in My marketplace.</p>}
 </>;
}

function MarketplaceReport({id}:{id:string}){
 const panelId=useId();
 const trigger=useRef<HTMLButtonElement>(null),draftOpen=useRef(false);
 const focusField=useCallback((element:HTMLTextAreaElement|null)=>{element?.focus();},[]);
 const focusFeedback=useCallback((element:HTMLParagraphElement|null)=>{element?.focus();},[]);
 const [open,setOpen]=useState(false),[reason,setReason]=useState(''),[error,setError]=useState('');
 const [sending,setSending]=useState(false),[reference,setReference]=useState(''),[closed,setClosed]=useState(false);
 const active=useRef(false),busy=useRef(false),terminal=useRef(false),generation=useRef(getSessionGeneration()).current;
 const current=()=>active.current&&generation===getSessionGeneration();
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 const canChangeDisclosure=()=>current()&&!busy.current&&!terminal.current;
 const cancel=()=>{
  if(!canChangeDisclosure())return;
  draftOpen.current=false;
  setOpen(false);setReason('');setError('');
  trigger.current?.focus();
 };
 const toggle=()=>{
  if(!canChangeDisclosure())return;
  if(draftOpen.current){cancel();return;}
  draftOpen.current=true;setOpen(true);
 };
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!draftOpen.current||!current()||busy.current||terminal.current)return;
  const message=reason.trim();
  if(!message||message.length>2000){setError('Enter a reason of up to 2,000 characters.');return;}
  busy.current=true;setSending(true);setError('');
  const finish=(message:string)=>{terminal.current=true;setClosed(true);setError(message);};
  const uncertain=()=>finish('We could not confirm this report. Please avoid submitting it again.');
  try{
   const result=await chemistTaskerApi.marketplace.reportListing(id,message);
   if(!current())return;
   if(typeof result?.reference!=='string'||!result.reference.trim()){uncertain();return;}
   terminal.current=true;setReference(result.reference);setReason('');
  }catch(failure){
   if(!current())return;
   const status=(failure as {status?:number})?.status;
   if(status===400)setError('Check your reason and try again.');
   else if(status===429)setError('Too many reports. Try again later.');
   else if(status===401||status===403)finish('This request could not be verified. Refresh the page before trying again.');
   else if(status===404)finish('This listing can no longer be reported here.');
   else uncertain();
  }finally{busy.current=false;if(current())setSending(false);}
 }
 const disclosureLocked=sending||closed||Boolean(reference);
 return <>
  <button ref={trigger} className="marketplace-report-trigger" type="button" aria-expanded={open} aria-controls={panelId} disabled={disclosureLocked} onClick={toggle}>Report listing</button>
  <div id={panelId} hidden={!open} onKeyDown={event=>{
   if(event.key!=='Escape'||!canChangeDisclosure())return;
   event.preventDefault();event.stopPropagation();cancel();
  }}>
   {reference?<p ref={focusFeedback} tabIndex={-1} className="marketplace-contact-success" role="status">Report submitted. Reference: {reference}</p>:open?<form className="marketplace-contact-form" onSubmit={submit}>
    {!closed&&<label><span>Why are you reporting this listing?</span><textarea ref={focusField} name="reason" value={reason} onChange={event=>setReason(event.target.value)} required maxLength={2000} disabled={sending}/></label>}
    {error&&<p ref={closed?focusFeedback:undefined} tabIndex={closed?-1:undefined} role="alert">{error}</p>}
    {!closed&&<>
     <button className="button secondary" type="submit" disabled={sending||!reason.trim()}>{sending?'Sending report…':'Submit report'}</button>
     <button className="button secondary" type="button" disabled={sending} onClick={cancel}>Cancel report</button>
    </>}
   </form>:null}
  </div>
 </>;
}

export default function MarketplaceItem({id}:{id:string}){
 const session=useSession();
 const [listing,setListing]=useState<Listing>();
 const [state,setState]=useState<'loading'|'ready'|'missing'|'error'>('loading');
 const [retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setState('loading');void chemistTaskerApi.marketplace.getListing(id).then(value=>{if(active){setListing(value as Listing);setState('ready');}}).catch(error=>{if(active)setState(error instanceof ApiError&&error.status===404?'missing':'error');});return()=>{active=false;};},[id,retry]);
 if(state==='loading')return <div className="container marketplace-item-page"><div className="marketplace-item-loading" role="status">Loading approved listing</div></div>;
 if(state==='missing')return <div className="container marketplace-item-page"><div className="marketplace-state"><PackageOpen size={32}/><h1>This listing is no longer public.</h1><p>It may have been withdrawn, completed or removed during review.</p><Link className="button primary" href="/marketplace">Browse marketplace</Link></div></div>;
 if(state==='error'||!listing)return <div className="container marketplace-item-page"><div className="marketplace-state marketplace-error" role="alert"><RefreshCw size={31}/><h1>The listing can&apos;t load right now.</h1><p>This is a service problem. Please retry or return to the public catalogue.</p><div className="marketplace-actions"><button className="button secondary" onClick={()=>setRetry(value=>value+1)}>Try again</button><Link className="marketplace-text-link" href="/marketplace">Back to marketplace</Link></div></div></div>;
 const images=[...(listing.image_url?[{url:listing.image_url,alt:listing.title}]:[]),...(listing.images||[])].filter(image=>image.derivative_url||image.url);
 return <article className={images.length?"container marketplace-item-page":"container marketplace-item-page marketplace-item-page--text-only"}>
  <Link className="marketplace-back-link" href="/marketplace"><ArrowLeft size={17}/> Back to marketplace</Link>
  <div className="marketplace-item-grid">
   {images.length>0&&<div className="marketplace-item-gallery">{images.slice(0,4).map((image,index)=><figure className={index===0?'marketplace-item-primary':''} key={(image.derivative_url||image.url)+String(index)}><img src={marketplaceImageUrl(image.derivative_url||image.url)} alt={image.alt||listing.title}/></figure>)}</div>}
   <section className="marketplace-item-summary" aria-labelledby="marketplace-item-title">
    <span className="marketplace-item-category">{textCategory(listing)}</span>
    <h1 id="marketplace-item-title">{listing.title}</h1>
    <strong className="marketplace-item-price">{price(listing)}</strong>
    <p>{listing.description||listing.summary||'Full listing details are available to browse here. Contact remains permission-gated.'}</p>
    <dl><div><dt>Condition</dt><dd>{listing.condition||'See description'}</dd></div><div><dt>Listed by</dt><dd>{listing.seller_role_label||'Verified member'}</dd></div>{listing.coarse_location&&<div><dt>Area</dt><dd><MapPin size={15}/>{listing.coarse_location}</dd></div>}</dl>
    {images.length===0&&<p className="marketplace-item-photo-note"><PackageOpen size={16} aria-hidden="true"/> No photo available</p>}
    <MarketplaceEnquiry key={`${id}:${session.user?.id??'anonymous'}:${getSessionGeneration()}`} id={id}/>
    <MarketplaceReport key={`report:${id}:${session.user?.id??'anonymous'}:${getSessionGeneration()}`} id={id}/>
    <p className="marketplace-item-assurance"><ShieldCheck size={17} aria-hidden="true"/> We check your identity, mobile number and role before you can trade.</p>
   </section>
  </div>
  <section className="marketplace-item-details" aria-labelledby="listing-details-title"><h2 id="listing-details-title">Listing details</h2><div>{listing.delivery_options?.length?<article><Truck/><h3>Delivery</h3><p>{listing.delivery_options.join(', ')}</p>{(listing.postage_payer||listing.postage_organiser)&&<small>Postage payer: {listing.postage_payer||'See agreement'}. Organiser: {listing.postage_organiser||'See agreement'}.</small>}</article>:<article><Truck/><h3>Delivery</h3><p>Pickup or postage terms appear when supplied by the seller.</p></article>}<article><ShieldCheck/><h3>Who can trade</h3><p>{listing.permitted_buyer_labels?.length?listing.permitted_buyer_labels.join(', '):'Eligibility is checked before contact.'}</p></article></div></section>
 </article>;
}

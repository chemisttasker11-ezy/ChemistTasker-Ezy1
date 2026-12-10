'use client';
import Link from 'next/link';
import {FormEvent,useCallback,useEffect,useRef,useState} from 'react';
import {ArrowRight,Clock3,ImagePlus,PackagePlus,RefreshCw,ShieldCheck} from 'lucide-react';
import {getSessionGeneration,loginHref} from '@/shared/browser-session';
import {useSession} from '@/shared/session-provider';
import {ApiError} from '@chemisttasker/shared-core';
import {marketplaceApi,type GoodsAccess} from './api';
import MarketplaceAccessSteps from './access-steps';
import ListingPriceEditor from './listing-price-editor';
import {InternalTransferProposal} from './internal-transfers';
import ListingLifecycleActions from './listing-lifecycle-actions';

type Row={id:string;slug:string;title:string;mode:'SELL'|'FREE'|'SWAP';amount:string;seller_context:'PERSONAL'|'PHARMACY';category:{slug:string;name:string};pharmacy?:{id:number;label:string}|null;publication_status:string;availability_status:string;version:number;allowed_actions?:Array<'submit'|'withdraw'|'relist'>;current_circle?:'OWNED_CHAIN'|'ORGANISATION'|'PLATFORM'|null;maximum_circle?:'OWNED_CHAIN'|'ORGANISATION'|'PLATFORM'|null;allowed_buyer_roles:string[];images:{id:number;status:string;position:number}[];escalation_steps:{id:number;target_circle:string;due_at:string;status:string}[]};
const ORDER=['OWNED_CHAIN','ORGANISATION','PLATFORM'] as const;const LABELS:Record<string,string>={OWNED_CHAIN:'Owned chain',ORGANISATION:'Organisation owners',PLATFORM:'All eligible platform owners'};
type ListingsRead =
 | { status: 'loading' | 'unavailable' | 'denied' | 'signed-out' }
 | { status: 'blocked'; access: GoodsAccess }
 | { status: 'ready'; access: GoodsAccess; rows: Row[] };

type PhotoState =
 | { status: 'uploading' | 'checking'; key: string; file: File }
 | { status: 'uncertain'; key: string; file: File; message: string }
 | { status: 'received' | 'rejected'; message: string };

function uploadReceiptMessage(receipt: {id: number; moderation_status: string} | undefined) {
 if(!Number.isSafeInteger(receipt?.id)||!receipt?.id||receipt.id<1)return;
 if(receipt.moderation_status==='APPROVED')return 'Photo uploaded.';
 if(receipt.moderation_status==='PENDING')return 'Photo received. It’s waiting for review.';
 if(receipt.moderation_status==='REJECTED')return 'The photo was received but can’t be used. Choose another image.';
}

export default function GoodsListingsV2(){
 const {user,status,reload}=useSession();
 if(status==='anonymous')return <div className="market-workspace listings-workspace"><div className="container"><section className="workspace-panel"><h1>Sign in to manage your listings</h1><Link className="button primary" href={loginHref('/marketplace/mine')}>Sign in</Link></section></div></div>;
 if(status==='unavailable')return <div className="market-workspace listings-workspace"><div className="container"><section className="workspace-panel"><h1>Your listings</h1><p role="alert">Couldn’t check your account. Reconnect to view your listings.</p><button className="button primary" onClick={()=>void reload()}>Reconnect</button></section></div></div>;
 if(status!=='authenticated'||!user)return <div className="market-workspace listings-workspace"><div className="container workspace-loading"><p role="status">Checking your account…</p></div></div>;
 return <GoodsListingsForAccount key={`${user.id}:${getSessionGeneration()}`}/>;
}
function GoodsListingsForAccount(){
 const [read,setRead]=useState<ListingsRead>({status:'loading'});
 const [error,setError]=useState('');
 const [retryFocused,setRetryFocused]=useState(false);
 const outcomeHeading=useRef<HTMLHeadingElement>(null);
 const pageHeading=useRef<HTMLHeadingElement>(null);
 const currentRead=useRef(0);
 const session=useRef(getSessionGeneration()).current;
 const mounted=useRef(false);
 const photoJobs=useRef<Record<string,PhotoState>>({});
 const photoForms=useRef<Record<string,HTMLFormElement|null>>({});
 const photoMessages=useRef<Record<string,HTMLParagraphElement|null>>({});
 const nextPhotoFocus=useRef<string|null>(null);
 const [photos,setPhotos]=useState<Record<string,PhotoState>>({});
 function currentAccount(){return mounted.current&&session===getSessionGeneration();}
 function updatePhoto(listingId:string,next:PhotoState){
  if(!currentAccount())return;
  photoJobs.current={...photoJobs.current,[listingId]:next};
  setPhotos(photoJobs.current);
 }
 const load=useCallback(async()=>{
  if(session!==getSessionGeneration())return;
  const request=++currentRead.current;
  const isCurrent=()=>request===currentRead.current&&session===getSessionGeneration();
  setRead({status:'loading'});
  setError('');
  try{
   const access=await marketplaceApi.getAccess();
   if(!isCurrent())return;
   if(access.blockers.length){setRead({status:'blocked',access});return;}
   const rows=await marketplaceApi.getDashboard();
   if(!Array.isArray(rows))throw new Error('Unexpected listings response');
   if(isCurrent())setRead({status:'ready',access,rows:rows as Row[]});
  }catch(reason){
   if(!isCurrent())return;
   const status=reason instanceof ApiError ? reason.status : undefined;
   setRead({status:status===403?'denied':status===401?'signed-out':'unavailable'});
  }
 },[session]);
 useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false;currentRead.current++};},[load]);
 useEffect(()=>{
  if(!retryFocused||read.status==='loading')return;
  if(document.activeElement===document.body)(outcomeHeading.current??pageHeading.current)?.focus();
  setRetryFocused(false);
 },[read.status,retryFocused]);
 useEffect(()=>{
  const listingId=nextPhotoFocus.current;
  if(!listingId||read.status==='loading')return;
  nextPhotoFocus.current=null;
  const active=document.activeElement;
  if(active!==document.body&&!photoForms.current[listingId]?.contains(active))return;
  if(read.status==='ready')photoMessages.current[listingId]?.focus();
  else if(read.status==='unavailable')outcomeHeading.current?.focus();
 },[read]);
 async function audience(row:Row,current:string,schedule:unknown[]=[]){try{await marketplaceApi.updateAudience(row.id,{expected_version:row.version,current_circle:current,maximum_circle:row.maximum_circle||'PLATFORM',schedule: schedule as Array<{target_circle:string;due_at:string}>});await load()}catch(reason){setError((reason as Error).message)}}
 async function upload(row:Row,event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=event.currentTarget;
  const previous=photoJobs.current[row.id];
  if(!currentAccount()||(previous&&['uploading','uncertain','checking'].includes(previous.status)))return;
  const image=new FormData(form).get('image');
  if(!(image instanceof File)||image.size===0)return;
  await sendPhoto(row,image,crypto.randomUUID(),form);
 }
 async function retryPhoto(row:Row){
  // Resend only this listing's unconfirmed file with its original key; the server replays a recorded upload.
  const previous=photoJobs.current[row.id];
  if(!currentAccount()||previous?.status!=='uncertain')return;
  await sendPhoto(row,previous.file,previous.key,photoForms.current[row.id]);
 }
 async function sendPhoto(row:Row,file:File,key:string,form:HTMLFormElement|null){
  const body=new FormData();
  body.append('image',file);
  updatePhoto(row.id,{status:'uploading',key,file});
  const unconfirmed='We couldn’t confirm the upload. Check its status, or retry the same photo. It won’t be added twice.';
  let message:string|undefined;
  try{
   message=uploadReceiptMessage(await marketplaceApi.uploadImage(row.id,body,key));
  }catch(reason){
   if(!currentAccount())return;
   // Only the existing validation responses establish that no image was added.
   if(reason instanceof ApiError&&[400,413,415,422].includes(reason.status)){
    updatePhoto(row.id,{status:'rejected',message:'This photo wasn’t added. Choose a JPG, PNG or WebP up to 4 MB, and keep the listing to six photos.'});
   }else updatePhoto(row.id,{status:'uncertain',key,file,message:unconfirmed});
   return;
  }
  if(!currentAccount())return;
  if(!message){
   updatePhoto(row.id,{status:'uncertain',key,file,message:unconfirmed});
   return;
  }
  if(form?.isConnected){
   if(form.contains(document.activeElement))nextPhotoFocus.current=row.id;
   form.reset();
  }
  updatePhoto(row.id,{status:'received',message});
  // A failed list read cannot turn a confirmed write into a failed upload.
  await load();
 }
 async function checkPhoto(row:Row,trigger:HTMLButtonElement){
  const previous=photoJobs.current[row.id];
  if(!currentAccount()||previous?.status!=='uncertain')return;
  const {key,file}=previous;
  updatePhoto(row.id,{status:'checking',key,file});
  try{
   const result=await marketplaceApi.checkImageUpload(row.id,key);
   if(!currentAccount())return;
   if(result?.status==='applied'){
    if(document.activeElement===trigger)nextPhotoFocus.current=row.id;
    const form=photoForms.current[row.id];
    if(form?.isConnected)form.reset();
    updatePhoto(row.id,{status:'received',message:'Photo received.'});
    await load();
   }else{
    // The backend uses not_observed for missing and still in-flight, not as permission to repost.
    updatePhoto(row.id,{status:'uncertain',key,file,message:'The upload isn’t confirmed yet. Check again later, or retry the same photo. It won’t be added twice.'});
   }
  }catch{
   if(currentAccount())updatePhoto(row.id,{status:'uncertain',key,file,message:'We couldn’t check the upload. Try checking again, or retry the same photo. It won’t be added twice.'});
  }
 }
 function photoForm(row:Row){
  const photo=photos[row.id];
  const working=photo?.status==='uploading'||photo?.status==='checking';
  const uncertain=photo?.status==='uncertain'||photo?.status==='checking';
  return <div style={{marginTop:16}}>
   <form ref={form=>{photoForms.current[row.id]=form;}} onSubmit={event=>void upload(row,event)}
    style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:8}}>
    <input name="image" type="file" accept="image/jpeg,image/png,image/webp" required
     aria-label={`Photo for ${row.title}`} disabled={working||uncertain}
     style={{maxWidth:'100%',minHeight:44,padding:'9px 0'}}/>
    <button className="quiet" type="submit" aria-disabled={working||uncertain} style={{minHeight:44,cursor:working||uncertain?'not-allowed':undefined}}>
     <ImagePlus size={16} aria-hidden="true"/> Add photo
    </button>
   </form>
   {photo&&<p role="status" ref={message=>{photoMessages.current[row.id]=message;}} tabIndex={-1} style={{fontSize:14,lineHeight:1.5,maxWidth:'48ch'}}>
    {photo.status==='uploading'?'Uploading photo…':photo.status==='checking'?'Checking photo status…':'message' in photo?photo.message:null}
   </p>}
   {uncertain&&<button type="button" onClick={event=>void checkPhoto(row,event.currentTarget)} aria-disabled={working} style={{minHeight:44,cursor:working?'progress':undefined}}>Check photo status</button>}
   {photo?.status==='uncertain'&&<button type="button" className="quiet" onClick={()=>void retryPhoto(row)} style={{minHeight:44}}>Retry upload</button>}
  </div>;
 }
 function schedule(row: Row, next: string, event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const due = String(new FormData(event.currentTarget).get('due_at') || '');
  if (due) void audience(row, row.current_circle || 'OWNED_CHAIN', [
   { target_circle: next, due_at: new Date(due).toISOString() },
  ]);
 }
 return <div className="market-workspace listings-workspace"><div className="container">
  <header className="workspace-header">
   <h1 ref={pageHeading} tabIndex={-1}>Your listings</h1>
   <p>Manage the items you sell, give away or swap.</p>
  </header>
  {read.status==='loading'&&<section className="workspace-panel listings-state"><p role="status">Checking your listings…</p></section>}
  {read.status==='unavailable'&&<section className="workspace-panel listings-state">
   <h2 ref={outcomeHeading} tabIndex={-1}>Couldn’t load your listings</h2>
   <p role="alert">{Object.values(photos).some(photo=>photo.status==='received')
    ? 'The photo was received, but your listings didn’t refresh. Check your listings again; don’t re-upload the photo.'
    : 'Try again to check your listings and marketplace access.'}</p>
   <button className="button primary" type="button" onClick={event=>{setRetryFocused(document.activeElement===event.currentTarget);void load()}}><RefreshCw size={17} aria-hidden="true"/> Retry loading listings</button>
  </section>}
  {read.status==='denied'&&<section className="workspace-panel listings-state">
   <h2 ref={outcomeHeading} tabIndex={-1}>Listings aren’t available for this account</h2>
   <Link className="button secondary" href="/marketplace">Back to marketplace</Link>
  </section>}
  {read.status==='signed-out'&&<section className="workspace-panel listings-state">
   <h2 ref={outcomeHeading} tabIndex={-1}>Sign in again to view your listings</h2>
   <Link className="button primary" href={loginHref('/marketplace/mine')}>Sign in</Link>
  </section>}
  {read.status==='blocked'&&<section className="workspace-panel listings-state">
   <h2 ref={outcomeHeading} tabIndex={-1}>Trading is currently blocked</h2>
   <MarketplaceAccessSteps blockers={read.access.blockers} role={read.access.role_code} onAccepted={load}/>
  </section>}
  {read.status==='ready'&&<>
   <nav className="listings-links" aria-label="Manage marketplace">
    <Link href="/marketplace/transfers">Internal transfers</Link>
    <Link href="/marketplace/catalogue">Catalogue suggestions</Link>
    {read.rows.length>0&&<Link className="button primary" href="/marketplace/new"><PackagePlus size={17} aria-hidden="true"/> Add item</Link>}
   </nav>
   {error&&<p className="workspace-alert" role="alert">{error} <button type="button" onClick={()=>void load()}><RefreshCw size={14} aria-hidden="true"/> Refresh</button></p>}
   {read.rows.length===0?<section className="workspace-panel listings-state">
    <h2 ref={outcomeHeading} tabIndex={-1}>No listings yet</h2>
    <p>Add an item when you’re ready to sell, give it away or swap it.</p>
    <Link className="button primary" href="/marketplace/new">Add your first item</Link>
   </section>:<div className="transfer-list">{read.rows.map(row=>{const idx=row.current_circle?ORDER.indexOf(row.current_circle):-1;const maxIdx=row.maximum_circle?ORDER.indexOf(row.maximum_circle):2;const next=idx>=0&&idx<maxIdx?ORDER[idx+1]:null;return <article key={row.id}><div style={{flex:1}}><span>{row.seller_context==='PHARMACY'?'pharmacy-owned':'personal'} · {row.publication_status.replaceAll('_',' ').toLowerCase()}</span><h3>{row.title}</h3>{row.mode==='SELL'&&row.publication_status==='PUBLISHED'&&row.availability_status==='AVAILABLE'&&<ListingPriceEditor key={row.id} listing={row} onSaved={load}/>}{row.seller_context==='PHARMACY'&&row.publication_status==='PUBLISHED'&&row.availability_status==='AVAILABLE'&&<InternalTransferProposal key={'transfer-'+row.id} listing={row} pharmacies={read.access.eligible_pharmacies}/>}<p>{row.category.name} · {row.availability_status.toLowerCase()}</p>{row.seller_context==='PHARMACY'&&<p><ShieldCheck size={15}/> Current circle: <strong>{LABELS[row.current_circle||'']||'Needs configuration'}</strong>. Maximum: <strong>{LABELS[row.maximum_circle||'PLATFORM']}</strong>.</p>}{row.escalation_steps.filter(step=>step.status==='PENDING').map(step=><small key={step.id}><Clock3 size={13}/> Scheduled: {LABELS[step.target_circle]||step.target_circle} at {new Date(step.due_at).toLocaleString()}</small>)}{['DRAFT','REJECTED','PUBLISHED'].includes(row.publication_status)&&photoForm(row)}</div><div><ListingLifecycleActions row={row} onSaved={load}/>{row.publication_status==='PUBLISHED'&&<Link className="workspace-inline-link" href={`/marketplace/items/${row.id}/${row.slug}`}>Public view <ArrowRight size={14}/></Link>}{row.publication_status==='PUBLISHED'&&row.seller_context==='PHARMACY'&&next&&<><button onClick={()=>void audience(row,next)}>Escalate to {LABELS[next]}</button><form onSubmit={event=>schedule(row,next,event)}><input name="due_at" type="datetime-local" required/><button className="quiet">Schedule</button></form></>}</div></article>})}</div>}
  </>}
 </div></div>;
}

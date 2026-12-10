'use client';

import Link from 'next/link';
import {ArrowRight,BookOpenCheck,Boxes,CheckCircle2,LockKeyhole,PackagePlus,Repeat2,ShieldCheck,TriangleAlert} from 'lucide-react';
import {FormEvent,useEffect,useRef,useState} from 'react';
import {getSessionGeneration,loginHref} from '@/shared/browser-session';
import GoodsExchangeManager from './goods-exchange-manager';
import {useSession} from '@/shared/session-provider';
import {ethicalMarketplaceApi,marketplaceApi,type EthicalContext,type GoodsAccess} from './api';

function ErrorNote({text}:{text:string}){return <p className="workspace-alert" role="alert"><TriangleAlert size={17}/>{text}</p>}
function Loading(){return <main className="market-workspace"><div className="container workspace-loading">Checking your secure marketplace access...</div></main>}

export function GoodsWorkspace({view}:{view:'mine'|'exchanges'}){
 const session=useSession();
 if(session.status==='loading')return <Loading/>;
 if(session.status==='unavailable')return <ReconnectCard retry={session.reload}/>;
 if(session.status==='anonymous'||!session.user)return <AccessCard title="Sign in to open your marketplace workspace." body="Public browsing stays open. Sign in only when you want to list, save or trade." href={loginHref(`/marketplace/${view}`)} label="Sign in"/>;
 const generation=getSessionGeneration();
 return <GoodsWorkspaceForAccount key={`${session.user.id}:${generation}:${view}`} accountId={session.user.id} generation={generation} view={view}/>;
}

type GoodsRead =
 | {state:'loading'|'failed'|'denied'|'signed-out'}
 | {state:'ready'; access:GoodsAccess; rows:unknown[]};

function GoodsWorkspaceForAccount({accountId,generation,view}:{accountId:number; generation:number; view:'mine'|'exchanges'}){
 const [read,setRead]=useState<GoodsRead>({state:'loading'});
 const [attempt,setAttempt]=useState(0);
 const retryPending=useRef(false);
 const contents=useRef<HTMLDivElement>(null);
 const noun=view==='mine'?'listings':'exchanges';
 useEffect(()=>{
  let active=true;
  const current=()=>active&&generation===getSessionGeneration();
  async function readWorkspace(){
   try{
    const access=await marketplaceApi.getAccess();
    if(!current())return;
    if(!Array.isArray(access?.blockers)){setRead({state:'failed'});return;}
    // Explicit access blockers are meaningful without fetching a private list.
    const rows=access.blockers.length?[]:await(view==='mine'?marketplaceApi.getMyListings():marketplaceApi.listExchanges());
    if(!current())return;
    setRead(Array.isArray(rows)?{state:'ready',access,rows}:{state:'failed'});
   }catch(error){
    if(!current())return;
    const status=(error as {status?:number}|null)?.status;
    setRead({state:status===401?'signed-out':[403,404,410].includes(status??0)?'denied':'failed'});
   }finally{if(current())retryPending.current=false;}
  }
  void readWorkspace();
  return()=>{active=false;};
 },[attempt,generation,view]);
 function retry(){
  if(retryPending.current||read.state!=='failed'||generation!==getSessionGeneration())return;
  retryPending.current=true;
  contents.current?.focus();
  setRead({state:'loading'});
  setAttempt(value=>value+1);
 }
 return <main className="market-workspace"><div className="container">
  <WorkspaceHeader eyebrow="MY MARKETPLACE" title={`Your ${noun}.`}/>
  <div ref={contents} role="group" aria-label={`Your ${noun}`} tabIndex={-1}>
   {read.state==='loading'?<section className="workspace-panel" role="status"><p>Loading your {noun}…</p></section>
    :read.state==='failed'?<section className="workspace-panel workspace-empty">
      <h2>Couldn’t load your {noun}</h2><p role="alert">Try again to check your current {noun}.</p>
      <button className="button secondary workspace-read-retry" type="button" onClick={retry}>Try again</button>
     </section>
    :read.state==='signed-out'?<Empty title="Sign in again to continue" body={`Sign in to check your ${noun}.`} href={loginHref(`/marketplace/${view}`)} label="Sign in"/>
    :read.state==='denied'?<Empty title={`Your ${noun} are unavailable`} body={`We can’t show these ${noun} for your current account.`} href="/marketplace" label="Browse marketplace"/>
    :read.state==='ready'?(read.access.blockers.length?<Blockers rows={read.access.blockers}/>:read.rows.length?(view==='mine'?<GoodsListingManager initial={read.rows}/>:<GoodsExchangeManager initial={read.rows} accountId={accountId}/>):<Empty title={`No ${noun} yet.`} body={view==='mine'?'Create a draft and review who can respond before submitting it.':'An eligible enquiry will appear here without creating a workplace membership.'} href={view==='mine'?'/marketplace/new':'/marketplace'} label={view==='mine'?'Create listing':'Browse marketplace'}/>):null}
  </div>
 </div></main>;
}

type GoodsListingRow={id:string;slug:string;title:string;publication_status:string;availability_status:string;version:number};
function GoodsListingManager({initial}:{initial:unknown[]}){const [rows,setRows]=useState(initial as GoodsListingRow[]);const [error,setError]=useState('');async function act(row:GoodsListingRow,action:'submit'|'withdraw'){setError('');try{const next=await marketplaceApi.actOnListing(row.id,action,row.version);setRows(items=>items.map(item=>item.id===row.id?{...item,...next}:item));}catch(reason){setError((reason as Error).message)}}return <section className="workspace-section"><div className="workspace-title-row"><h2>Listing workspace</h2><Link className="button secondary" href="/marketplace/new">New listing</Link></div>{error&&<ErrorNote text={error}/>}<div className="transfer-list">{rows.map(row=><article key={row.id}><div><span>{row.publication_status.replaceAll('_',' ').toLowerCase()}</span><h3>{row.title}</h3><p>{row.availability_status.toLowerCase()} · version {row.version}</p>{['DRAFT','REJECTED'].includes(row.publication_status)&&<form className="inline-upload" onSubmit={async event=>{event.preventDefault();setError('');const data=new FormData(event.currentTarget);try{await marketplaceApi.uploadImage(row.id,data);event.currentTarget.reset();}catch(reason){setError((reason as Error).message)}}}><input name="image" type="file" accept="image/jpeg,image/png,image/webp" required/><button type="submit">Add photo</button></form>}</div><div>{['DRAFT','REJECTED'].includes(row.publication_status)&&<button onClick={()=>void act(row,'submit')}>Submit for review</button>}{['PUBLISHED','PENDING_REVIEW'].includes(row.publication_status)&&<button className="quiet" onClick={()=>void act(row,'withdraw')}>Withdraw</button>}{row.publication_status==='PUBLISHED'&&<Link className="workspace-inline-link" href={`/marketplace/items/${row.id}/${row.slug}`}>Public view</Link>}</div></article>)}</div></section>}


export function GoodsComposer(){
 const session=useSession();const [access,setAccess]=useState<GoodsAccess|null>(null);const [categories,setCategories]=useState<{id:number;name:string;context:string}[]>([]);const [error,setError]=useState('');const [done,setDone]=useState('');
 useEffect(()=>{if(session.status==='authenticated')Promise.all([marketplaceApi.getAccess() as Promise<GoodsAccess>,marketplaceApi.listCategories()]).then(([nextAccess,nextCategories])=>{setAccess(nextAccess);setCategories(nextCategories as {id:number;name:string;context:string}[]);}).catch(e=>setError(e.message));},[session.status]);
 if(session.status==='loading')return <Loading/>;
 if(session.status==='unavailable')return <ReconnectCard retry={session.reload}/>;
 if(session.status==='anonymous')return <AccessCard title="Sign in before creating a listing." body="We will return you to this composer after authentication. Nothing is submitted automatically." href={loginHref('/marketplace/new')} label="Sign in to continue"/>;
 async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();setError('');const form=new FormData(event.currentTarget);const context=String(form.get('seller_context')) as 'PERSONAL'|'PHARMACY';const mode=String(form.get('mode')) as 'SELL'|'SWAP'|'FREE';const delivery=String(form.get('delivery_method')) as 'PICKUP'|'POSTAGE'|'BOTH';const body={seller_context:context,pharmacy:context==='PHARMACY'?Number(form.get('pharmacy')):null,category:Number(form.get('category')),mode,title:String(form.get('title')),description:String(form.get('description')),condition:String(form.get('condition')),quantity:1,unit:'bundle',amount:mode==='SELL'?String(form.get('amount')):'0',desired_swap:mode==='SWAP'?String(form.get('desired_swap')):'',suburb:String(form.get('suburb')),state:String(form.get('state')),postcode:String(form.get('postcode')),private_pickup_details:String(form.get('pickup')),allowed_buyer_roles:form.getAll('buyer_roles').map(String),delivery:{method:delivery,postage_payer:delivery==='PICKUP'?'':String(form.get('postage_payer')),postage_organiser:delivery==='PICKUP'?'':String(form.get('postage_organiser')),quote_required:Boolean(form.get('quote_required'))}};try{const row=await marketplaceApi.createListing(body as Parameters<typeof marketplaceApi.createListing>[0]);setDone(row.id);}catch(e){setError((e as Error).message)}}
 return <main className="market-workspace"><div className="container"><WorkspaceHeader eyebrow="CREATE A LISTING" title="List ordinary goods with clear terms."/>{access?.blockers.length?<Blockers rows={access.blockers}/>:done?<Empty title="Draft created." body="Your draft is private until it passes the explicit submit and review step." href="/marketplace/mine" label="Open my listings"/>:<form className="workspace-form" onSubmit={submit}><fieldset><legend>Seller context</legend><label><span>Context</span><select name="seller_context"><option value="PERSONAL">Personal</option>{access?.can_trade_for_pharmacy&&<option value="PHARMACY">Pharmacy</option>}</select></label>{access?.eligible_pharmacies.length?<label><span>Owned pharmacy</span><select name="pharmacy">{access.eligible_pharmacies.map(p=><option value={p.id} key={p.id}>{p.label}</option>)}</select></label>:null}</fieldset><fieldset><legend>Item</legend><label><span>Approved category</span><select name="category" required><option value="">Choose a category</option>{categories.map(category=><option value={category.id} key={category.id}>{category.name}</option>)}</select></label><label><span>Title</span><input name="title" maxLength={140} required/></label><label className="full"><span>Description</span><textarea name="description" required/></label><label><span>Condition</span><input name="condition" required/></label><label><span>Mode</span><select name="mode"><option value="SELL">Sell</option><option value="SWAP">Swap</option><option value="FREE">Free</option></select></label><label><span>Sell amount AUD</span><input name="amount" type="number" min="0" step="0.01"/></label><label className="full"><span>Requested swap item</span><input name="desired_swap"/></label></fieldset><fieldset><legend>Location and delivery</legend><label><span>Suburb</span><input name="suburb" required/></label><label><span>State</span><input name="state" required/></label><label><span>Postcode</span><input name="postcode"/></label><label><span>Delivery</span><select name="delivery_method"><option value="PICKUP">Pickup</option><option value="POSTAGE">Postage</option><option value="BOTH">Pickup or postage</option></select></label><label><span>Postage payer</span><select name="postage_payer"><option value="BUYER">Buyer</option><option value="SELLER">Seller</option></select></label><label><span>Postage organiser</span><select name="postage_organiser"><option value="SELLER">Seller</option><option value="BUYER">Buyer</option></select></label><label className="full"><span>Private pickup details</span><textarea name="pickup"/></label><label className="check"><input type="checkbox" name="quote_required"/> Postage quote required</label></fieldset><fieldset><legend>Eligible buyers</legend>{['OWNER','PHARMACIST','INTERN','TECHNICIAN','ASSISTANT','STUDENT'].map(role=><label className="check" key={role}><input type="checkbox" name="buyer_roles" value={role}/>{role.replace('_',' ')}</label>)}</fieldset>{error&&<ErrorNote text={error}/>}<button className="button primary" type="submit"><PackagePlus size={17}/>Create private draft</button></form>}</div></main>;
}

const ethicalAccessPath='/marketplace/ethical/access';
const ethicalGuidancePath='/marketplace/medicines';
type EthicalAccessRead=
 | {state:'loading'|'failed'|'denied'|'signed-out'}
 | {state:'ready';contexts:EthicalContext[]};

function EthicalReadStatus({title,children}:{title:string;children:React.ReactNode}){
 return <div className="market-workspace"><div className="container"><section className="workspace-panel workspace-empty ethical-access-state">
  <LockKeyhole size={28} aria-hidden="true"/><h1>{title}</h1>{children}
 </section></div></div>;
}

export function EthicalAccessWorkspace(){
 const session=useSession();
 if(session.status==='loading')return <div className="market-workspace"><p className="container workspace-loading" role="status">Checking your secure marketplace access...</p></div>;
 if(session.status==='unavailable')return <EthicalReadStatus title="Account connection unavailable"><p>Reconnect to your account before checking pharmacy access.</p><button className="button secondary" type="button" onClick={()=>void session.reload()}>Reconnect account</button></EthicalReadStatus>;
 if(session.status==='anonymous'||!session.user)return <EthicalAccessSignIn/>;
 const generation=getSessionGeneration();
 return <EthicalAccessForAccount key={`${session.user.id}:${generation}`} generation={generation}/>;
}

function EthicalAccessSignIn(){
 return <EthicalReadStatus title="Sign in for the private ethical marketplace.">
  <p>No medicine names, stock or documents load before authenticated access is checked.</p>
  <Link className="button secondary" href={loginHref(ethicalAccessPath)}>Sign in securely<ArrowRight size={16} aria-hidden="true"/></Link>
 </EthicalReadStatus>;
}

function EthicalAccessForAccount({generation}:{generation:number}){
 const [read,setRead]=useState<EthicalAccessRead>({state:'loading'});
 const [selected,setSelected]=useState<number>();
 const [attempt,setAttempt]=useState(0);
 const retryPending=useRef(false);
 const requestRef=useRef<{attempt:number;result:ReturnType<typeof ethicalMarketplaceApi.getAccess>}|null>(null);
 useEffect(()=>{
  let live=true;
  const current=()=>live&&generation===getSessionGeneration();
  void (async()=>{
   try{
    // Effect reattachment in development shares this exact read; an explicit retry starts a fresh one.
    if(requestRef.current?.attempt!==attempt)requestRef.current={attempt,result:ethicalMarketplaceApi.getAccess()};
    const result=await requestRef.current.result;
    if(!current())return;
    const contexts=result?.contexts;
    if(!Array.isArray(contexts)||!contexts.every(row=>Number.isSafeInteger(row?.pharmacy?.id)&&row.pharmacy.id>0&&typeof row.pharmacy.label==='string'&&typeof row.admitted==='boolean'&&typeof row.is_owner==='boolean'&&Array.isArray(row.blockers)&&row.blockers.every(blocker=>typeof blocker?.code==='string'))){
     setRead({state:'failed'});
     return;
    }
    setSelected(contexts[0]?.pharmacy.id);
    setRead({state:'ready',contexts});
   }catch(reason){
    if(!current())return;
    const status=(reason as {status?:number}|null)?.status;
    setRead({state:status===401?'signed-out':[403,404,410].includes(status??0)?'denied':'failed'});
   }finally{if(current())retryPending.current=false;}
  })();
  return()=>{live=false;};
 },[attempt,generation]);

 if(read.state==='loading')return <div className="market-workspace"><p className="container workspace-loading" role="status">Checking your secure marketplace access...</p></div>;
 if(read.state==='signed-out')return <EthicalAccessSignIn/>;
 if(read.state==='denied')return <EthicalReadStatus title="Private access isn’t available for this account">
  <p>You can return to the public guidance to see how pharmacy access works.</p>
  <Link className="button secondary" href={ethicalGuidancePath}>Back to access guidance<ArrowRight size={16} aria-hidden="true"/></Link>
 </EthicalReadStatus>;
 if(read.state!=='ready')return <EthicalReadStatus title="Couldn’t check your pharmacy access">
  <p>Your pharmacy access hasn’t been checked. Try again to load the current status.</p>
  <button className="button secondary" type="button" onClick={()=>{
   if(retryPending.current)return;
   retryPending.current=true;
   setRead({state:'loading'});
   setAttempt(current=>current+1);
  }}>Try again</button>
 </EthicalReadStatus>;
 const contexts=read.contexts;
 const context=contexts.find(row=>row.pharmacy.id===selected);
 return <div className="market-workspace ethical-workspace"><div className="container">
  <WorkspaceHeader eyebrow="PRIVATE ETHICAL MARKETPLACE" title="Access and premises approval."/>
  <nav className="workspace-tabs" aria-label="Ethical marketplace"><Link href="/marketplace/ethical">Overview</Link><Link href={ethicalAccessPath}>Access</Link><Link href="/marketplace/ethical/inventory">Inventory</Link><Link href="/marketplace/ethical/listings/new">New listing</Link><Link href="/marketplace/ethical/transfers">Transfers</Link></nav>
  {contexts.length>1&&<label className="workspace-context"><span>Acting pharmacy</span><select value={selected} onChange={event=>setSelected(Number(event.target.value))}>{contexts.map(row=><option value={row.pharmacy.id} key={row.pharmacy.id}>{row.pharmacy.label}</option>)}</select></label>}
  {context?<EthicalAccessManager context={context}/>:<Empty title="No eligible pharmacy context." body="Only a verified owner or assigned pharmacy administrator can prepare a premises application." href="/dashboard" label="Complete setup"/>}
 </div></div>;
}

export function EthicalWorkspace({view}:{view:'home'|'access'|'inventory'|'new'|'transfers'}){
 const session=useSession();const [contexts,setContexts]=useState<EthicalContext[]>([]);const [selected,setSelected]=useState<number>();const [rows,setRows]=useState<unknown[]>([]);const [error,setError]=useState('');
 useEffect(()=>{if(session.status!=='authenticated')return;void (async()=>{const access=await ethicalMarketplaceApi.getAccess();setContexts(access.contexts);const id=access.contexts[0]?.pharmacy.id;setSelected(id);if(!id||view==='access')return;const data=view==='inventory'?await ethicalMarketplaceApi.getLots({pharmacy:id}):view==='transfers'?await ethicalMarketplaceApi.listTransfers({pharmacy:id}):await ethicalMarketplaceApi.listListings({pharmacy:id});setRows(Array.isArray(data)?data:data.results||[]);})().catch(e=>setError(e.message));},[session.status,view]);
 if(session.status==='loading')return <Loading/>;
 if(session.status==='unavailable')return <ReconnectCard retry={session.reload}/>;
 if(session.status==='anonymous')return <AccessCard title="Sign in for the private ethical marketplace." body="No medicine names, stock or documents load before authenticated access is checked." href={loginHref('/marketplace/ethical/access')} label="Sign in securely"/>;
 const context=contexts.find(row=>row.pharmacy.id===selected);
 return <main className="market-workspace ethical-workspace"><div className="container"><WorkspaceHeader eyebrow="PRIVATE ETHICAL MARKETPLACE" title={view==='home'?'Restricted stock exchange.':view==='access'?'Access and premises approval.':view==='inventory'?'Private inventory.':view==='new'?'Prepare selected stock.':'Transfer inbox.'}/><nav className="workspace-tabs" aria-label="Ethical marketplace"><Link href="/marketplace/ethical">Overview</Link><Link href="/marketplace/ethical/access">Access</Link><Link href="/marketplace/ethical/inventory">Inventory</Link><Link href="/marketplace/ethical/listings/new">New listing</Link><Link href="/marketplace/ethical/transfers">Transfers</Link></nav>{contexts.length>1&&<label className="workspace-context"><span>Acting pharmacy</span><select value={selected} onChange={e=>setSelected(Number(e.target.value))}>{contexts.map(row=><option value={row.pharmacy.id} key={row.pharmacy.id}>{row.pharmacy.label}</option>)}</select></label>}{error&&<ErrorNote text={error}/>} {!contexts.length?<Empty title="No eligible pharmacy context." body="Only a verified owner or assigned pharmacy administrator can prepare a premises application." href="/dashboard" label="Complete setup"/>:view==='access'&&context?<EthicalAccessManager context={context}/>:context?.blockers.length?<Blockers rows={context.blockers}/>:view==='home'&&context?<><EthicalOverview/><PrivateListings rows={rows} destination={context.pharmacy.id}/></>:view==='inventory'&&context?<><EthicalInventoryForm pharmacy={context.pharmacy.id}/>{rows.length?<pre className="workspace-data">{JSON.stringify(rows,null,2)}</pre>:null}</>:view==='new'&&context?<EthicalListingForm pharmacy={context.pharmacy.id}/>:rows.length?<TransferInbox initial={rows}/>:<Empty title="No private transfers yet." body="Eligible stock requests will appear here for review, agreement, dispatch and receipt." href="/marketplace/ethical" label="Back to overview"/>}</div></main>;
}

function EthicalAccessManager({context}:{context:EthicalContext}){const [message,setMessage]=useState('');const canApply=context.blockers.some(row=>row.code==='PHARMACY_APPROVAL_REQUIRED');return <div className="workspace-stack">{context.blockers.length?<Blockers rows={context.blockers}/>:<section className="workspace-panel"><CheckCircle2/><h2>Private access admitted.</h2><p>Your current identity, premises approval, professional basis and owner or scoped grant authority passed this access check.</p></section>}{canApply&&<form className="workspace-form compact" onSubmit={async event=>{event.preventDefault();setMessage('');const data=new FormData(event.currentTarget);try{await ethicalMarketplaceApi.submitPharmacyApproval(context.pharmacy.id,data);setMessage('Application submitted for private review.');}catch(error){setMessage((error as Error).message)}}}><fieldset><legend>Premises application</legend><label><span>PBS approval number</span><input name="pbs_approval_number" required/></label><label><span>Business phone</span><input name="business_phone" required/></label><label><span>Business email</span><input name="business_email" type="email" required/></label><label><span>Private supporting evidence</span><input name="evidence" type="file" required/></label></fieldset>{message&&<p role="status">{message}</p>}<button className="button primary" type="submit">Submit for review</button></form>}{context.admitted&&context.is_owner&&<EthicalGrantForm pharmacy={context.pharmacy.id}/>}</div>}

function EthicalGrantForm({pharmacy}:{pharmacy:number}){const [message,setMessage]=useState('');const [admins,setAdmins]=useState<{assignment_id:number;user_id:number;label:string;staff_role:string}[]>([]);useEffect(()=>{void ethicalMarketplaceApi.getPharmacyGrants(pharmacy).then(data=>setAdmins(data.eligible_admins)).catch(error=>setMessage(error.message));},[pharmacy]);return <form className="workspace-form compact" onSubmit={async event=>{event.preventDefault();const data=new FormData(event.currentTarget);const admin=admins.find(row=>row.assignment_id===Number(data.get('pharmacy_admin')));if(!admin)return;try{await ethicalMarketplaceApi.createPharmacyGrant(pharmacy,{user:admin.user_id,pharmacy_admin:admin.assignment_id,allowed_actions:data.getAll('actions').map(String),valid_from:new Date().toISOString(),valid_until:null});setMessage('Scoped ethical grant created.');}catch(error){setMessage((error as Error).message)}}}><fieldset><legend>Owner-scoped admin grant</legend><label className="full"><span>Assigned pharmacy administrator</span><select name="pharmacy_admin" required><option value="">Choose an assigned administrator</option>{admins.map(admin=><option value={admin.assignment_id} key={admin.assignment_id}>{admin.label}{admin.staff_role?` · ${admin.staff_role}`:''}</option>)}</select></label>{['VIEW_CHAIN_ETHICAL','MANAGE_OWN_STOCK','PREPARE_LISTING','REQUEST_TRANSFER','APPROVE_TRANSFER','DISPATCH','RECEIVE'].map(action=><label className="check" key={action}><input type="checkbox" name="actions" value={action}/>{action.replaceAll('_',' ').toLowerCase()}</label>)}</fieldset>{message&&<p role="status">{message}</p>}<button className="button secondary" type="submit" disabled={!admins.length}>Create exact grant</button></form>}

function EthicalInventoryForm({pharmacy}:{pharmacy:number}){const [message,setMessage]=useState('');return <form className="workspace-form compact" onSubmit={async event=>{event.preventDefault();const data=new FormData(event.currentTarget);try{await ethicalMarketplaceApi.createLot({pharmacy,product:Number(data.get('product')),batch_number:String(data.get('batch_number')),expiry_date:String(data.get('expiry_date')),intact_pack_unit:'pack',on_hand_quantity:Number(data.get('on_hand_quantity')),storage_checks:{confirmed:true},source_reference:String(data.get('source_reference')),last_reconciled_at:new Date().toISOString()});setMessage('Private stock lot recorded. Refresh to see the reconciled balance.');}catch(error){setMessage((error as Error).message)}}}><fieldset><legend>Record a reconciled lot</legend><label><span>Reviewed product ID</span><input name="product" inputMode="numeric" required/></label><label><span>Batch number</span><input name="batch_number" required/></label><label><span>Expiry date</span><input name="expiry_date" type="date" required/></label><label><span>Intact packs on hand</span><input name="on_hand_quantity" type="number" min="1" required/></label><label className="full"><span>Source reference</span><input name="source_reference" required/></label></fieldset>{message&&<p role="status">{message}</p>}<button className="button primary" type="submit">Record private lot</button></form>}

function EthicalListingForm({pharmacy}:{pharmacy:number}){const [message,setMessage]=useState('');return <form className="workspace-form compact" onSubmit={async event=>{event.preventDefault();const data=new FormData(event.currentTarget);try{await ethicalMarketplaceApi.createListing({pharmacy,product:Number(data.get('product')),mode:String(data.get('mode')),amount:String(data.get('amount')||'0'),current_circle:String(data.get('current_circle')),maximum_circle:String(data.get('maximum_circle')),scope_chain:null,lots:[{lot:Number(data.get('lot')),quantity:Number(data.get('quantity'))}]});setMessage('Private draft prepared. The accountable owner must explicitly publish it.');}catch(error){setMessage((error as Error).message)}}}><fieldset><legend>Selected stock only</legend><label><span>Reviewed product ID</span><input name="product" inputMode="numeric" required/></label><label><span>Stock lot ID</span><input name="lot" inputMode="numeric" required/></label><label><span>Intact-pack quantity</span><input name="quantity" type="number" min="1" required/></label><label><span>Mode</span><select name="mode"><option value="SALE">Sale</option><option value="TRANSFER">No-charge transfer</option><option value="SWAP">Reciprocal swap</option></select></label><label><span>Amount AUD</span><input name="amount" type="number" min="0" step="0.01"/></label><label><span>Initial circle</span><select name="current_circle"><option value="CHAIN_PHARMACIES">Chain pharmacies</option><option value="ORGANISATION_OWNERS">Organisation owners</option><option value="PLATFORM_OWNERS">All eligible platform owners</option></select></label><label><span>Maximum circle</span><select name="maximum_circle"><option value="CHAIN_PHARMACIES">Chain pharmacies</option><option value="ORGANISATION_OWNERS">Organisation owners</option><option value="PLATFORM_OWNERS">All eligible platform owners</option></select></label></fieldset>{message&&<p role="status">{message}</p>}<button className="button primary" type="submit">Prepare private draft</button></form>}

function WorkspaceHeader({eyebrow,title}:{eyebrow:string;title:string}){return <header className="workspace-header"><p>{eyebrow}</p><h1>{title}</h1><p>Purpose-built marketplace permissions are checked again on every request and transition.</p></header>}
function Blockers({rows}:{rows:{code:string;message?:string;detail?:string}[]}){return <section className="workspace-panel"><LockKeyhole size={26}/><h2>Complete these access steps</h2><ul>{rows.map(row=><li key={row.code}><strong>{row.code.replaceAll('_',' ').toLowerCase()}</strong><span>{row.message||row.detail}</span></li>)}</ul></section>}
function Empty({title,body,href,label}:{title:string;body:string;href:string;label:string}){return <section className="workspace-panel workspace-empty"><Boxes size={28}/><h2>{title}</h2><p>{body}</p><Link className="button secondary" href={href}>{label}<ArrowRight size={16}/></Link></section>}
function AccessCard(props:{title:string;body:string;href:string;label:string}){return <main className="market-workspace"><div className="container"><Empty {...props}/></div></main>}
function ReconnectCard({retry}:{retry:()=>Promise<void>}){return <main className="market-workspace"><div className="container"><section className="workspace-panel workspace-empty"><TriangleAlert size={28}/><h2>Account connection unavailable.</h2><p>Private marketplace data has not loaded. Reconnect before the app decides whether you are signed in or eligible.</p><button className="button secondary" type="button" onClick={()=>void retry()}>Reconnect account</button></section></div></main>}
function EthicalOverview(){return <div className="ethical-overview"><article><ShieldCheck/><h2>Premises admission</h2><p>PAN evidence, accountable ownership, professional basis and exact pharmacy scope.</p></article><article><BookOpenCheck/><h2>Reviewed catalogue</h2><p>Private reference products and reconciled intact-pack lots only.</p></article><article><Repeat2/><h2>Accountable transfers</h2><p>Independent agreement, reservation, authorisation, dispatch and receipt records.</p></article><article><CheckCircle2/><h2>S8 ceiling</h2><p>Controlled branch, same verified organisation maximum, never public or platform-wide.</p></article></div>}

type PrivateListing={id:string;mode:string;amount:string;current_circle:string;version:number;product_detail?:{name:string;strength:string;form:string;pack_size:string;schedule:string};lot_allocations?:{lot:number;quantity:number}[]};
function PrivateListings({rows,destination}:{rows:unknown[];destination:number}){const listings=rows as PrivateListing[];const [message,setMessage]=useState('');if(!listings.length)return <section className="workspace-panel workspace-section"><Boxes/><h2>No private listings in your current circle.</h2><p>Only deliberately published stock appears here.</p></section>;return <section className="workspace-section"><h2>Available in your permitted circle</h2><div className="private-listing-grid">{listings.map(listing=>{const lot=listing.lot_allocations?.[0];return <article key={listing.id}><span>{listing.product_detail?.schedule}</span><h3>{listing.product_detail?.name}</h3><p>{[listing.product_detail?.strength,listing.product_detail?.form,listing.product_detail?.pack_size].filter(Boolean).join(' · ')}</p><small>{listing.current_circle.replaceAll('_',' ').toLowerCase()} · {listing.mode.toLowerCase()}</small>{lot&&<form onSubmit={async event=>{event.preventDefault();const data=new FormData(event.currentTarget);try{await ethicalMarketplaceApi.requestTransfer(listing.id,{client_request_id:crypto.randomUUID(),destination_pharmacy:destination,lines:[{lot:lot.lot,quantity:Number(data.get('quantity'))}],terms:{settlement:'EXTERNAL'}});setMessage('Transfer request created and stock reserved for review.');}catch(error){setMessage((error as Error).message)}}}><label><span>Intact packs</span><input name="quantity" type="number" min="1" max={lot.quantity} defaultValue="1"/></label><button className="button secondary" type="submit">Request transfer</button></form>}</article>})}</div>{message&&<p className="workspace-alert" role="status">{message}</p>}</section>}

type TransferRow={id:string;state:string;version:number;mode:string;source_pharmacy:number;destination_pharmacy:number;lines:{id:number;lot:number;quantity:number}[]};
function TransferInbox({initial}:{initial:unknown[]}){const [rows,setRows]=useState(initial as TransferRow[]);const [error,setError]=useState('');async function act(row:TransferRow,action:'agree'|'authorise'|'dispatch'|'receive'|'cancel'){setError('');try{const next=await ethicalMarketplaceApi.actOnTransfer(row.id,action,{expected_version:row.version,client_request_id:crypto.randomUUID()});setRows(current=>current.map(item=>item.id===row.id?{...item,...next}:item));}catch(reason){setError((reason as Error).message)}}return <section className="workspace-section"><h2>Accountable transfer records</h2>{error&&<ErrorNote text={error}/>}<div className="transfer-list">{rows.map(row=><article key={row.id}><div><span>{row.mode.toLowerCase()}</span><h3>{row.state.replaceAll('_',' ').toLowerCase()}</h3><p>{row.lines.reduce((sum,line)=>sum+line.quantity,0)} intact packs · version {row.version}</p></div><div>{row.state==='REQUESTED'&&<button onClick={()=>void act(row,'agree')}>Review and agree</button>}{row.state==='AGREED'&&<button onClick={()=>void act(row,'authorise')}>Authorise dispatch</button>}{row.state==='AUTHORISED_FOR_DISPATCH'&&<button onClick={()=>void act(row,'dispatch')}>Record dispatch</button>}{row.state==='DISPATCHED'&&<button onClick={()=>void act(row,'receive')}>Record receipt</button>}{!['DISPATCHED','RECEIVED','CANCELLED'].includes(row.state)&&<button className="quiet" onClick={()=>void act(row,'cancel')}>Cancel</button>}</div></article>)}</div></section>}

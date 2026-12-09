'use client';

import Link from 'next/link';
import {FormEvent,useCallback,useEffect,useRef,useState} from 'react';
import {Boxes,CheckCircle2,Clock3,FileUp,LockKeyhole,PackagePlus,Repeat2,ScanLine,ShieldCheck,TriangleAlert} from 'lucide-react';
import {getSessionGeneration,loginHref} from '@/shared/browser-session';
import {useSession} from '@/shared/session-provider';
import {ethicalMarketplaceApi,type EthicalContext} from './api';

type View='home'|'access'|'inventory'|'new'|'listings'|'transfers';
type Product={id:number;name:string;strength:string;form:string;pack_size:string;schedule:string};
type Lot={id:number;pharmacy:number;product:number;product_detail:Product;batch_number:string;expiry_date:string;on_hand_quantity:number;reserved_quantity:number;available_quantity:number;source_reference:string;version:number};
type Listing={id:string;pharmacy:number;product:number;product_detail:Product;mode:string;amount:string;current_circle:'CHAIN_PHARMACIES'|'ORGANISATION_OWNERS'|'PLATFORM_OWNERS';maximum_circle:'CHAIN_PHARMACIES'|'ORGANISATION_OWNERS'|'PLATFORM_OWNERS';status:string;version:number;lot_allocations:{id:number;lot:number;quantity:number}[];can_owner_authorise?:boolean;escalation_steps?:{id:number;target_circle:string;due_at:string;status:string;reason?:string}[]};
type Transfer={id:string;state:string;version:number;mode:string;source_pharmacy:number;destination_pharmacy:number;lines:{id:number;lot:number;quantity:number}[]};
type EligibleAdmin={assignment_id:number;user_id:number;label:string;staff_role:string};
const LABELS:Record<string,string>={CHAIN_PHARMACIES:'Chain pharmacies',ORGANISATION_OWNERS:'Organisation owners',PLATFORM_OWNERS:'All eligible platform owners'};const ORDER=['CHAIN_PHARMACIES','ORGANISATION_OWNERS','PLATFORM_OWNERS'] as const;

const shellPaths:Record<View,string>={
 home:'/marketplace/ethical',
 access:'/marketplace/ethical/access',
 inventory:'/marketplace/ethical/inventory',
 listings:'/marketplace/ethical/listings',
 new:'/marketplace/ethical/listings/new',
 transfers:'/marketplace/ethical/transfers',
};

type AccessRead='pending'|'ready'|'failed'|'denied'|'signed-out';

function ShellState({title,children}:{title:string;children:React.ReactNode}){
 return <div className="market-workspace"><div className="container">
  <section className="workspace-panel workspace-empty ethical-access-state">
   <LockKeyhole size={28} aria-hidden="true"/><h1>{title}</h1>{children}
  </section>
 </div></div>;
}

function ShellSignIn({view}:{view:View}){
 return <div className="market-workspace"><div className="container"><section className="workspace-panel">
  <LockKeyhole aria-hidden="true"/><h1>Sign in for the private ethical marketplace</h1>
  <p>No medicine data loads before access is checked.</p>
  <a className="button primary" href={loginHref(shellPaths[view])}>Sign in securely</a>
 </section></div></div>;
}

export default function EthicalWorkspaceV2({view}:{view:View}){
 const session=useSession();
 if(session.status==='loading')return <div className="market-workspace"><p className="container workspace-loading" role="status">Checking secure ethical access…</p></div>;
 if(session.status==='unavailable')return <ShellState title="Account connection unavailable"><p>Reconnect before access or eligibility is decided.</p><button className="button secondary" type="button" onClick={()=>void session.reload()}>Reconnect account</button></ShellState>;
 if(session.status==='anonymous'||!session.user)return <ShellSignIn view={view}/>;
 const generation=getSessionGeneration();
 return <EthicalWorkspaceForAccount key={`${session.user.id}:${generation}:${view}`} view={view} generation={generation}/>;
}

function EthicalWorkspaceForAccount({view,generation}:{view:View;generation:number}){
 const [contexts,setContexts]=useState<EthicalContext[]>([]);
 const [selected,setSelected]=useState<number>();
 const [rows,setRows]=useState<unknown[]>([]);
 const [accessRead,setAccessRead]=useState<AccessRead>('pending');
 const [attempt,setAttempt]=useState(0);
 const accessRequest=useRef<{attempt:number;result:ReturnType<typeof ethicalMarketplaceApi.getAccess>}|null>(null);
 const retryPending=useRef(false);
 const [error,setError]=useState('');
 const activeReqRef=useRef(0);

 useEffect(()=>{
  let live=true;
  const current=()=>live&&generation===getSessionGeneration();
  void (async()=>{
   try{
    if(accessRequest.current?.attempt!==attempt)accessRequest.current={attempt,result:ethicalMarketplaceApi.getAccess()};
    const data=await accessRequest.current.result;
    if(!current())return;
    const next=data?.contexts;
    if(!Array.isArray(next)||!next.every(row=>Number.isSafeInteger(row?.pharmacy?.id)&&row.pharmacy.id>0&&typeof row.pharmacy.label==='string'&&typeof row.admitted==='boolean'&&Array.isArray(row.blockers)&&row.blockers.every(blocker=>typeof blocker?.code==='string'))){
     setAccessRead('failed');
     return;
    }
    setContexts(next);
    setSelected(current=>current&&next.some(row=>row.pharmacy.id===current)?current:next[0]?.pharmacy.id);
    setAccessRead('ready');
   }catch(reason){
    if(!current())return;
    const status=(reason as {status?:number}|null)?.status;
    setAccessRead(status===401?'signed-out':[403,404,410].includes(status??0)?'denied':'failed');
   }finally{if(current())retryPending.current=false;}
  })();
  return()=>{live=false;};
 },[attempt,generation]);

 useEffect(()=>()=>{activeReqRef.current+=1;},[]);

 const context=contexts.find(row=>row.pharmacy.id===selected);

 const reload=useCallback(async()=>{
  if(!selected||!context||view==='access'||!context.admitted||context.blockers.length){
   setRows([]);
   return;
  }
  const reqId=++activeReqRef.current;
  setRows([]);
  setError('');
  try{
   let result:unknown[]=[];
   if(view==='inventory'){
    result=await ethicalMarketplaceApi.getLots({pharmacy:selected});
   }else if(view==='transfers'){
    result=await ethicalMarketplaceApi.listTransfers({pharmacy:selected});
   }else if(view==='listings'||view==='new'){
    const data=await ethicalMarketplaceApi.getMyListings({pharmacy:selected});
    result=data.results||[];
   }else{
    const data=await ethicalMarketplaceApi.listListings({pharmacy:selected});
    result=data.results||[];
   }
   if(activeReqRef.current===reqId){
    setRows(result);
   }
  }catch(reason){
   if(activeReqRef.current===reqId){
    setError((reason as Error).message);
   }
  }
 },[selected,view,context?.admitted,context?.blockers.length]);

 useEffect(()=>{
  if(accessRead==='ready'&&selected&&view!=='access')void reload();
 },[accessRead,selected,view,reload]);

 const handlePharmacyChange=(nextId:number)=>{
  activeReqRef.current+=1;
  setRows([]);
  setError('');
  setSelected(nextId);
 };

 if(accessRead==='pending')return <div className="market-workspace"><p className="container workspace-loading" role="status">Checking secure ethical access…</p></div>;
 if(accessRead==='signed-out')return <ShellSignIn view={view}/>;
 if(accessRead==='denied')return <ShellState title="Private access isn’t available for this account">
  <p>You can return to the public guidance to see how pharmacy access works.</p>
  <Link className="button secondary" href="/marketplace/medicines">Back to access guidance</Link>
 </ShellState>;
 if(accessRead==='failed')return <ShellState title="Couldn’t check your pharmacy access">
  <p>Your pharmacy access hasn’t been checked. Try again to load your current status.</p>
  <button className="button secondary" type="button" onClick={()=>{
   if(retryPending.current||generation!==getSessionGeneration())return;
   retryPending.current=true;
   setAccessRead('pending');
   setAttempt(current=>current+1);
  }}>Try again</button>
 </ShellState>;

 return (
  <div className="market-workspace ethical-workspace">
   <div className="container">
    <header className="workspace-header">
     <p>PRIVATE ETHICAL MARKETPLACE</p>
     <h1>{view==='home'?'Restricted medicine stock exchange':view==='access'?'Access and premises approval':view==='inventory'?'Private inventory and import':view==='new'?'Prepare selected medicine stock':view==='listings'?'My ethical listings':'Transfer inbox'}</h1>
    </header>
    {contexts.length>1&& (
     <label className="workspace-context">
      <span>Acting pharmacy</span>
      <select value={selected||''} onChange={e=>handlePharmacyChange(Number(e.target.value))}>
       {contexts.map(row=><option key={row.pharmacy.id} value={row.pharmacy.id}>{row.pharmacy.label}</option>)}
      </select>
     </label>
    )}
    {error&&<p className="workspace-alert"><TriangleAlert size={16}/>{error}</p>}
    {!contexts.length?(
     <section className="workspace-panel"><h2>No eligible pharmacy context</h2><Link className="button secondary" href={shellPaths.access}>Check pharmacy access</Link></section>
    ):context&&view==='access'?(
     <Access key={context.pharmacy.id} context={context}/>
    ):context&&(!context.admitted||context.blockers.length)?(
     <section className="workspace-panel"><LockKeyhole aria-hidden="true"/><h2>Complete these access steps</h2>
      {context.blockers.length>0&&<ul>{context.blockers.map(row=><li key={row.code}>{row.message||row.detail}</li>)}</ul>}
      <Link className="button secondary" href={shellPaths.access}>Check pharmacy access</Link>
     </section>
    ):context?(
     render(view,context,rows,reload,setError)
    ):null}
   </div>
  </div>
 );
}

function render(view:View,context:EthicalContext,rows:unknown[],reload:()=>Promise<void>,setError:(v:string)=>void){
 const key=context.pharmacy.id;
 if(view==='home')return <><Overview key="overview"/><Discovery key={key} rows={rows as Listing[]} destination={context.pharmacy.id} setError={setError}/></>;
 if(view==='inventory')return <Inventory key={key} pharmacy={context.pharmacy.id} lots={rows as Lot[]} reload={reload} setError={setError}/>;
 if(view==='new')return <Composer key={key} pharmacy={context.pharmacy.id} setError={setError}/>;
 if(view==='listings')return <Mine key={key} rows={rows as Listing[]} isOwner={context.is_owner} reload={reload} setError={setError}/>;
 return <Transfers key={key} rows={rows as Transfer[]} reload={reload} setError={setError}/>;
}

function Overview(){return <div className="ethical-overview"><article><ShieldCheck/><h2>Premises admission</h2><p>PBS/PAN evidence and exact pharmacy scope.</p></article><article><ScanLine/><h2>Private inventory</h2><p>Barcode-backed products and reconciled lots.</p></article><article><Repeat2/><h2>Escalation</h2><p>Chain pharmacies → organisation owners → platform owners. S8 stops at organisation.</p></article><article><CheckCircle2/><h2>Accountable transfer</h2><p>Request, agreement, authorisation, dispatch and receipt.</p></article></div>}

function Access({context}:{context:EthicalContext}){
 const [message,setMessage]=useState('');
 const [admins,setAdmins]=useState<EligibleAdmin[]>([]);
 const canApply=context.blockers.some(row=>row.code==='PHARMACY_APPROVAL_REQUIRED');
 useEffect(()=>{
  if(!context.admitted||!context.is_owner)return;
  ethicalMarketplaceApi.getPharmacyGrants(context.pharmacy.id)
   .then(data=>setAdmins(data.eligible_admins||[]))
   .catch(error=>setMessage((error as Error).message));
 },[context.admitted,context.is_owner,context.pharmacy.id]);
 return <div className="workspace-stack">
  {context.admitted&&<section className="workspace-panel"><CheckCircle2/><h2>Private access admitted</h2><p>This pharmacy context has passed the current premises, professional and authority checks.</p></section>}
  {!context.admitted&&!canApply&&context.blockers.length>0&&<section className="workspace-panel"><LockKeyhole/><h2>Complete these access steps</h2><ul>{context.blockers.map(row=><li key={row.code}>{row.message||row.detail}</li>)}</ul></section>}
  {canApply&&<form className="workspace-form compact" onSubmit={async e=>{e.preventDefault();try{await ethicalMarketplaceApi.submitPharmacyApproval(context.pharmacy.id,new FormData(e.currentTarget));setMessage('Premises application submitted for private review.')}catch(error){setMessage((error as Error).message)}}}><fieldset><legend>Premises application</legend><label><span>PBS/PAN approval number</span><input name="pbs_approval_number" required/></label><label><span>Business phone</span><input name="business_phone" required/></label><label><span>Business email</span><input name="business_email" type="email" required/></label><label className="full"><span>Private evidence</span><input name="evidence" type="file" required/></label></fieldset><button className="button primary">Submit for review</button></form>}
  {context.admitted&&context.is_owner&&<form className="workspace-form compact" onSubmit={async e=>{e.preventDefault();const data=new FormData(e.currentTarget);const admin=admins.find(row=>row.assignment_id===Number(data.get('pharmacy_admin')));if(!admin)return;try{await ethicalMarketplaceApi.createPharmacyGrant(context.pharmacy.id,{user:admin.user_id,pharmacy_admin:admin.assignment_id,allowed_actions:data.getAll('actions').map(String),valid_from:new Date().toISOString(),valid_until:null});setMessage('Exact ethical pharmacy-admin grant created.');e.currentTarget.reset();}catch(error){setMessage((error as Error).message)}}}><fieldset><legend>Owner-scoped pharmacy-admin grant</legend><label className="full"><span>Assigned administrator</span><select name="pharmacy_admin" required><option value="">Choose administrator</option>{admins.map(row=><option key={row.assignment_id} value={row.assignment_id}>{row.label}{row.staff_role?` · ${row.staff_role}`:''}</option>)}</select></label>{['VIEW_CHAIN_ETHICAL','MANAGE_OWN_STOCK','PREPARE_LISTING','REQUEST_TRANSFER','APPROVE_TRANSFER','DISPATCH','RECEIVE'].map(action=><label className="check" key={action}><input name="actions" type="checkbox" value={action}/>{action.replaceAll('_',' ').toLowerCase()}</label>)}</fieldset><button className="button secondary" disabled={!admins.length}>Create exact grant</button></form>}
  {message&&<p role="status">{message}</p>}
 </div>;
}

function Inventory({pharmacy,lots,reload,setError}:{pharmacy:number;lots:Lot[];reload:()=>Promise<void>;setError:(v:string)=>void}){const [barcode,setBarcode]=useState('');const [product,setProduct]=useState<Product>();const [batch,setBatch]=useState<{id:number;row_count:number}>();const [message,setMessage]=useState('');async function lookup(){try{const found=await ethicalMarketplaceApi.lookupCatalogue({pharmacy,barcode});if('id' in found){setProduct(found as Product);setMessage('Reviewed private product matched.')}else setMessage('No approved product matched.')}catch(error){setError((error as Error).message)}}return <div className="workspace-stack"><section className="workspace-panel"><h2>Scan or enter a medicine barcode</h2><div className="inline-upload"><input value={barcode} onChange={e=>setBarcode(e.target.value)} placeholder="Barcode"/><button type="button" onClick={()=>void lookup()}><ScanLine size={14}/> Lookup</button></div>{product&&<p><strong>{product.name}</strong> · {product.strength} · {product.form} · {product.schedule}</p>}</section>{product&&<form className="workspace-form compact" onSubmit={async e=>{e.preventDefault();const data=new FormData(e.currentTarget);try{await ethicalMarketplaceApi.createLot({pharmacy,product:product.id,batch_number:String(data.get('batch_number')),expiry_date:String(data.get('expiry_date')),intact_pack_unit:'pack',on_hand_quantity:Number(data.get('on_hand_quantity')),storage_checks:{manual_reconciliation_attested:true},source_reference:String(data.get('source_reference')),last_reconciled_at:new Date().toISOString()});setMessage('Private lot reconciled.');e.currentTarget.reset();await reload();}catch(error){setError((error as Error).message)}}}><fieldset><legend>Record reconciled lot</legend><label><span>Batch number</span><input name="batch_number" required/></label><label><span>Expiry date</span><input name="expiry_date" type="date" required/></label><label><span>Intact packs on hand</span><input name="on_hand_quantity" type="number" min="1" required/></label><label><span>Source reference</span><input name="source_reference" required/></label></fieldset><button className="button primary" type="submit">Record private lot</button></form>}<form className="workspace-form compact" onSubmit={async e=>{e.preventDefault();const data=new FormData(e.currentTarget);data.set('pharmacy',String(pharmacy));data.set('source_rights_attested','true');try{const staged=await ethicalMarketplaceApi.uploadImport(data);setBatch({id:staged.id,row_count:staged.row_count??0});setMessage(`${staged.row_count??0} row(s) staged.`)}catch(error){setError((error as Error).message)}}}><fieldset><legend>Import inventory CSV</legend><label><span>Source name</span><input name="source_name" required/></label><label><span>CSV file</span><input name="file" type="file" accept=".csv,text/csv" required/></label></fieldset><button className="button secondary"><FileUp size={15}/> Stage CSV</button></form>{batch&&<section className="workspace-panel"><p>{batch.row_count} row(s) staged. No stock changes until commit.</p><button className="button primary" type="button" onClick={async()=>{try{const r=await ethicalMarketplaceApi.commitImport(batch.id);setMessage(`${r.status}: ${r.accepted_count} accepted, ${r.rejected_count} rejected`);await reload()}catch(error){setError((error as Error).message)}}}>Commit reconciled inventory</button></section>}<section className="workspace-section"><h2>Current private lots</h2>{lots.map(lot=><article key={lot.id}><strong>{lot.product_detail.name} {lot.product_detail.strength}</strong><p>Batch {lot.batch_number} · exp {lot.expiry_date} · {lot.available_quantity} available</p></article>)}</section>{message&&<p role="status">{message}</p>}</div>}

function Composer({pharmacy,setError}:{pharmacy:number;setError:(v:string)=>void}){
 const [lots,setLots]=useState<Lot[]>([]);
 const [selectedLot,setSelectedLot]=useState<number>();
 const [message,setMessage]=useState('');
 useEffect(()=>{
  let isMounted=true;
  setLots([]);
  ethicalMarketplaceApi.getLots({pharmacy})
   .then(data=>{if(isMounted){setLots(data);setSelectedLot(data.find(row=>row.available_quantity>0)?.id);}})
   .catch(error=>{if(isMounted)setError(error.message);});
  return ()=>{isMounted=false;};
 },[pharmacy,setError]);
 const lot=lots.find(row=>row.id===selectedLot);
 const isS8=(lot?.product_detail.schedule||'').toUpperCase()==='S8';
 return <form className="workspace-form compact" onSubmit={async e=>{e.preventDefault();const data=new FormData(e.currentTarget);if(!lot)return;try{await ethicalMarketplaceApi.createListing({pharmacy,product:lot.product,mode:String(data.get('mode')),amount:String(data.get('amount')||'0'),current_circle:'CHAIN_PHARMACIES',maximum_circle:String(data.get('maximum_circle')),scope_chain:null,lots:[{lot:lot.id,quantity:Number(data.get('quantity'))}]});setMessage('Private draft prepared. The accountable owner must publish it.')}catch(error){setError((error as Error).message)}}}><fieldset><legend>Selected stock only</legend><label className="full"><span>Reconciled lot</span><select name="lot" value={selectedLot||''} onChange={event=>setSelectedLot(Number(event.target.value))} required><option value="">Choose lot</option>{lots.filter(row=>row.available_quantity>0).map(row=><option value={row.id} key={row.id}>{row.product_detail.name} · {row.product_detail.schedule} · batch {row.batch_number} · {row.available_quantity} available</option>)}</select></label><label><span>Quantity</span><input name="quantity" type="number" min="1" max={lot?.available_quantity||1} required/></label><label><span>Mode</span><select name="mode"><option value="SALE">Sale</option><option value="TRANSFER">No-charge transfer</option><option value="SWAP">Swap</option></select></label><label><span>Amount AUD</span><input name="amount" type="number" min="0" step="0.01"/></label><label><span>Maximum audience</span><select name="maximum_circle" defaultValue={isS8?'ORGANISATION_OWNERS':'PLATFORM_OWNERS'} key={String(isS8)}><option value="CHAIN_PHARMACIES">Chain only</option><option value="ORGANISATION_OWNERS">Organisation owners</option>{!isS8&&<option value="PLATFORM_OWNERS">Platform owners</option>}</select></label></fieldset><button className="button primary" disabled={!lot}><PackagePlus size={15}/> Prepare private draft</button>{message&&<p role="status">{message}</p>}</form>;
}

function Mine({rows,isOwner,reload,setError}:{rows:Listing[];isOwner:boolean;reload:()=>Promise<void>;setError:(v:string)=>void}){
 async function act(row:Listing,action:string,extra:Record<string,unknown>={}){
  try{
   await ethicalMarketplaceApi.actOnListing(row.id,action as 'publish'|'withdraw'|'escalation',{expected_version:row.version,...extra});
   await reload();
  }catch(error){
   setError((error as Error).message);
  }
 }
 return (
  <section className="workspace-section">
   <div className="workspace-title-row">
    <h2>My ethical listings</h2>
    <Link className="button primary" href="/marketplace/ethical/listings/new">Prepare stock</Link>
   </div>
   {rows.length===0?<p>No listings prepared for this pharmacy yet.</p>:rows.map(row=>{
    const idx=ORDER.indexOf(row.current_circle);
    const max=ORDER.indexOf(row.maximum_circle);
    const next=idx<max?ORDER[idx+1]:null;
    return (
     <article key={row.id}>
      <div>
       <span>{row.product_detail.schedule} · {row.status.toLowerCase()}</span>
       <h3>{row.product_detail.name}</h3>
       <p>{LABELS[row.current_circle]} → max {LABELS[row.maximum_circle]}</p>
       {row.escalation_steps?.filter(step=>step.status==='PENDING').map(step=><small key={step.id}><Clock3 size={13}/> {LABELS[step.target_circle]} scheduled {new Date(step.due_at).toLocaleString()}</small>)}
      </div>
      <div>
       {row.status==='DRAFT'&&isOwner&&<button onClick={()=>void act(row,'publish')}>Owner publish</button>}
       {row.status==='PUBLISHED'&&isOwner&&next&&<><button onClick={()=>void act(row,'escalation',{target_circle:next,schedule:[]})}>Escalate to {LABELS[next]}</button><form onSubmit={event=>{event.preventDefault();const due=String(new FormData(event.currentTarget).get('due_at')||'');if(due)void act(row,'escalation',{target_circle:row.current_circle,schedule:[{target_circle:next,due_at:new Date(due).toISOString()}]});}}><input name="due_at" type="datetime-local" required/><button className="quiet">Schedule {LABELS[next]}</button></form></>}
       {['PUBLISHED','RESERVED'].includes(row.status)&&isOwner&&<button className="quiet" onClick={()=>void act(row,'withdraw')}>Withdraw</button>}
      </div>
     </article>
    );
   })}
  </section>
 );
}

function Discovery({rows,destination,setError}:{rows:Listing[];destination:number;setError:(v:string)=>void}){
 const [message,setMessage]=useState('');
 return (
  <section className="workspace-section">
   <h2>Available in your permitted circle</h2>
   {rows.length?<div className="private-listing-grid">{rows.map(row=>{const allocation=row.lot_allocations[0];return <article key={row.id}><span>{row.product_detail.schedule}</span><h3>{row.product_detail.name}</h3><p>{row.product_detail.strength} · {row.product_detail.form} · {row.product_detail.pack_size}</p><small>{LABELS[row.current_circle]} · {row.mode.toLowerCase()}</small>{allocation&&<form className="ethical-request" onSubmit={async event=>{event.preventDefault();const form=new FormData(event.currentTarget);try{await ethicalMarketplaceApi.requestTransfer(row.id,{client_request_id:crypto.randomUUID(),destination_pharmacy:destination,lines:[{lot:allocation.lot,quantity:Number(form.get('quantity'))}],terms:{settlement:'EXTERNAL'}});setMessage('Transfer request recorded for the accountable review path.');event.currentTarget.reset();}catch(error){setError((error as Error).message)}}}><label><span>Intact packs</span><input name="quantity" type="number" min="1" max={allocation.quantity} defaultValue="1" required/></label><button className="button secondary" type="submit">Request transfer</button></form>}</article>})}</div>:(
    <section className="workspace-panel"><Boxes/><h3>No private listings in your current circle.</h3></section>
   )}
   {message&&<p role="status">{message}</p>}
  </section>
 );
}

function Transfers({rows,reload,setError}:{rows:Transfer[];reload:()=>Promise<void>;setError:(v:string)=>void}){
 async function act(row:Transfer,action:string){
  try{
   await ethicalMarketplaceApi.actOnTransfer(row.id,action as 'agree'|'authorise'|'dispatch'|'receive'|'cancel',{expected_version:row.version,client_request_id:crypto.randomUUID()});
   await reload();
  }catch(error){
   setError((error as Error).message);
  }
 }
 return (
  <section className="workspace-section">
   <h2>Accountable transfer records</h2>
   {rows.length===0?<p>No transfer records for this pharmacy.</p>:<div className="transfer-list">{rows.map(row=><article key={row.id}><div><span>{row.mode.toLowerCase()}</span><h3>{row.state.replaceAll('_',' ').toLowerCase()}</h3><p>{row.lines.reduce((sum,line)=>sum+line.quantity,0)} intact packs · version {row.version}</p></div><div>{row.state==='REQUESTED'&&<button onClick={()=>void act(row,'agree')}>Review and agree</button>}{row.state==='AGREED'&&<button onClick={()=>void act(row,'authorise')}>Authorise dispatch</button>}{row.state==='AUTHORISED_FOR_DISPATCH'&&<button onClick={()=>void act(row,'dispatch')}>Record dispatch</button>}{row.state==='DISPATCHED'&&<button onClick={()=>void act(row,'receive')}>Record receipt</button>}{!['DISPATCHED','RECEIVED','CANCELLED'].includes(row.state)&&<button className="quiet" onClick={()=>void act(row,'cancel')}>Cancel</button>}</div></article>)}</div>}
  </section>
 );
}

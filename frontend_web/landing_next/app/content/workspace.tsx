'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, FileText, Plus, Send, Users, Eye, ShieldCheck } from 'lucide-react';
import VisualEditor from '@/components/visual-editor';
import RichContent, {emptyDocument, type RichNode} from '@/components/rich-content';
import {contentOperations} from '@/lib/browser-api';
import type {Page} from '@/lib/hub';
import {useSession} from '@/shared/session-provider';
import {authDomain} from '@chemisttasker/shared-core';

type Grants=Record<string,'writer'|'publisher'>;
type Me={user_id:number;name:string;administrator:boolean;areas:Grants;area_labels:Record<string,string>};
type Payload={title:string;slug:string;excerpt:string;topic:string;body_document:RichNode;author_name:string;cover_url:string;cover_alt:string;source_name:string;source_url:string;seo_title:string;seo_description:string;featured:boolean;comments_open:boolean};
type Document={id:number;area:string;archived:boolean;revision:{id:number;version:number;status:string;payload:Payload;publish_at:string|null;feedback:string}};
type Invite={id:number;email:string;assignments:Grants;expires_at:string;accepted_at:string|null;revoked_at:string|null};
type TeamMember={id:number;email:string;name:string;assignments:Grants};
const fresh=():Payload=>({title:'',slug:'',excerpt:'',topic:'community',body_document:emptyDocument,author_name:'ChemistTasker Editorial',cover_url:'',cover_alt:'',source_name:'',source_url:'',seo_title:'',seo_description:'',featured:false,comments_open:true});
const errorText=(e:unknown)=>(e as Error).message||'This action could not be completed.';
function Pager({page,next,onPage}:{page:number;next:boolean;onPage:(n:number)=>void}){return <div className="ct-pagination"><button disabled={page===1} onClick={()=>onPage(page-1)}>Previous</button><span>Page {page}</span><button disabled={!next} onClick={()=>onPage(page+1)}>Next</button></div>;}

function OpeningWorkspace(){
 return <main id="hub-main" className="ct-shell"><p role="status">Opening your publishing workspace…</p></main>;
}

function WorkspaceWelcome({signedIn,takeFocus}:{signedIn:boolean;takeFocus:()=>boolean}){
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{if(takeFocus())heading.current?.focus();},[takeFocus]);
 return <main id="hub-main" className="ct-invite ct-card">
  <p className="ct-eyebrow">ChemistTasker publishing</p><h1 ref={heading} tabIndex={-1}>Your publishing workspace</h1>
  <p>Publishing requires an invitation and assigned responsibilities. Accept the invitation sent to your email or ask for your access to be reviewed.</p>
  {signedIn?<><Link className="ct-button ct-primary" href={authDomain.accessRequestHref('/content')}>Request access</Link><p>Requesting access does not grant publishing responsibilities.</p></>
    :<Link className="ct-button ct-primary" href="/community/sign-in?next=/content">Sign in</Link>}
 </main>;
}

function WorkspaceRecovery({retry,checking,transferFocus}:{retry:()=>void;checking:boolean;transferFocus:(active:boolean)=>void}){
 return <main id="hub-main" className="ct-invite ct-card">
  <p className="ct-eyebrow">ChemistTasker publishing</p><h1>Your publishing workspace</h1>
  <p role="alert">We couldn’t open your publishing workspace. Try again or keep browsing the community.</p>
  <div className="ct-actions">
   <button className="ct-primary" type="button" aria-disabled={checking}
     onClick={event=>{if(!checking){transferFocus(event.currentTarget.matches(':focus-visible'));retry();}}}>Try again</button>
   <Link className="ct-button" href="/hubs">Visit the community</Link>
  </div>
  {checking&&<p role="status">Checking your publishing workspace…</p>}
 </main>;
}

export default function ContentDashboard(){
 const {user,status,reload}=useSession();
 const [retryingSession,setRetryingSession]=useState(false);
 const retrying=useRef(false);
 const focusOnArrival=useRef(false);
 const transferFocus=(active:boolean)=>{focusOnArrival.current=active;};
 const takeFocus=useCallback(()=>{
  const requested=focusOnArrival.current;
  focusOnArrival.current=false;
  return requested&&document.activeElement===document.body;
 },[]);
 async function retrySession(){
  if(retrying.current)return;
  retrying.current=true;setRetryingSession(true);
  try{await reload();}finally{retrying.current=false;setRetryingSession(false);}
 }
 if(status==='loading')return <OpeningWorkspace/>;
 if(status==='anonymous'||(!user&&status==='authenticated'))return <WorkspaceWelcome signedIn={false} takeFocus={takeFocus}/>;
 // Keep the same account's unsaved form in memory during a failed session recheck, not on screen.
 return <>
  {status==='unavailable'&&<WorkspaceRecovery retry={()=>void retrySession()} checking={retryingSession} transferFocus={transferFocus}/>}
  {user&&<ContentWorkspace key={user.id} accountId={user.id} paused={status!=='authenticated'} takeFocus={takeFocus} transferFocus={transferFocus}/>}
 </>;
}

function ContentWorkspace({accountId,paused,takeFocus,transferFocus}:{accountId:number;paused:boolean;takeFocus:()=>boolean;transferFocus:(active:boolean)=>void}){
 const [me,setMe]=useState<Me>();const [access,setAccess]=useState<'loading'|'ready'|'denied'|'unavailable'>('loading');const [checking,setChecking]=useState(false);
 const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const retryingAccess=useRef(false);const mounted=useRef(false);const heading=useRef<HTMLHeadingElement>(null);
 const readsPaused=useRef(paused);readsPaused.current=paused;
 const [area,setArea]=useState('');const [tab,setTab]=useState('content');const [rows,setRows]=useState<Page<Document>>();const [page,setPage]=useState(1);
 const [doc,setDoc]=useState<Document|null>(null);const [editing,setEditing]=useState(false);const [form,setForm]=useState<Payload>(fresh);const [dirty,setDirty]=useState(false);const [slugEdited,setSlugEdited]=useState(false);const [preview,setPreview]=useState(false);const [schedule,setSchedule]=useState('');const [feedback,setFeedback]=useState('');
 const load=useCallback(async()=>{if(!area||readsPaused.current)return;try{setRows(await contentOperations.documents<Page<Document>>(area, page));}catch(e){setError(errorText(e));}},[area,page]);
 const checkAccess=useCallback(async()=>{
  if(retryingAccess.current||readsPaused.current)return;
  retryingAccess.current=true;setChecking(true);
  try{
   const value=await contentOperations.currentUser<Me>();
   if(!mounted.current)return;
   if(value.user_id!==accountId){setAccess('unavailable');return;}
   if(!Object.keys(value.areas).length){setAccess('denied');return;}
   setMe(value);const writing=Object.keys(value.areas).filter(isPublication);
   setArea(writing[0]||'');if(!writing.length)setTab('moderation');
   setAccess('ready');
  }catch(e){
   if(mounted.current)setAccess((e as {status?:number}).status===403?'denied':'unavailable');
  }finally{
   retryingAccess.current=false;if(mounted.current)setChecking(false);
  }
 },[accountId]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{if(!paused&&access==='loading')void checkAccess();},[access,checkAccess,paused]);
 useEffect(()=>{if(!paused&&access==='ready'&&takeFocus())heading.current?.focus();},[access,paused,takeFocus]);
 useEffect(()=>{if(!paused)void load();},[load,paused]);
 useEffect(()=>{const before=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before);},[dirty]);
 const confirmLeave=()=>!dirty||window.confirm('You have unsaved changes. Leave without saving them?');
 function update<K extends keyof Payload>(key:K,value:Payload[K]){setForm(old=>({...old,[key]:value}));setDirty(true);}
 function start(item:Document|null){if(!confirmLeave())return;setDoc(item);setSlugEdited(!!item);setForm(item?{...fresh(),...item.revision.payload}:fresh());setEditing(true);setPreview(false);setDirty(false);setError('');setMessage('');setSchedule('');setFeedback('');}
 async function save(){setBusy(true);setError('');setMessage('');try{
  const value=await contentOperations.saveDocument<Document>(doc?.id ?? null,doc?{payload:form,version:doc.revision.version}:{area,payload:form});
  setDoc(value);setForm({...fresh(),...value.revision.payload});setDirty(false);setMessage('Draft saved.');await load();
 }catch(e){setError(errorText(e));}finally{setBusy(false);}}
 async function action(name:'submit'|'publish'|'return'|'archive'){if(!doc)return;setBusy(true);setError('');setMessage('');try{
  const value=await contentOperations.documentAction<Document>(doc.id,name,{version:doc.revision.version,...(name==='publish'&&schedule?{publish_at:new Date(schedule).toISOString()}:{}),...(name==='return'?{feedback}:{})});
  setDoc(value);setMessage(name==='publish'?(value.revision.status==='scheduled'?'Publication scheduled.':'Content published.'):name==='archive'?'Content archived.':name==='submit'?'Submitted for review.':'Returned to draft.');await load();
 }catch(e){setError(errorText(e));}finally{setBusy(false);}}
 const publisher=!!me&&me.areas[area]==='publisher';const frozen=doc&&['submitted','scheduled'].includes(doc.revision.status);const article=area==='blog'||area==='news';
 if(paused)return null;
 if(access==='loading')return <OpeningWorkspace/>;
 if(access==='unavailable')return <WorkspaceRecovery retry={()=>void checkAccess()} checking={checking} transferFocus={transferFocus}/>;
 if(access==='denied'||!me)return <WorkspaceWelcome signedIn takeFocus={takeFocus}/>;
 return <main id="hub-main" className="ct-shell"><header className="ct-heading"><div><p className="ct-eyebrow">ChemistTasker publishing</p><h1 ref={heading} tabIndex={-1}>A place for your perspective.</h1><p>Write, review, and share with the pharmacy community.</p></div><Link className="ct-button" href="/hubs"><Eye size={18}/>Visit the community</Link></header>
 {error&&<div className="ct-message" role="alert">{error}</div>}{message&&<div className="ct-message" role="status">{message}</div>}
 <div className="ct-tabs" role="tablist" aria-label="Workspace sections">{[...(Object.keys(me.areas).some(isPublication)?[['content','Content',FileText]]:[]),['moderation','Moderation',ShieldCheck],...(me.administrator?[['team','Team',Users]]:[])].map(([key,label,Icon])=>{const Symbol=Icon as typeof FileText;return <button key={String(key)} role="tab" aria-selected={tab===key} onClick={()=>{if(confirmLeave()){setTab(String(key));setEditing(false);setDirty(false);}}}><Symbol size={17}/>{String(label)}</button>;})}</div>
 {tab==='team'?<TeamPanel labels={me.area_labels}/>:tab==='moderation'?<ModerationPanel labels={me.area_labels}/>:<div className="ct-layout"><aside className="ct-card ct-sidebar"><h2>Your publications</h2>{Object.entries(me.areas).filter(([key])=>isPublication(key)).map(([key,role])=><button key={key} aria-pressed={area===key} onClick={()=>{if(confirmLeave()){setArea(key);setPage(1);setEditing(false);setDirty(false);}}}>{me.area_labels[key]}<span className="ct-status">{role}</span></button>)}<p className="ct-muted">Your responsibilities apply only to the areas listed here.</p></aside>
 <section className="ct-card">{!editing?<><div className="ct-heading"><div><h2>{me.area_labels[area]}</h2><p>{rows?`${rows.count} documents`:'Loading documents…'}</p></div><button className="ct-primary" onClick={()=>start(null)}><Plus size={18}/>New draft</button></div>{rows?.results.length===0&&<div className="ct-empty"><FileText size={32}/><h2>Your next story starts here.</h2><p>Create a draft, add your perspective, and share it when it is ready.</p></div>}{rows?.results.map(item=><div className="ct-row" key={item.id}><div><h3>{item.revision.payload.title}</h3><p>{item.archived?'Archived':item.revision.status} · {me.area_labels[item.area]}</p></div><button onClick={()=>start(item)}>Open document</button></div>)}<Pager page={page} next={!!rows?.next} onPage={setPage}/></>:<>
 <div className="ct-heading"><button onClick={()=>{if(confirmLeave()){setEditing(false);setDirty(false);}}}><ArrowLeft size={16}/>Documents</button><span className="ct-status">{dirty?'Unsaved changes':doc?.archived?'Archived':doc?.revision.status||'New draft'}</span></div>
 {doc?.revision.feedback&&<p className="ct-notice">Review feedback: {doc.revision.feedback}</p>}
 {doc?.revision.status==='published'&&<p className="ct-notice">Saving edits creates a working revision. The published version stays visible until a publisher approves the replacement.</p>}
 <div className="ct-actions" style={{marginBottom:20}}><button aria-pressed={!preview} onClick={()=>setPreview(false)}>Write</button><button aria-pressed={preview} onClick={()=>setPreview(true)}><Eye size={17}/>Preview</button></div>
 {preview?<article className="ct-preview"><h1>{form.title||'Untitled draft'}</h1>{article&&<p>{form.excerpt}</p>}{form.cover_url&&<img src={form.cover_url} alt={form.cover_alt}/>}<RichContent document={form.body_document}/></article>:<div className="ct-form"><label>{article?'Article title':'Post title'}<input maxLength={200} value={form.title} disabled={!!frozen} onChange={e=>{update('title',e.target.value);if(!doc&&!slugEdited)update('slug',e.target.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''));}}/></label>
 {article&&<><div className="ct-form-grid"><label>URL slug<input value={form.slug} maxLength={220} disabled={!!frozen||!!doc&&['published','superseded'].includes(doc.revision.status)} onChange={e=>{setSlugEdited(true);update('slug',e.target.value);}}/></label><label>Topic<select value={form.topic} disabled={!!frozen} onChange={e=>update('topic',e.target.value)}>{Object.entries({practice:'Pharmacy practice',career:'Careers & learning',tga:'TGA updates',industry:'Industry news',community:'Community'}).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label></div><label>Summary<textarea value={form.excerpt} maxLength={320} disabled={!!frozen} onChange={e=>update('excerpt',e.target.value)}/></label></>}
 <div><label>Body</label><VisualEditor key={`${doc?.id||'new'}-${doc?.revision.status||'draft'}`} value={form.body_document} disabled={!!frozen} onChange={value=>update('body_document',value)}/></div>
 {article&&<details className="ct-details"><summary>Images, attribution, and search appearance</summary><label>Upload cover image<input type="file" accept="image/jpeg,image/png,image/webp" disabled={!!frozen||busy} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;setBusy(true);setError('');try{const data=new FormData();data.append('file',file);const result=await contentOperations.uploadMedia<{url:string}>(data);update('cover_url',result.url);}catch(error){setError(errorText(error));}finally{setBusy(false);}}}/></label><div className="ct-form-grid">{(['author_name','cover_url','cover_alt','source_name','source_url','seo_title','seo_description'] as const).map(key=><label key={key}>{({author_name:'Displayed byline',cover_url:'Cover image URL',cover_alt:'Cover image description',source_name:'Source name',source_url:'Source URL',seo_title:'Search title',seo_description:'Search description'})[key]}<input value={form[key]} disabled={!!frozen} onChange={e=>update(key,e.target.value)}/></label>)}</div><label className="ct-check"><input type="checkbox" checked={form.featured} disabled={!!frozen} onChange={e=>update('featured',e.target.checked)}/>Feature this article</label></details>}
 <label className="ct-check"><input type="checkbox" checked={form.comments_open} disabled={!!frozen} onChange={e=>update('comments_open',e.target.checked)}/>Allow comments</label></div>}
 <div className="ct-actions" style={{marginTop:24}}><button className="ct-primary" disabled={busy||!!frozen||(!dirty&&!!doc)} onClick={()=>void save()}>{busy?'Working…':'Save draft'}</button>{doc?.revision.status==='draft'&&<button disabled={busy||dirty} onClick={()=>void action('submit')}><Send size={16}/>Submit for review</button>}</div>
 {publisher&&doc&&<div className="ct-form" style={{marginTop:24}}>{['draft','submitted'].includes(doc.revision.status)&&<><label>Schedule publication (your local time; leave empty to publish now)<input type="datetime-local" value={schedule} onChange={e=>setSchedule(e.target.value)}/></label><button className="ct-primary" disabled={busy||dirty} onClick={()=>void action('publish')}>{schedule?'Schedule publication':'Publish now'}</button></>}{['submitted','scheduled'].includes(doc.revision.status)&&<><label>Feedback for the writer<textarea value={feedback} maxLength={3000} onChange={e=>setFeedback(e.target.value)}/></label><button disabled={busy} onClick={()=>void action('return')}>Return to draft</button></>}<button disabled={busy||dirty||doc.archived} onClick={()=>{if(window.confirm('Archive this content and remove it from public view?'))void action('archive');}}>Archive content</button></div>}
 </>}</section></div>}</main>;
}

function GrantFields({labels,value,onChange}:{labels:Record<string,string>;value:Grants;onChange:(value:Grants)=>void}){return <div className="ct-form-grid">{Object.entries(labels).map(([key,label])=><label key={key}>{label}<select value={value[key]||''} onChange={e=>{const next={...value};if(e.target.value)next[key]=e.target.value as 'writer'|'publisher';else delete next[key];onChange(next);}}><option value="">No access</option><option value="writer">Writer</option><option value="publisher">Publisher</option></select></label>)}</div>;}

function TeamPanel({labels}:{labels:Record<string,string>}){
 const [email,setEmail]=useState('');const [grants,setGrants]=useState<Grants>({});const [invites,setInvites]=useState<Page<Invite>>();const [members,setMembers]=useState<Page<TeamMember>>();const [page,setPage]=useState(1);const [memberPage,setMemberPage]=useState(1);const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const reload=useCallback(async()=>{const [i,m]=await Promise.all([contentOperations.invitations<Page<Invite>>(page),contentOperations.teamMembers<Page<TeamMember>>(memberPage)]);setInvites(i);setMembers(m);},[page,memberPage]);
 useEffect(()=>{reload().catch(e=>setError(errorText(e)));},[reload]);
 async function run(command:'invite'|'resend'|'revoke'|'assign',id?:number,body?:unknown){setBusy(true);setError('');setMessage('');try{const result=command==='invite'?await contentOperations.inviteContributor<{detail:string}>(body):command==='resend'?await contentOperations.resendInvitation<{detail:string}>(id!):command==='revoke'?await contentOperations.revokeInvitation<{detail:string}>(id!):await contentOperations.updateTeamMember<{detail:string}>(id!,body);setMessage(result.detail);await reload();}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 return <section className="ct-card"><h2>Publishing team</h2><p className="ct-muted">Invite people to the areas they will write or publish in. These responsibilities do not grant private pharmacy or organization access.</p>{error&&<p className="ct-message" role="alert">{error}</p>}{message&&<p className="ct-message" role="status">{message}</p>}<form className="ct-form" style={{marginTop:24}} onSubmit={e=>{e.preventDefault();void run('invite',undefined,{email,assignments:grants});}}><label>Email address<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><GrantFields labels={labels} value={grants} onChange={setGrants}/><button className="ct-primary" disabled={busy||!Object.keys(grants).length}>Send invitation</button></form><h2 style={{marginTop:32}}>Invitations</h2>{invites?.results.length===0&&<p>No invitations yet.</p>}{invites?.results.map(i=><div className="ct-row" key={i.id}><div><strong>{i.email}</strong><p>{i.accepted_at?'Accepted':i.revoked_at?'Revoked':new Date(i.expires_at)<new Date()?'Expired':'Pending'} · Expires {new Date(i.expires_at).toLocaleDateString()}</p></div>{!i.accepted_at&&!i.revoked_at&&<div className="ct-actions"><button disabled={busy} onClick={()=>void run('resend',i.id)}>Resend</button><button disabled={busy} onClick={()=>void run('revoke',i.id)}>Revoke</button></div>}</div>)}<Pager page={page} next={!!invites?.next} onPage={setPage}/><h2>Active contributors</h2>{members?.results.length===0&&<p>No contributors have accepted yet.</p>}{members?.results.map(member=><details className="ct-details" key={member.id}><summary>{member.name||member.email}</summary><GrantFields labels={labels} value={member.assignments} onChange={value=>setMembers(old=>old?{...old,results:old.results.map(m=>m.id===member.id?{...m,assignments:value}:m)}:old)}/><button style={{marginTop:16}} disabled={busy} onClick={()=>void run('assign',member.id,{assignments:member.assignments})}>Save responsibilities</button><button disabled={busy} onClick={()=>{if(window.confirm(`Remove all publishing responsibilities for ${member.email}?`))void run('assign',member.id,{assignments:{}});}}>Remove access</button></details>)}<Pager page={memberPage} next={!!members?.next} onPage={setMemberPage}/></section>;
}

// Talent board / Job board areas are for moderating reports only, never for publishing.
const isPublication=(area:string)=>!area.startsWith('board:');

function ModerationPanel({labels}:{labels:Record<string,string>}){
 const [rows,setRows]=useState<{id:number;type:string;area:string;reason:string;body:string}[]>([]);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const load=useCallback(()=>contentOperations.reports<typeof rows>().then(setRows),[]);
 useEffect(()=>{load().catch(e=>setError(errorText(e)));},[load]);
 async function action(row:typeof rows[number],value:string){setBusy(true);setError('');try{await contentOperations.moderateReport(row.type,row.id,value);await load();}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 return <section className="ct-card"><h2>Community moderation</h2><p className="ct-muted">Reports in the areas you look after, including talent board posts and job board shifts. Hide takes the item off its public board; it is not deleted.</p>{error&&<p className="ct-message" role="alert">{error}</p>}{!rows.length&&!error&&<div className="ct-empty"><ShieldCheck size={32}/><h2>No open reports.</h2><p>New reports will appear here for review.</p></div>}{rows.map(row=><div className="ct-row" key={`${row.type}-${row.id}`}><div><span className="ct-status">{labels[row.area]||row.area}</span><p>{row.body}</p><p><strong>Reported reason:</strong> {row.reason}</p></div><div className="ct-actions"><button disabled={busy} onClick={()=>void action(row,'resolve')}>Resolve</button><button disabled={busy} onClick={()=>void action(row,'hide')}>Hide and resolve</button></div></div>)}</section>;
}

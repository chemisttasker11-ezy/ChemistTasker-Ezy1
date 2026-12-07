'use client';

import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {useSession} from '@/shared/session-provider';
import {loginHref,rememberDestination,logoutSession} from '@/shared/browser-session';
import {contentOperations} from '@/lib/browser-api';

type InviteError = {kind:'unavailable'} | {kind:'other'; message:string};

export default function AcceptInvite({token}:{token:string}){
 const {user,status,reload}=useSession();
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<InviteError|null>(null);
 const [done,setDone]=useState(false);
 const supportLink=useRef<HTMLAnchorElement>(null);

 useEffect(()=>{
  if(error?.kind==='unavailable') supportLink.current?.focus();
 },[error]);

 const returnPath=`/content/invite/${encodeURIComponent(token)}`;

 async function accept(){
  setBusy(true);
  setError(null);
  try {
   await contentOperations.acceptInvitation(token);
   await reload();
   setDone(true);
  } catch(e) {
   setError(e instanceof Error && 'status' in e && e.status===404
    ? {kind:'unavailable'}
    : {kind:'other',message:(e as Error).message});
  } finally {
   setBusy(false);
  }
 }

 return (
  <main id="hub-main" tabIndex={-1} className="ct-card ct-invite">
   <p className="ct-eyebrow">ChemistTasker publishing</p>
   <h1>{done?'Welcome to the publishing team.'
    :error?.kind==='unavailable'?'This invitation is no longer available.'
    :'Your perspective belongs here.'}</h1>
   {done?<>
    <p>Your responsibilities are ready in the publishing workspace.</p>
    <Link className="ct-button ct-primary" href="/content">Open publishing workspace</Link>
   </>:error?.kind==='unavailable'?<>
    <p role="alert" className="ct-message">Ask the person who invited you for a new link.</p>
    <a ref={supportLink} className="ct-button ct-primary" href="/contact" referrerPolicy="no-referrer" rel="noreferrer">Contact support</a>
   </>:<>
    <p>Accept using the verified account for the email address that received this invitation. Invitations expire after seven days.</p>
    {status==='loading'?<p role="status">Checking your account…</p>:status==='unavailable'?<button onClick={()=>void reload()}>Reconnect account</button>:user?<>
     <p>Signed in as <strong>{user.email}</strong>. Your existing account will receive the assigned publishing permissions.</p>
     <div className="ct-actions">
      <button className="ct-primary" disabled={busy} onClick={()=>void accept()}>{busy?'Accepting…':'Accept invitation'}</button>
      <button disabled={busy} onClick={async()=>{try{await logoutSession();}catch(e){setError({kind:'other',message:(e as Error).message});}}}>Use another account</button>
     </div>
    </>:<div className="ct-actions">
     <Link className="ct-button ct-primary" href={loginHref(returnPath)} onClick={()=>rememberDestination(returnPath)}>Log in to accept</Link>
     <Link className="ct-button" href="/register" onClick={()=>rememberDestination(returnPath)}>Create an account</Link>
    </div>}
    <p className="ct-muted">If you create an account, verify your email and return to this invitation.</p>
    {error?.message&&<p role="alert" className="ct-message">{error.message}</p>}
   </>}
  </main>
 );
}

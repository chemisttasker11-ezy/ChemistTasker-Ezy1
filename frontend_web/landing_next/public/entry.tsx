'use client';
import dynamic from 'next/dynamic';
import {useEffect,useState} from 'react';
import {useSession} from '@/shared/session-provider';
import {returnDestination,finishDestination,rememberDestination} from '@/shared/browser-session';
const Runtime=dynamic(()=>import('./runtime'),{ssr:false,loading:()=> <div className="public-loading" role="status">Loading…</div>});
export default function PublicEntry({page}:{page:string}) {
  const session = useSession();
  const [continueSignup, setContinueSignup] = useState(false);
  useEffect(() => {
    if (page !== 'register') return;
    rememberDestination(new URLSearchParams(window.location.search).get('next'));
    if (session.user) finishDestination(returnDestination() || '/dashboard');
  }, [page, session.user]);

  if (page === 'register') {
    if (session.user) return <p role="status">Opening your workspace…</p>;
    if (session.status === 'loading') return <p role="status">Checking your account…</p>;
    if (session.status === 'unavailable' && !continueSignup) {
      return (
        <div className="container public-loading">
          <p role="status">{"We couldn't check your account."}</p>
          <button className="button secondary" type="button" onClick={() => void session.reload()}>Try again</button>{' '}
          <a className="text-link" href="#sign-up" onClick={() => setContinueSignup(true)}>Continue to sign up</a>
        </div>
      );
    }
  }
  return <div className="public-migrated" id={page === 'register' ? 'sign-up' : undefined}><Runtime page={page} continueSignup={continueSignup}/></div>;
}

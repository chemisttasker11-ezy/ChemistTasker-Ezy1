'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { authDomain } from '@chemisttasker/shared-core';
import { useSession } from '../../shared/session-provider';
import PublicContactFormSection from '../components/PublicContactFormSection';

function ContactContent() {
  const params = useSearchParams();
  const session = useSession();
  const request = params.get('request') === 'access' ? authDomain.accessRequestContext(params.get('path')) : null;
  if (session.status === 'loading') return <p role="status">Checking your account…</p>;
  return <>
    {session.status === 'unavailable' && <div role="alert">Your account could not be checked. Your draft is kept here. <button onClick={() => void session.reload()}>Retry</button></div>}
    <PublicContactFormSection
    key={`${session.user?.id ?? 'guest'}:${request?.path ?? ''}:${Boolean(request)}`}
    title={request ? 'Request access' : 'How can we help?'}
    subtitle={request ? 'Explain what you need to do. The team will review your request; your permissions do not change when you submit it.' : 'Send a message to the ChemistTasker team.'}
    source="web"
    authenticated={session.status === 'authenticated' || Boolean(session.user)}
    submissionDisabled={session.status === 'unavailable'}
    defaultName={[session.user?.first_name, session.user?.last_name].filter(Boolean).join(' ') || session.user?.email || ''}
    defaultEmail={session.user?.email || ''}
    defaultSubject={request?.subject}
    defaultMessage={request?.message}
    submitLabel={request ? 'Submit access request' : undefined}
    successMessage={request ? 'Your access request has been submitted for review. Your permissions have not changed.' : undefined}
    pageUrl={request && typeof window !== 'undefined' ? `${window.location.origin}/contact` : undefined}
  /></>;
}

export default function Contact() {
  return <Suspense fallback={<p role="status">Opening contact form…</p>}><ContactContent /></Suspense>;
}

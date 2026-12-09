'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { LayoutDashboard } from 'lucide-react';
import { authDomain } from '@chemisttasker/shared-core';
import { useSession } from '@/shared/session-provider';
import { loginHref } from '@/shared/browser-session';
import { resolveUserHomePath } from '@/migrated/utils/dashboardPath';
import styles from './dashboard-gate.module.css';

export default function DashboardGate() {
  const { user, status, reload } = useSession();
  const retryInFlight = useRef(false);
  const [retry, setRetry] = useState<'idle' | 'checking' | 'finished'>('idle');
  const homePath = status === 'authenticated' && user ? resolveUserHomePath(user) : null;

  useEffect(() => {
    if (status === 'anonymous') window.location.replace(loginHref('/dashboard'));
    else if (homePath && homePath !== '/dashboard') window.location.replace(homePath);
  }, [status, homePath]);

  async function retryDashboard() {
    if (retryInFlight.current) return;
    retryInFlight.current = true;
    setRetry('checking');
    try {
      await reload();
    } finally {
      retryInFlight.current = false;
      setRetry('finished');
    }
  }

  return (
    <main className={styles.shell}>
      <section className={styles.panel} aria-labelledby="dashboard-title">
        <span className={`icon-box purple ${styles.icon}`} aria-hidden="true"><LayoutDashboard size={23} /></span>
        {status === 'unavailable' ? (
          <>
            <h1 id="dashboard-title">We couldn’t open your dashboard</h1>
            <p>We couldn’t check your workspace. Try again shortly.</p>
            <div className={styles.actions}>
              <button type="button" className="button primary" aria-disabled={retry === 'checking'}
                onClick={() => void retryDashboard()}>Retry dashboard</button>
              <Link className="text-link" href="/">Back to ChemistTasker</Link>
            </div>
            <p role="status" className={styles.feedback}>
              {retry === 'checking' ? 'Checking your dashboard…'
                : retry === 'finished' ? 'The dashboard still can’t open.' : ''}
            </p>
          </>
        ) : homePath === '/dashboard' ? (
          <>
            <h1 id="dashboard-title">No dashboard has been assigned</h1>
            <p>Your account has no workspace yet. Contact support so we can check your account.</p>
            <div className={styles.actions}>
              <Link className="button primary" href={authDomain.accessRequestHref('/dashboard')}>Contact support</Link>
            </div>
            <p className={styles.feedback}>Your permissions stay the same until an authorised person changes them.</p>
          </>
        ) : (
          <>
            <h1 id="dashboard-title">Opening your dashboard</h1>
            <p role="status">{status === 'anonymous' ? 'Taking you to sign-in…' : 'Finding your workspace…'}</p>
          </>
        )}
      </section>
    </main>
  );
}

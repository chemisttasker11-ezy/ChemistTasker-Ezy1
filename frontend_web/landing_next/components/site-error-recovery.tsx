'use client';

import { useEffect, useRef } from 'react';
import { ArrowUpRight, CircleAlert, RefreshCw } from 'lucide-react';
import styles from './site-error-recovery.module.css';

export default function SiteErrorRecovery({ withinPublicLayout = false }: { withinPublicLayout?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const Container = withinPublicLayout ? 'section' : 'main';

  useEffect(() => {
    // Focus the replacement content, not a retry that could be triggered by a held key.
    heading.current?.focus();
  }, []);

  return (
    <Container className={styles.shell} aria-labelledby="site-error-title">
      <div className={styles.panel}>
        {!withinPublicLayout && (
          <img className={styles.wordmark} src="/assets/calculator-wordmark.png"
            width={620} height={257} alt="ChemistTasker" />
        )}
        <span className={styles.emblem} aria-hidden="true"><CircleAlert size={22} /></span>
        <h1 id="site-error-title" ref={heading} tabIndex={-1} className={styles.title}>
          Page didn’t load
        </h1>
        <p className={styles.detail}>
          You can try again or return home.
        </p>
        <div className={styles.actions}>
          {/* Retry the document and its data, rather than using a cached failed render. */}
          <button type="button" className={styles.primary} onClick={() => window.location.reload()}>
            <RefreshCw size={18} aria-hidden="true" /> Try again
          </button>
          <a className={styles.secondary} href="/">
            Back to home <ArrowUpRight size={17} aria-hidden="true" />
          </a>
        </div>
      </div>
    </Container>
  );
}

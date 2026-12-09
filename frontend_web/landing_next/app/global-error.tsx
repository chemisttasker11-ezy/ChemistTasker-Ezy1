'use client';

import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/outfit/600.css';
import SiteErrorRecovery from '@/components/site-error-recovery';
import styles from '@/components/site-error-recovery.module.css';

export default function GlobalError() {
  // The root layout, brand styles and providers may not have rendered.
  return (
    <html lang="en-AU">
      <body className={styles.document}>
        <title>Page unavailable | ChemistTasker</title>
        <SiteErrorRecovery />
      </body>
    </html>
  );
}

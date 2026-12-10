'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function ErrorPage() {
  const onDirectory = usePathname() === '/hubs';
  return (
    <main className="ct-card ct-invite ct-hub-error">
      <h1>The community is temporarily unavailable.</h1>
      <p>Try this page again, or {onDirectory ? 'return to ChemistTasker' : 'browse other communities'}.</p>
      <div className="ct-actions">
        {/* A server read needs a fresh page request; resetting the client boundary can reuse the failed result. */}
        <button className="ct-primary" type="button" onClick={() => window.location.reload()}>Try again</button>
        <Link className="ct-button" href={onDirectory ? '/' : '/hubs'}>
          {onDirectory ? 'Back to ChemistTasker' : 'Browse all communities'}
        </Link>
      </div>
    </main>
  );
}

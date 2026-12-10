import { useEffect } from 'react';
import { router } from '../manager-roster-route/navigation';
export * from '../manager-roster-route/navigation';

// Expo Redirect supplies the pathname under test. The seam retains only its
// fixture selector and text scale so the destination can exercise retry.
export function Redirect({ href }) {
  useEffect(() => {
    const destination = new URL(href, location.origin);
    const profile = new URLSearchParams(location.search);
    for (const name of ['scenario','scale']) {
      if (profile.has(name)) destination.searchParams.set(name, profile.get(name));
    }
    router.replace(destination.pathname + destination.search);
  }, [href]);
  return null;
}

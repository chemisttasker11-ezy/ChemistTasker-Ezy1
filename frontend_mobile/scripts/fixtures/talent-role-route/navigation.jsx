import { useEffect } from 'react';
import { router } from '../manager-roster-route/navigation';
export * from '../manager-roster-route/navigation';

export function Redirect({ href }) {
  useEffect(() => { router.replace(href); }, [href]);
  return null;
}

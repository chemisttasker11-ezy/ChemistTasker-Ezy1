import { useEffect } from 'react';
import { router } from '../manager-roster-route/navigation.jsx';
export * from '../manager-roster-route/navigation.jsx';
router.setOptions = () => {};
export function Redirect({ href }) {
  useEffect(() => { router.replace(href); }, [href]);
  return null;
}

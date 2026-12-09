import {useEffect} from 'react';
import {useRouter} from '../manager-roster-route/navigation.jsx';
export * from '../manager-roster-route/navigation.jsx';

// Emulate navigator replacement; pass the actual shipping route's href through.
export function Redirect({href}){
  const router=useRouter();
  useEffect(()=>router.replace(href),[href,router]);
  return null;
}

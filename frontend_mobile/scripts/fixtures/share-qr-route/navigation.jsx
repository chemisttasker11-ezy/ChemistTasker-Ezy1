import { useEffect, useSyncExternalStore } from 'react';
const listeners=new Set();
const url=()=>location.pathname+location.search;
const subscribe=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
window.addEventListener('popstate',()=>listeners.forEach(fn=>fn()));
window.fixtureRoutes=[];
function open(destination,method) {
  const next=typeof destination==='string'?destination:destination.pathname+(destination.params?'?'+new URLSearchParams(destination.params):'');
  const target=new URL(next,location.origin);
  if(target.origin!==location.origin)throw Error('Fixture cannot leave the origin.');
  window.fixtureRoutes.push(target.pathname+target.search);
  if(target.pathname==='/pharmacist/talent-board') {
    history[method]({},'',target.pathname+target.search);
    listeners.forEach(fn=>fn());
  }
}
export const router={push:path=>open(path,'pushState'),replace:path=>open(path,'replaceState'),
  canGoBack:()=>false,back:()=>{throw Error('Direct entry has no back stack');},setParams:()=>{}};
export const useRouter=()=>router;
export const usePathname=()=>useSyncExternalStore(subscribe,url).split('?')[0];
export const useLocalSearchParams=()=>Object.fromEntries(new URL(useSyncExternalStore(subscribe,url),location.origin).searchParams);
export const useSegments=()=>usePathname().split('/').filter(Boolean);
export const useNavigation=()=>router;
export const useIsFocused=()=>true;
export { useFocusEffect } from '../post-shift-route/platform';
const Screen=()=>null;
export const Stack={Screen};export const Tabs={Screen};
export function Redirect({href}) {useEffect(()=>router.replace(href),[href]);return null;}

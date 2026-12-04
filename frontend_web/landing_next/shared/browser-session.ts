import {browserCsrfToken,browserLogoutQueue,browserRefreshSession,browserSessionIsSignedOut,isSessionRejection,LOGOUT_QUEUED_MESSAGE,markBrowserSessionSignedOut,postingPurchaseStorageScope,validatePostingPurchaseRecovery} from '@chemisttasker/shared-core';

// Shared by the public Next.js site and the Vite dashboard. No tokens in storage.
export type SessionUser={id:number;email:string;first_name?:string;last_name?:string;role:string;admin_assignments?:{id?:number|null;pharmacy_id?:number|null;admin_level?:string|null}[];content_capabilities?:{administrator:boolean;areas:Record<string,string>}};
export const SESSION_EVENT='ct:session-changed';
const EVENT_KEY='ct:session-event';
const EXPIRING_EVENT = 'ct:session-expiring';
const EXPIRED_DESTINATION_KEY = 'ct:session-ended-at';
const EXPIRY_DRAFT_KEY = 'ct:expired-form';
const EXPIRY_DRAFT_LIFETIME = 30 * 60 * 1000;
const EXPIRY_PURCHASE_KEY = 'ct:expired-posting-purchase';
const PURCHASE_SCOPE_PREFIX = 'posting.purchase:v1:';
const MAX_EXPIRY_DRAFT_CHARS = 32_768;
type ExpiringSession = { owner: string; destination: string };
type ExpiryDraft = ExpiringSession & { expiresAt: number; payload: unknown };
let sessionGeneration=0;
let claimedUser:string|undefined;
if(typeof window!=='undefined'&&typeof window.addEventListener==='function')window.addEventListener('storage',(event:StorageEvent)=>{if(event.key===EVENT_KEY&&event.newValue)sessionGeneration++;});
export const getSessionGeneration=()=>sessionGeneration;
// Kept on sign-out: auth mode, theme/layout prefs, kiosk activation, return path, and browser-only data scoped by user id
// (each user reads only their own key). Server-backed caches and unscoped legacy copies are wiped.
const DEVICE_KEY=/^(ct_auth_storage|ct-theme-mode|toolpad-mode|mui-.*|ct-dashboard-sidebar-collapsed|ct:session-event|ct:pending-logout|ct:signed-out|ct:cookie-session-version|ct:return-to|ct:last-login-redirect|ctk_kiosk_.*|ct:shift-skill-preset:.*|active_shift_slot_seen_v2:.*|ct:(?:hub|comment)-draft:\d+:.+|saved_shift_ids:\d+|talent\.pitch\.create:v1:.+)$/;
const OWNER_KEY='ct:storage-owner';
const clearStore=(store:Storage, keepExpiryDraft=false, keep: ReadonlySet<string> = new Set())=>{
 for(const key of Object.keys(store))if(!DEVICE_KEY.test(key)&&!keep.has(key)&&!(keepExpiryDraft&&(key===EXPIRY_DRAFT_KEY||key===EXPIRED_DESTINATION_KEY)))store.removeItem(key);
};

function recoverablePurchaseKeys(store: Storage, owner: string): Set<string> {
 const keys = new Set<string>();
 for (const key of Object.keys(store)) {
  if (!key.startsWith(PURCHASE_SCOPE_PREFIX)) continue;
  try {
   const [environment, userId, pharmacyId, surface, platform] = JSON.parse(key.slice(PURCHASE_SCOPE_PREFIX.length));
   if (userId !== owner || typeof environment !== 'string' || platform !== 'web'
       || !['owner', 'organization', 'admin'].includes(surface)
       || postingPurchaseStorageScope({ environment, userId, pharmacyId, surface, platform }) !== key) continue;
   const raw = store.getItem(key);
   if (!raw || raw.length > 1024 * 1024) continue;
   const record = validatePostingPurchaseRecovery({ environment, userId, pharmacyId, surface, platform }, JSON.parse(raw));
   if (record.pending || record.purchaseId || record.draftWrite || record.savedDraft) keys.add(key);
  } catch { /* Invalid records never survive sign-out. */ }
 }
 return keys;
}

function retainedPurchaseKeys(store: Storage, owner: string): Set<string> {
 try {
  const record = JSON.parse(store.getItem(EXPIRY_PURCHASE_KEY) ?? 'null');
  const now = Date.now();
  if (record?.owner === owner && Number.isSafeInteger(record.expiresAt) && record.expiresAt > now
      && record.expiresAt <= now + EXPIRY_DRAFT_LIFETIME) return recoverablePurchaseKeys(store, owner);
 } catch { /* Missing or invalid expiry state cannot retain commands. */ }
 return new Set();
}

function readExpiryDraft(): ExpiryDraft | undefined {
 try {
  const raw = sessionStorage.getItem(EXPIRY_DRAFT_KEY);
  if (!raw) return;
  const draft = raw.length <= MAX_EXPIRY_DRAFT_CHARS ? JSON.parse(raw) as ExpiryDraft | null : null;
  const now = Date.now();
  if (draft && typeof draft.owner === 'string' && typeof draft.destination === 'string'
      && safeNext(draft.destination) === draft.destination && Number.isFinite(draft.expiresAt)
      && draft.expiresAt > now && draft.expiresAt <= now + EXPIRY_DRAFT_LIFETIME) return draft;
 } catch { /* Invalid JSON or unavailable storage. */ }
 try { sessionStorage.removeItem(EXPIRY_DRAFT_KEY); } catch { /* Storage may be disabled. */ }
}

export function saveFormOnSessionExpiry(owner: string, capture: () => unknown) {
 const onExpiry = (event: Event) => {
  const scope = (event as CustomEvent<ExpiringSession>).detail;
  if (!scope || scope.owner !== owner || claimedUser !== owner || safeNext(scope.destination) !== scope.destination) return;
  try {
   if (sessionStorage.getItem(OWNER_KEY) !== owner) return;
   const payload = capture();
   if (payload === undefined) return;
   const encoded = JSON.stringify({ ...scope, expiresAt: Date.now() + EXPIRY_DRAFT_LIFETIME, payload });
   if (encoded.length <= MAX_EXPIRY_DRAFT_CHARS) sessionStorage.setItem(EXPIRY_DRAFT_KEY, encoded);
   else sessionStorage.removeItem(EXPIRY_DRAFT_KEY);
  } catch { /* Storage failures must not stop the sign-in redirect. */ }
 };
 window.addEventListener(EXPIRING_EVENT, onExpiry);
 return () => window.removeEventListener(EXPIRING_EVENT, onExpiry);
}

/** Identity of the exact validated account-bound recovery envelope. */
export function sessionExpiryFormIdentity(owner: string): string | undefined {
 const draft = readExpiryDraft();
 const { pathname, search, hash } = window.location;
 if (claimedUser !== owner || draft?.owner !== owner || draft.destination !== pathname + search + hash) return;
 try {
  if (sessionStorage.getItem(OWNER_KEY) === owner) return JSON.stringify(draft);
 } catch { /* Storage unavailable. */ }
}
export function takeSessionExpiryForm<T>(owner: string, consume = true, expectedIdentity?: string): T | undefined {
 const draft = readExpiryDraft();
 const { pathname, search, hash } = window.location;
 if (claimedUser !== owner || draft?.owner !== owner || draft.destination !== pathname + search + hash) return;
 try {
  if (sessionStorage.getItem(OWNER_KEY) !== owner) return;
  if (expectedIdentity !== undefined && JSON.stringify(draft) !== expectedIdentity) return;
  if (consume) sessionStorage.removeItem(EXPIRY_DRAFT_KEY);
  return draft.payload as T;
 } catch { /* Storage may be disabled. */ }
}
/** Removes every other key (route state, shift markers, page caches) from both storages of this tab. */
export function clearUserBrowserStorage(keepExpiryDraft=false, expiredOwner?: string) {
 try {
  const keep = expiredOwner && localStorage.getItem(OWNER_KEY) === expiredOwner
    ? recoverablePurchaseKeys(localStorage, expiredOwner) : new Set<string>();
  if (keep.size) {
   localStorage.setItem(EXPIRY_PURCHASE_KEY, JSON.stringify({ owner: expiredOwner, expiresAt: Date.now() + EXPIRY_DRAFT_LIFETIME }));
   keep.add(EXPIRY_PURCHASE_KEY);
  }
  clearStore(localStorage, false, keep);
 } catch { try { clearStore(localStorage); } catch { /* Storage unavailable. */ } }
 try { clearStore(sessionStorage, keepExpiryDraft); } catch { /* Storage unavailable. */ }
}
/** Call before rendering a signed-in user: a storage owned by another account, or by no proven account, is wiped. */
export function claimUserBrowserStorage(userId:unknown) {
 if(userId==null)return;
 const id=String(userId);
 if(claimedUser!==undefined&&claimedUser!==id)sessionGeneration++;
 claimedUser=id;
 try{
  const keepExpiryDraft = readExpiryDraft()?.owner === id;
  if (!keepExpiryDraft) sessionStorage.removeItem(EXPIRY_DRAFT_KEY);
  for(const store of [localStorage,sessionStorage]){
   if(store.getItem(OWNER_KEY)!==id){
    clearStore(store,store===sessionStorage&&keepExpiryDraft,store===localStorage ? retainedPurchaseKeys(store,id) : undefined);
   }
   if (store === localStorage) store.removeItem(EXPIRY_PURCHASE_KEY);
   store.setItem(OWNER_KEY,id);
  }
 }catch{}
}
export function announceSession(action:'login'|'logout', expired=false, expiredOwner?: string) {
 sessionGeneration++;
 if(action==='logout'){claimedUser=undefined;clearUserBrowserStorage(expired, expired ? expiredOwner : undefined);}
 window.dispatchEvent(new CustomEvent(SESSION_EVENT,{detail:action}));
 try{localStorage.setItem(EVENT_KEY,JSON.stringify({action,expired,at:Date.now()}));}catch{}
}
export function watchSession(listener:(action:string,remote:boolean)=>void) {
 const local=(event:Event)=>listener((event as CustomEvent).detail,false);
 // Another tab signed out: drop this tab's sessionStorage too (localStorage was cleared there).
 const remote=(event:StorageEvent)=>{if(event.key===EVENT_KEY&&event.newValue){try{const {action,expired}=JSON.parse(event.newValue);if(action==='logout'){try{clearStore(sessionStorage,expired===true);}catch{}}listener(action,true);}catch{}}};
 window.addEventListener(SESSION_EVENT,local);window.addEventListener('storage',remote);
 return ()=>{window.removeEventListener(SESSION_EVENT,local);window.removeEventListener('storage',remote);};
}
export function safeNext(value:unknown):string|null {
 if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||/[\\\x00-\x1f]/.test(value))return null;
 try{const u=new URL(value,'https://chemisttasker.invalid');if(u.origin!=='https://chemisttasker.invalid')return null;
 const path=decodeURIComponent(u.pathname);
 if(/[\\\x00-\x1f]/.test(path)||path.startsWith('//')||/\/(?:logout|sign-out|login|sign-in|register|otp-verify|verify-otp|mobile-verify|reset-password|forgot-password)(?:\/|$)/i.test(path))return null;
 if(/^\/(kiosk-link|attendance-pin)\/?$/.test(u.pathname))return u.pathname+u.search+u.hash;
 if(!/^\/(dashboard|onboarding|setup|kiosk|hubs|blog|news|content|calculator|shifts|talent|marketplace|learning|how-it-works|membership|referee|organization)(\/|$)/.test(u.pathname))return null;
 return u.pathname+u.search+u.hash;}catch{return null;}
}
export function rememberDestination(value:unknown){const path=safeNext(value);try{if(path)sessionStorage.setItem('ct:return-to',path);}catch{}return path;}
export function returnDestination(){
 const next=safeNext(new URLSearchParams(window.location.search).get('next'));
 if(next)return next;
 try{return safeNext(sessionStorage.getItem('ct:return-to'));}catch{return null;}
}
function clearReturnDestination(){try{sessionStorage.removeItem('ct:return-to');sessionStorage.removeItem(EXPIRED_DESTINATION_KEY);}catch{}}
export function finishDestination(path:string,navigate:(path:string)=>void=path=>window.location.assign(path)){clearReturnDestination();navigate(path);}
export function loginHref(path:string){
 const next=safeNext(path);
 if(!next)return '/login';
 let expired=false;
 try{expired=sessionStorage.getItem(EXPIRED_DESTINATION_KEY)===next;}catch{}
 return `/login?next=${encodeURIComponent(next)}${expired?'&sessionEnded=1':''}`;
}
export function expireBrowserSession(refreshError?:unknown) {
 if(typeof window==='undefined'||browserSessionIsSignedOut()||(refreshError!==undefined&&!isSessionRejection(refreshError)))return;
 let owner = claimedUser;
 try { owner ??= localStorage.getItem(OWNER_KEY) ?? undefined; } catch { /* Storage may be disabled. */ }
 if (!owner) return;
 const { pathname, search, hash } = window.location;
 const path=rememberDestination(pathname+search+hash);
 if (path) {
  // The protected route can redirect while auth listeners clear the current user.
  try { sessionStorage.setItem(EXPIRED_DESTINATION_KEY, path); } catch {}
  window.dispatchEvent(new CustomEvent<ExpiringSession>(EXPIRING_EVENT, { detail: { owner, destination: path } }));
 } else clearReturnDestination();
 markBrowserSessionSignedOut();
 announceSession('logout',true,owner);
 const login=new URL(loginHref(path||''),window.location.origin);
 login.searchParams.set('sessionEnded','1');
 window.location.replace(login.pathname+login.search);
}
export const fetchWithBrowserSession:typeof fetch=(input,init)=>fetch(input,browserSessionIsSignedOut()?{...init,credentials:'omit'}:init);
export function bearerBelongsToDifferentUser(bearerUserId:unknown,cookieUserId:unknown){return bearerUserId!=null&&cookieUserId!=null&&String(bearerUserId)!==String(cookieUserId);}

async function decode<T>(response:Response):Promise<T>{
 if(response.status===204)return undefined as T;
 const data=await response.json().catch(()=>({detail:'Unexpected service response.'}));
 if(!response.ok)throw Object.assign(new Error(typeof data.detail==='string'?data.detail:Object.entries(data).map(([key,v])=>`${key}: ${Array.isArray(v)?v.join(' '):JSON.stringify(v)}`).join(' ')||'Request failed.'),{status:response.status});
 return data;
}
export const csrfToken=(root='/api/v1')=>browserCsrfToken({baseUrl:root});
let signingOut:Promise<void>|undefined;
type BrowserRefresh={access:string;refresh?:string};
let pending:Promise<BrowserRefresh>|undefined;
export function refreshBrowserSession(root='/api/v1') {
 if(pending)return pending;
 const generation=getSessionGeneration();
 pending=browserRefreshSession({baseUrl:root}).then(result=>{
  if(generation!==getSessionGeneration())throw new Error('Session changed during request.');
  return result;
 }).finally(()=>{pending=undefined;});
 return pending;
}
export async function browserRequest<T>(url:string,method='GET',body?:unknown,retry=true):Promise<T>{
 const headers:Record<string,string>={'X-Client-Platform':'web'};const multipart=body instanceof FormData;
 if(!['GET','HEAD'].includes(method))headers['X-CSRFToken']=await csrfToken();
 if(!multipart)headers['Content-Type']='application/json';
 const response=await fetchWithBrowserSession(url,{method,headers,credentials:'include',cache:'no-store',body:body===undefined?undefined:multipart?body:JSON.stringify(body)});
 if(response.status===401&&retry&&!url.includes('/login/')&&!url.includes('/token/refresh/')){
  try{await refreshBrowserSession();}catch(error){if((error as {status?:number}).status!==401)throw error;return decode<T>(response);}
  return browserRequest<T>(url,method,body,false);
 }
 return decode<T>(response);
}
export function logoutSession(root='/api/v1'):Promise<void> {
 if(signingOut)return signingOut;
 const revocation=browserLogoutQueue.signOut(root);
 clearReturnDestination();
 announceSession('logout');
 signingOut=revocation.catch(()=>false).then(revoked=>{if(!revoked)window.alert(LOGOUT_QUEUED_MESSAGE);}).finally(()=>{signingOut=undefined;});
 return signingOut;
}

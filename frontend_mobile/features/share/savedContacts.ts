import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { getMagicMembershipInfo, deleteSavedProfessionalContact, listSavedProfessionalContacts, saveProfessionalContact, type SavedProfessionalContact } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '../../utils/authSession';
import type { ShareCode } from './shareCode';
import { parseChemistTaskerShareCode } from './shareCode';

import { publicContactKey as key, secureKey, serializeContactStorage } from './privateInviteStorage';

export type SavedContact = ShareCode & { savedAt: string; synced?: boolean; expiresAt?: string };
const isLiveInvite=(row:SavedContact)=>row.kind==='pharmacy-invitation'&&typeof row.expiresAt==='string'&&Date.parse(row.expiresAt)>Date.now();
const guard=(generation:number)=>{if(generation!==getSessionGeneration())throw new Error('Session changed during contact storage');};

async function inviteExpiry(token:string):Promise<string>{
 const result=await getMagicMembershipInfo(token) as {expires_at?:unknown};
 if(typeof result?.expires_at!=='string'||!(Date.parse(result.expires_at)>Date.now()))throw new Error('This invitation has no valid future expiry. Open it directly while online.');
 return result.expires_at;
}

function parseRows(raw:string|null):SavedContact[]{
 if(!raw)return [];
 try{
  const values=JSON.parse(raw);
  if(!Array.isArray(values))return [];
  return values.flatMap((row:any)=>{
   const parsed=typeof row?.url==='string'?parseChemistTaskerShareCode(row.url):null;
   return parsed?[{...parsed,savedAt:typeof row.savedAt==='string'?row.savedAt:'',synced:row.synced===true,expiresAt:typeof row.expiresAt==='string'?row.expiresAt:undefined}]:[];
  }).slice(0,100);
 }catch{return [];}
}
function fromRemote(contact:SavedProfessionalContact):SavedContact|null{
 const url=contact.kind==='WORKER_LISTING'
  ? 'https://chemisttasker.com.au/talent/public-board?reference_code='+encodeURIComponent(contact.reference)
  : 'https://chemisttasker.com.au/organization/'+encodeURIComponent(contact.reference);
 const parsed=parseChemistTaskerShareCode(url);
 if(!parsed||parsed.kind==='pharmacy-invitation')return null;
 return {...parsed,savedAt:contact.saved_at,synced:true};
}
function cloudIdentity(code:ShareCode):Pick<SavedProfessionalContact,'kind'|'reference'>|null{
 if(code.kind==='worker-public-listing')return {kind:'WORKER_LISTING',reference:code.referenceCode};
 if(code.kind==='organization')return {kind:'ORGANIZATION',reference:code.slug};
 return null;
}

/** Public cards sync through an authenticated user-only API; bearer invite tokens never leave OS SecureStore. */
export async function listSavedContacts(accountId:number|string):Promise<SavedContact[]>{
 const generation=getSessionGeneration();
 const [plain,protectedData,cloud]=await Promise.all([
  AsyncStorage.getItem(key(accountId)),
  SecureStore.getItemAsync(secureKey(accountId)),
  listSavedProfessionalContacts().catch(()=>null),
 ]);
 guard(generation);
 const saved=parseRows(plain);
 const invitations=saved.filter(row=>row.kind==='pharmacy-invitation');
 const publicLocal=saved.filter(row=>row.kind!=='pharmacy-invitation');
 const stored=parseRows(protectedData).filter(row=>row.kind==='pharmacy-invitation');
 const verified:SavedContact[]=[];
 // Revalidate legacy links without an expiry. Do not invent an expiry or keep
 // unverified bearer links available offline.
 for(const row of [...invitations,...stored]){
  if(row.kind!=='pharmacy-invitation')continue;
  if(row.expiresAt){if(isLiveInvite(row))verified.push(row);continue;}
  try{const expiresAt=await inviteExpiry(row.token);verified.push({...row,expiresAt});}catch{/* fail closed */}
 }
 guard(generation);
 const protectedContacts=[...new Map(verified.map(row=>[row.url,row])).values()].slice(-5);
 if(invitations.length||stored.some(row=>!isLiveInvite(row))||stored.length!==protectedContacts.length){
  await serializeContactStorage(async()=>{
   guard(generation);
   await SecureStore.setItemAsync(secureKey(accountId),JSON.stringify(protectedContacts));
   guard(generation);
   if(invitations.length)await AsyncStorage.setItem(key(accountId),JSON.stringify(publicLocal));
  });
 }
 guard(generation);
 const merged=new Map<string,SavedContact>();
 // When online, the account API is authoritative for previously synced bookmarks,
 // so deleting one on another device does not resurrect its stale local copy.
 for(const row of publicLocal)if(!Array.isArray(cloud)||!row.synced)merged.set(row.url,row);
 if(Array.isArray(cloud)){
  for(const row of cloud){
   const item=fromRemote(row);
   if(item)merged.set(item.url,item);
  }
 }
 return [...protectedContacts,...merged.values()].slice(0,100);
}

export async function saveContact(accountId:number|string,contact:ShareCode):Promise<SavedContact[]>{
 const generation=getSessionGeneration();
 const identity=cloudIdentity(contact);
 const expiresAt=contact.kind==='pharmacy-invitation'?await inviteExpiry(contact.token):undefined;
 guard(generation);
 // A failed network sync never prevents keeping a local draft.
 let synced=false;
 if(identity){
  try{await saveProfessionalContact(identity);synced=true;}
  catch{synced=false;}
 }
 if(generation!==getSessionGeneration())throw new Error('Session changed during contact sync');
 const existing=await listSavedContacts(accountId);
 if(generation!==getSessionGeneration())throw new Error('Session changed during contact sync');
 const next:SavedContact={...contact,savedAt:new Date().toISOString(),synced,expiresAt};
 await serializeContactStorage(async()=>{
 guard(generation);
 if(contact.kind==='pharmacy-invitation'){
  const protectedContacts=[next,...existing.filter(row=>row.kind==='pharmacy-invitation'&&row.url!==contact.url)].slice(0,5);
  await SecureStore.setItemAsync(secureKey(accountId),JSON.stringify(protectedContacts));
 }else{
  const publicContacts=[next,...existing.filter(row=>row.kind!=='pharmacy-invitation'&&row.url!==contact.url)].slice(0,100);
  await AsyncStorage.setItem(key(accountId),JSON.stringify(publicContacts));
 }
 });
 if(generation!==getSessionGeneration())throw new Error('Session changed during contact sync');
 return listSavedContacts(accountId);
}

export async function removeContact(accountId:number|string,url:string):Promise<SavedContact[]>{
 const generation=getSessionGeneration();
 const parsed=parseChemistTaskerShareCode(url);
 if(!parsed)throw new Error('Invalid saved contact.');
 const identity=cloudIdentity(parsed);
 if(identity){
  // Do not falsely report deletion when this contact still exists on another device.
  const remote=await listSavedProfessionalContacts();
  if(generation!==getSessionGeneration())throw new Error('Session changed during contact removal');
  const match=remote.find(row=>row.kind===identity.kind&&row.reference===identity.reference);
  if(match)await deleteSavedProfessionalContact(match.id);
 }
 if(generation!==getSessionGeneration())throw new Error('Session changed during contact removal');
 const next=(await listSavedContacts(accountId)).filter(row=>row.url!==url);
 if(generation!==getSessionGeneration())throw new Error('Session changed during contact removal');
 await serializeContactStorage(async()=>{
  guard(generation);
  await AsyncStorage.setItem(key(accountId),JSON.stringify(next.filter(row=>row.kind!=='pharmacy-invitation')));
  guard(generation);
  await SecureStore.setItemAsync(secureKey(accountId),JSON.stringify(next.filter(row=>isLiveInvite(row)).slice(0,5)));
 });
 return next;
}

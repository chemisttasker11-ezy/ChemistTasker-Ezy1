import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { parseChemistTaskerShareCode } from './shareCode';

export const publicContactKey=(accountId:number|string)=>'ct.mobile.qr.saved.v1.'+encodeURIComponent(String(accountId));
export const secureKey=(accountId:number|string)=>'ct.mobile.qr.invites.v1.'+String(accountId).replace(/[^A-Za-z0-9._-]/g,'_');
let pending:Promise<void>=Promise.resolve();

export function serializeContactStorage<T>(operation:()=>Promise<T>):Promise<T>{
 const result=pending.then(operation);
 pending=result.then(()=>undefined,()=>undefined);
 return result;
}

/** Ordered with all contact writes, including legacy plaintext migration. */
export function clearPrivateInvitations(accountId:number|string):Promise<void>{
 return serializeContactStorage(async()=>{
  try{
  const raw=await AsyncStorage.getItem(publicContactKey(accountId));
  if(raw){
   let publicRows:unknown[]=[];
   try{
    const rows=JSON.parse(raw);
    if(Array.isArray(rows)) publicRows=rows.filter(row=>{
     const code=typeof row?.url==='string'?parseChemistTaskerShareCode(row.url):null;
     return code!=null&&code.kind!=='pharmacy-invitation';
    });
   }catch{/* Malformed legacy cache is not safe to retain. */}
   await AsyncStorage.setItem(publicContactKey(accountId),JSON.stringify(publicRows));
  }
  }finally{
   try{await SecureStore.deleteItemAsync(secureKey(accountId));}
   catch{await SecureStore.setItemAsync(secureKey(accountId),'[]');}
  }
 });
}

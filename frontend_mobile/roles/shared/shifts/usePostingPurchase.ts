import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { createPostingPurchaseRecoveryStore, createPostingPurchaseController, emptyPostingPurchaseView, getApiConfig,
  parsePostingPurchaseReturn, postingPurchases, privatePostingDrafts, type PitchIntentLock, type PostingPurchaseController,
  type PostingPurchaseScope, type PostingPurchaseSurface, type PostingPurchaseView, type PrivatePostingDraft } from '@chemisttasker/shared-core';
import { idempotencyKey } from '@/features/parity/utils';

const locks=new Map<string,Promise<void>>();
const lock:PitchIntentLock=async(key,run)=>{
  const before=locks.get(key)??Promise.resolve();let release!:()=>void;
  const next=new Promise<void>(done=>{release=done;});locks.set(key,next);await before;
  try{return await run();}finally{release();if(locks.get(key)===next)locks.delete(key);}
};
const recoveryStore=(scope:PostingPurchaseScope)=>createPostingPurchaseRecoveryStore({scope,storage:AsyncStorage,lock});

/** Check the retained command under the same mobile lock. Never reconcile it from a pattern action. */
export function inspectMobilePostingPurchase(scope:PostingPurchaseScope) {
  const store=recoveryStore(scope);
  return lock(store.key,()=>store.load());
}

export function usePostingPurchase(options:{userId?:string|number;pharmacyId:number|'';surface:PostingPurchaseSurface|null;
  enabled:boolean;applicable:boolean;params:{posting_purchase_id?:unknown;pharmacy_id?:unknown;posting_checkout?:unknown};
  scopeKey:string;formSignature:string;onDraftSaved:(draft:PrivatePostingDraft)=>void;freshCopyDraftId?:string}) {
  const config=getApiConfig(),generation=config.getSessionGeneration?.();
  const locator=parsePostingPurchaseReturn(options.params),locatorKey=JSON.stringify(locator);
  const identity=JSON.stringify([config.baseURL,options.userId,options.pharmacyId,options.surface,options.scopeKey,generation,options.enabled,locatorKey,options.freshCopyDraftId]);
  const live=useRef({...options,identity,locator});live.current={...options,identity,locator};
  const controller=useMemo(()=>{
    if(!options.enabled||options.userId==null||!options.pharmacyId||!options.surface)return null;
    const scope={environment:config.baseURL,userId:options.userId,pharmacyId:options.pharmacyId,surface:options.surface,platform:'mobile' as const};
    return createPostingPurchaseController({scope,api:postingPurchases,store:recoveryStore(scope),drafts:privatePostingDrafts,
      freshCopyDraftId:options.freshCopyDraftId,
      newKey:idempotencyKey,isCurrent:()=>live.current.identity===identity&&getApiConfig().getSessionGeneration?.()===generation,
      isApplicable:()=>live.current.applicable,getReturn:()=>live.current.locator,getFormSignature:()=>live.current.formSignature,
      onDraftSaved:row=>live.current.onDraftSaved(row),openCheckout:url=>Linking.openURL(url)});
  },[identity]);
  const [snapshot,setSnapshot]=useState<{controller:PostingPurchaseController|null;view:PostingPurchaseView}>(()=>({controller:null,view:emptyPostingPurchaseView()}));
  useEffect(()=>controller?.subscribe(view=>setSnapshot({controller,view})),[controller]);
  useFocusEffect(useCallback(()=>{
    if(!controller)return;
    const activate=()=>{if(AppState.currentState==='active'||AppState.currentState==null)void controller.activate();};
    const subscription=AppState.addEventListener('change',next=>next==='active'?activate():controller.deactivate());
    activate();return()=>{controller.deactivate();subscription.remove();};
  },[controller]));
  useEffect(()=>{if(controller)void controller.refresh();},[controller,options.applicable]);
  return {controller,view:snapshot.controller===controller?snapshot.view:emptyPostingPurchaseView(),locator,
    visible:options.enabled&&(options.applicable||locator.kind!=='none'||(snapshot.controller===controller&&snapshot.view.hasRecovery))};
}

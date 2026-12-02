import { useEffect, useMemo, useRef, useState } from 'react';
import { createBrowserPostingPurchaseRecoveryStore, createPostingPurchaseController, emptyPostingPurchaseView, getApiConfig,
  parsePostingPurchaseReturn, postingPurchases, privatePostingDrafts, type PostingPurchaseController, type PostingPurchaseSurface,
  type PostingPurchaseView, type PrivatePostingDraft } from '@chemisttasker/shared-core';

export function usePostingPurchase(options:{userId?:string|number;pharmacyId:number|'';surface:PostingPurchaseSurface|null;
  enabled:boolean;applicable:boolean;search:string;formSignature:string;freshCopyDraftId?:string;onDraftSaved:(draft:PrivatePostingDraft)=>void}) {
  const config=getApiConfig(),generation=config.getSessionGeneration?.();
  const params=new URLSearchParams(options.search);
  const locator=parsePostingPurchaseReturn({posting_purchase_id:params.getAll('posting_purchase_id'),
    pharmacy_id:params.getAll('pharmacy_id'),posting_checkout:params.getAll('posting_checkout')});
  const locatorKey=JSON.stringify(locator);
  const identity=JSON.stringify([config.baseURL,options.userId,options.pharmacyId,options.surface,generation,options.enabled,options.freshCopyDraftId,locatorKey]);
  const live=useRef({...options,identity,locator});live.current={...options,identity,locator};
  const controller=useMemo(()=>{
    if(!options.enabled||options.userId==null||!options.pharmacyId||!options.surface)return null;
    const scope={environment:config.baseURL,userId:options.userId,pharmacyId:options.pharmacyId,surface:options.surface,platform:'web' as const};
    return createPostingPurchaseController({scope,freshCopyDraftId:options.freshCopyDraftId,api:postingPurchases,store:createBrowserPostingPurchaseRecoveryStore(scope),drafts:privatePostingDrafts,
      newKey:()=>crypto.randomUUID(),isCurrent:()=>live.current.identity===identity&&getApiConfig().getSessionGeneration?.()===generation,
      isApplicable:()=>live.current.applicable,getReturn:()=>live.current.locator,getFormSignature:()=>live.current.formSignature,
      onDraftSaved:row=>live.current.onDraftSaved(row),openCheckout:url=>{window.location.assign(url);}});
  },[identity]); // The identity deliberately includes the current session, workspace and return locator.
  const [snapshot,setSnapshot]=useState<{controller:PostingPurchaseController|null;view:PostingPurchaseView}>(()=>({controller:null,view:emptyPostingPurchaseView()}));
  useEffect(()=>{
    if(!controller)return;
    const unsubscribe=controller.subscribe(view=>setSnapshot({controller,view}));
    const focus=()=>{if(document.visibilityState!=='hidden')void controller.activate();};
    const blur=()=>controller.deactivate();
    const visibility=()=>document.visibilityState==='hidden'?blur():focus();
    window.addEventListener('focus',focus);window.addEventListener('blur',blur);document.addEventListener('visibilitychange',visibility);
    focus();
    return()=>{controller.deactivate();unsubscribe();window.removeEventListener('focus',focus);window.removeEventListener('blur',blur);document.removeEventListener('visibilitychange',visibility);};
  },[controller]);
  useEffect(()=>{if(controller)void controller.refresh();},[controller,options.applicable]);
  return {controller,view:snapshot.controller===controller?snapshot.view:emptyPostingPurchaseView(),locator,
    visible:options.enabled&&(options.applicable||locator.kind!=='none'||(snapshot.controller===controller&&snapshot.view.hasRecovery))};
}

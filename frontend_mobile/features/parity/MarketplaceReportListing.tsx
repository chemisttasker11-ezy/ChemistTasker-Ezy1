import React, {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Button, Text} from 'react-native-paper';
import {useLocalSearchParams, useRouter} from 'expo-router';
import type {MarketplacePublicListing} from '@chemisttasker/shared-core';
import {ContentState} from '@/components/ui/ContentState';
import {useAuth} from '@/context/AuthContext';
import {chemistTaskerApi} from '@/config/api';
import {getSessionGeneration, watchSessionGeneration} from '@/utils/authSession';
import {DataRow, Field, InfoNote, ParityPage} from './ParityUI';

const api=chemistTaskerApi.marketplace;

type ReportListingRead =
 | {kind:'loading'|'retry'|'unavailable'}
 | {kind:'ready'; listing:MarketplacePublicListing};
const reportTitle='Report listing';
const reportSubtitle='Tell us about a Marketplace concern.';
const listingUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function reportUnavailable(error:unknown) {
 const status=(error as {status?:number}|null)?.status;
 return status===401||status===403||status===404||status===410;
}
export default function ReportListingRoute(){
 const router=useRouter();
 const {user,isLoading,identityGeneration}=useAuth();
 const session=useSyncExternalStore(watchSessionGeneration,getSessionGeneration,getSessionGeneration);
 const {id}=useLocalSearchParams<{id?:string|string[]}>();
 if(isLoading||(user&&identityGeneration!==session)){
   return <ParityPage title={reportTitle} subtitle={reportSubtitle} loading>{null}</ParityPage>;
 }
 if(typeof id!=='string'||!listingUuid.test(id)){
   return <ParityPage title={reportTitle} subtitle={reportSubtitle}>
     <ContentState kind="empty" title="This listing isn’t available"
       description="You can still browse approved Marketplace listings." actionLabel="Browse Marketplace"
       onAction={()=>router.replace('/marketplace')}/>
   </ParityPage>;
 }
 // The public report stays available to guests. Changing either the listing
 // or account retires the old report and any unsubmitted reason.
 return <ReportListing key={JSON.stringify([id,user?.id??null,session])} id={id} session={session}/>;
}
function ReportListing({id,session}:{id:string;session:number}){
 const router=useRouter();
 const [read,setRead]=useState<ReportListingRead>({kind:'loading'});
 const [attempt,setAttempt]=useState(0);
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[localError,setLocalError]=useState(''),[reference,setReference]=useState('');
 const active=useRef(false), sending=useRef(false);
 const sameAccount=()=>active.current&&getSessionGeneration()===session;
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
   let applies=true;
   const current=()=>applies&&active.current&&getSessionGeneration()===session;
   if(!current())return;
   void api.getListing(id).then(listing=>{
     if(!current())return;
     setRead(typeof listing?.id==='string'&&listing.id.toLowerCase()===id.toLowerCase()&&typeof listing.title==='string'&&listing.title.trim()
       ? {kind:'ready',listing}:{kind:'unavailable'});
   }).catch(error=>{
     if(current())setRead({kind:reportUnavailable(error)?'unavailable':'retry'});
   });
   return()=>{applies=false;};
 },[id,session,attempt]);
 const browse=()=>router.replace('/marketplace');
 const submit=async()=>{
   if(read.kind!=='ready'||!sameAccount()||sending.current||!reason.trim())return;
   sending.current=true;setBusy(true);setLocalError('');
   try{
     const result=await api.reportListing(read.listing.id,reason.trim());
     if(sameAccount())setReference(result.reference);
   }catch(error){
     if(!sameAccount())return;
     if(reportUnavailable(error))setRead({kind:'unavailable'});
     else setLocalError('Your report could not be sent. Your reason is still here.');
   }finally{
     sending.current=false;
     if(sameAccount())setBusy(false);
   }
 };
 return <ParityPage title={reportTitle} subtitle={reportSubtitle} loading={read.kind==='loading'}>
   {read.kind==='retry'?<>
     <ContentState kind="error" title="We couldn’t load this listing"
       description="Try again to check the same listing before writing a report."
       actionLabel="Try again" onAction={()=>{setRead({kind:'loading'});setAttempt(value=>value+1);}}/>
     <Button mode="outlined" contentStyle={{minHeight:44}} onPress={browse}>Browse Marketplace</Button>
   </>:read.kind==='unavailable'?
     <ContentState kind="empty" title="This listing isn’t available"
       description="You can still browse approved Marketplace listings." actionLabel="Browse Marketplace" onAction={browse}/>
   :read.kind==='ready'?reference?<>
     <InfoNote title="Report submitted" tone="success">Reference {reference}</InfoNote>
     <Button onPress={()=>router.replace(('/marketplace/items/'+id) as any)}>Return to listing</Button>
   </>:<>
     <DataRow title={read.listing.title} subtitle={read.listing.coarse_location}/>
     <Field label="Reason" value={reason} multiline onChangeText={setReason}/>
     {localError?<Text accessibilityRole="alert">{localError}</Text>:null}
     <Button mode="contained" loading={busy} disabled={!reason.trim()||busy} onPress={()=>void submit()}>Submit report</Button>
   </>:null}
 </ParityPage>;
}

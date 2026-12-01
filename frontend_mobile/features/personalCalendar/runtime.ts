import NetInfo from '@react-native-community/netinfo';
import { randomUUID } from 'expo-crypto';
import { personalCalendar } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '@/utils/authSession';
import { nativeCalendar } from './device';
import { createCalendarEngine } from './engine';
import { calendarEpoch, readCalendarState, writeCalendarState } from './storage';

const engines=new Map<string,ReturnType<typeof createCalendarEngine>>();
export function calendarEngine(accountId:number){
  const session=getSessionGeneration(),epoch=calendarEpoch(accountId),key=`${accountId}:${session}:${epoch}`;
  let engine=engines.get(key);
  if(!engine){
    engine=createCalendarEngine({accountId,native:nativeCalendar,api:personalCalendar,
      load:()=>readCalendarState(accountId),save:state=>writeCalendarState(accountId,state,epoch),
      current:()=>getSessionGeneration()===session&&calendarEpoch(accountId)===epoch,
      online:async()=>{const network=await NetInfo.fetch();return network.isConnected===true&&network.isInternetReachable!==false;},
      now:Date.now,uuid:randomUUID});
    engines.clear();engines.set(key,engine);
  }
  return engine;
}

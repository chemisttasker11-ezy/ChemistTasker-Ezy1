import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useAuth } from '@/context/AuthContext';
import { calendarEngine } from './runtime';

/** Foreground/resume/reconnect only. No unsupported background delivery claim. */
export default function PersonalCalendarSyncGate(){
  const {user}=useAuth();const accountId=user?.id;
  useEffect(()=>{
    if(Platform.OS==='web'||!accountId)return;
    let active=true;
    const synchronize=async()=>{
      if(!active||AppState.currentState!=='active')return;
      // The engine records a generic recovery message while holding its own
      // operation lock. A background gate must not overwrite newer consent.
      await calendarEngine(accountId).sync().catch(()=>undefined);
    };
    void synchronize();
    const app=AppState.addEventListener('change',state=>{if(state==='active')void synchronize();});
    const network=NetInfo.addEventListener(state=>{if(state.isConnected&&state.isInternetReachable!==false)void synchronize();});
    const timer=setInterval(()=>{void synchronize();},5*60*1000);
    return()=>{active=false;app.remove();network();clearInterval(timer);};
  },[accountId]);
  return null;
}

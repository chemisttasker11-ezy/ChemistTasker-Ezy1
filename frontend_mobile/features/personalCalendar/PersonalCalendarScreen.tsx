import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Checkbox, Switch, Text } from 'react-native-paper';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { ContentState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { colors, space } from '@/constants/tokens';
import { calendarZonedTime, personalCalendar, type CalendarBusyInterval } from '@chemisttasker/shared-core';
import { nativeCalendar } from './device';
import { calendarEngine } from './runtime';
import { readCalendarState } from './storage';
import { synchronizationWindow, type CalendarState, type DeviceCalendar } from './model';

function PersonalCalendarContent({accountId}:{accountId:number}){
  const router=useRouter();
  const [state,setState]=useState<CalendarState|null>(null);
  const [calendars,setCalendars]=useState<DeviceCalendar[]>([]);
  const [permission,setPermission]=useState(false);
  const [exportEnabled,setExportEnabled]=useState(true);
  const [importEnabled,setImportEnabled]=useState(false);
  const [selected,setSelected]=useState<string[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [intervals,setIntervals]=useState<CalendarBusyInterval[]>([]);
  const [conflicts,setConflicts]=useState(0);
  const [busyLoaded,setBusyLoaded]=useState(false);
  const alive=useRef(true),running=useRef(false),generation=useRef(getSessionGeneration()),loadGeneration=useRef(0);
  const current=useCallback(()=>alive.current&&generation.current===getSessionGeneration(),[]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);

  const refreshBusy=useCallback(async(isCurrent:()=>boolean=current)=>{
    const window=synchronizationWindow(Date.now());
    const [privateTimes,work]=await Promise.all([personalCalendar.busy(accountId,window.start,window.end),personalCalendar.work(accountId,window.start,window.end)]);
    if(!isCurrent())return;
    if(privateTimes.account_id!==accountId||work.account_id!==accountId)throw new Error('Your calendar account could not be verified.');
    setIntervals(privateTimes.busy);setConflicts(work.work.filter(row=>row.busy_conflict).length);setBusyLoaded(true);
  },[accountId,current]);
  const load=useCallback(async(preserveDraft=false)=>{
    const request=++loadGeneration.current;
    const active=()=>current()&&request===loadGeneration.current;
    setLoading(true);setError('');
    try{
      const saved=await readCalendarState(accountId);if(!active())return;
      setState(saved);
      // Returning from Settings must not discard unsaved calendar choices.
      if(!preserveDraft){setExportEnabled(saved.exportEnabled);setImportEnabled(saved.importEnabled);setSelected(saved.selectedCalendarIds);}
      const granted=await nativeCalendar.permission();if(!active())return;setPermission(granted);
      if(granted){const list=await nativeCalendar.calendars();if(!active())return;setCalendars(list.filter(row=>row.id!==saved.outputCalendarId && !row.title.startsWith('ChemistTasker work ')));}
      else setCalendars([]);
      if(saved.enabled&&granted)await refreshBusy(active);
      else{setIntervals([]);setConflicts(0);setBusyLoaded(false);}
      if(active()&&saved.lastError)setError(saved.lastError);
    }catch(failure){if(active())setError((failure as Error).message||'Calendar settings could not be loaded.');}
    finally{if(active())setLoading(false);}
  },[accountId,current,refreshBusy]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{
    const subscription=AppState.addEventListener('change',next=>{
      if(next==='active'&&!running.current)void load(true);
    });
    return()=>subscription.remove();
  },[load]);

  const run=async(action:()=>Promise<void>)=>{
    if(running.current||!current())return;running.current=true;setBusy(true);setError('');setMessage('');
    try{await action();}catch(failure){if(current())setError((failure as Error).message||'Calendar synchronization could not be completed. Retry when connected.');}
    finally{running.current=false;if(current())setBusy(false);}
  };
  const update=async(action:()=>Promise<CalendarState>,success:string)=>{
    const next=await action();if(!current())return;setState(next);setSelected(next.selectedCalendarIds);
    if(next.enabled)await refreshBusy();else{setIntervals([]);setConflicts(0);setBusyLoaded(false);}
    if(!current())return;
    if(next.lastError)setError(next.lastError);else setMessage(success);
  };
  const chooseCalendars=()=>run(async()=>{
    const granted=await nativeCalendar.requestPermission();if(!current())return;setPermission(granted);
    if(!granted)throw new Error('Calendar access was not allowed. You can enable it in device settings.');
    const rows=await nativeCalendar.calendars();if(current())setCalendars(rows.filter(row=>row.id!==state?.outputCalendarId && !row.title.startsWith('ChemistTasker work ')));
  });

  const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const displayTime=(value:string)=>Number.isFinite(Date.parse(value))?calendarZonedTime(value,timezone):'Time unavailable';

  return <SafeAreaView testID={error?'personal-calendar-screen-error':'personal-calendar-screen'} style={styles.page} edges={['top','left','right','bottom']}><ScrollView contentContainerStyle={styles.content}>
    <Button onPress={()=>router.back()} icon="arrow-left">Back</Button>
    <Text variant="headlineMedium">Personal calendar</Text>
    <Text>Your own booked and published roster shifts can appear in your phone calendar. Synchronization runs while this app is open and when you return online. Open the app after a booking changes.</Text>
    <Text>Links cover the next 180 days and previous 7 days. Your pharmacy communication calendar, colleagues, birthdays, work notes and pay are never exported.</Text>
    {loading?<BrandActivityIndicator accessibilityLabel="Loading personal calendar settings"/>:null}
    {error?<Text testID="personal-calendar-error" accessibilityRole="alert" style={styles.error}>{error}</Text>:null}
    {message?<Text accessibilityRole="alert">{message}</Text>:null}
    {!loading&&!state?<Button onPress={()=>void load()}>Retry loading settings</Button>:null}
    <Card mode="outlined"><Card.Content style={styles.group}>
      <Text variant="titleLarge">Choose what to link</Text>
      <View style={styles.row}><Text style={styles.copy}>Keep my work shifts updated in a separate ChemistTasker work calendar</Text>
        <Switch accessibilityLabel="Export my own work shifts" value={exportEnabled} disabled={busy||loading} onValueChange={setExportEnabled}/></View>
      <View style={styles.row}><Text style={styles.copy}>Import busy times from calendars I choose as private unavailable time</Text>
        <Switch testID="personal-calendar-import" accessibilityLabel="Import private busy times" value={importEnabled} disabled={busy||loading} onValueChange={setImportEnabled}/></View>
      <Text>Busy import is optional. Only start and end times are saved in your account. Event titles, notes, attendees, locations and calendar names stay on your phone. Managers see availability conflicts, not your personal events.</Text>
      <Text>Imported busy time is separate from your manual availability. It doesn’t change confirmed bookings.</Text>
      {!permission?<Button testID="personal-calendar-allow-access" mode="outlined" disabled={busy||loading} onPress={()=>void chooseCalendars()}>Allow calendar access</Button>:null}
      {importEnabled&&permission?<>
        <Text variant="titleMedium">Calendars to import</Text>
        {!calendars.length?<Text>No visible personal calendars were found. Add or enable a calendar in your phone settings, then refresh.</Text>:null}
        {calendars.map(calendar=><Checkbox.Item key={calendar.id} label={calendar.title} status={selected.includes(calendar.id)?'checked':'unchecked'}
          disabled={busy} onPress={()=>setSelected(current=>current.includes(calendar.id)?current.filter(id=>id!==calendar.id):[...current,calendar.id])}/>) }
        <Button disabled={busy} onPress={()=>void chooseCalendars()}>Refresh calendar choices</Button>
      </>:null}
      <Button testID="personal-calendar-save" mode="contained" disabled={busy||loading||!state||!permission||(!exportEnabled&&!importEnabled)||(importEnabled&&!selected.length)} loading={busy}
        onPress={()=>void run(()=>update(()=>calendarEngine(accountId).connect({exportEnabled,importEnabled,selectedCalendarIds:selected}),'Calendar choices saved and synchronized.'))}>Save and synchronize</Button>
      <Button mode="outlined" disabled={busy||loading||!permission||!state?.enabled} onPress={()=>void run(()=>update(()=>calendarEngine(accountId).sync(),'Your personal calendar is up to date.'))}>Synchronize now</Button>
      <Button disabled={busy||!state?.consentId} onPress={()=>void run(()=>update(()=>calendarEngine(accountId).disconnect(),'Calendar disconnected. Imported busy time and managed work events were removed.'))}>Disconnect calendar</Button>
      <Button onPress={()=>void Linking.openSettings().catch(()=>setError('Open Settings on your phone to review calendar permission.'))}>Open device settings</Button>
      <Text testID="personal-calendar-status">{state?.enabled?(permission?'Calendar link enabled':'Calendar access unavailable. Synchronization is paused.'):'Calendar link disconnected'}{state?.lastSyncAt?` · Last synchronized ${displayTime(state.lastSyncAt)}`:''}</Text>
      <Text>Signing out stops this device&apos;s link and removes managed work events when calendar permission allows. Other calendar entries are left alone. This feature requires an installed Android or iPhone build.</Text>
    </Card.Content></Card>
    {conflicts>0?<Text accessibilityRole="alert" style={styles.error}>{conflicts===1
      ?'Your calendar overlaps with 1 scheduled work period. Your work schedule hasn’t changed.'
      :`Your calendar overlaps with ${conflicts} scheduled work periods. Your work schedule hasn’t changed.`}</Text>:null}
    {state?.enabled?<Card mode="outlined"><Card.Content style={styles.group}>
      <Text variant="titleLarge">Private imported busy time</Text>
      {!busyLoaded?<Text>{loading||busy?'Loading private busy times…':'Private busy times have not been refreshed. Restore calendar access or synchronize to retry.'}</Text>:null}
      {busyLoaded&&!intervals.length?<Text>No imported busy times to show. Synchronize to refresh this list.</Text>:null}
      {intervals.slice(0,40).map((row,index)=><Text key={`${row.start_at}:${row.end_at}:${index}`}>Unavailable · {displayTime(row.start_at)} – {displayTime(row.end_at)}</Text>)}
      {intervals.length>40?<Text>Showing the first 40 intervals. All imported intervals still apply to availability.</Text>:null}
    </Card.Content></Card>:null}
  </ScrollView></SafeAreaView>;
}
export default function PersonalCalendarScreen(){
  const {user}=useAuth();
  if(!user?.id || Platform.OS==='web')return <PersonalCalendarEntry signedIn={Boolean(user?.id)}/>;
  return <PersonalCalendarContent key={`${user.id}:${getSessionGeneration()}`} accountId={user.id}/>;
}
function PersonalCalendarEntry({signedIn}:{signedIn:boolean}){
  const router=useRouter();
  return <SafeAreaView style={styles.page} edges={['top','left','right','bottom']}>
    <ScrollView contentContainerStyle={styles.content}>
      <Text variant="headlineMedium">Personal calendar</Text>
      {signedIn
        ? <ContentState kind="empty" title="Link calendars in the mobile app"
            description="Open ChemistTasker on an iPhone or Android phone to link a calendar. Imported busy time stays private to your account."
            actionLabel="Open mobile settings" onAction={()=>router.replace('/settings/mobile')}/>
        : <ContentState kind="forbidden" title="Sign in to manage your calendar"
            description="Sign in to your ChemistTasker account before linking a calendar in the mobile app."
            actionLabel="Sign in" onAction={()=>router.replace({pathname:'/login',params:{returnTo:'/personal-calendar'}})}/>}
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({page:{flex:1,backgroundColor:colors.pageBg},content:{padding:space.lg,gap:space.lg,paddingBottom:space['3xl']},
  group:{gap:space.md},row:{flexDirection:'row',alignItems:'center',gap:space.md},copy:{flex:1},error:{color:colors.status.red.fg}});

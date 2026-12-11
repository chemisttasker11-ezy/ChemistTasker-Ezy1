import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link, Redirect } from 'expo-router';
import { Button, Card, Text } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { RootPageHeader } from '@/components/RootPageHeader';
import { fetchMyConfirmedShifts } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { isWorkerPersona, resolveShiftSurface } from '@/roles/shared/shifts/shiftSurface';
import { colors, radius, space, touch } from '@/constants/tokens';
import { formatTime, roleWord } from '@/roles/shared/dashboard/managerHomeLogic';
import { calendarEditorUrl, directionsUrl, offlineShiftKey, sanitizeConfirmedShifts, upcomingShifts, type ConfirmedShiftDisplayRow } from '@/features/nextShift/nextShiftModel';
import { unavailablePharmacyTimezone } from '@/features/nextShift/confirmedShiftTimezone';
import { readConfirmedShiftSnapshot, saveConfirmedShiftSnapshot } from '@/features/nextShift/offlineConfirmedShifts';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import OfflineActionsPanel from '@/features/nextShift/OfflineActionsPanel';
import { ShiftEvidenceActions, PrivateShiftEvidenceHistory } from '@/features/nextShift/ShiftEvidenceActions';

export async function loadNextShiftsSequence({
 userId,
 isCurrent,
 onCached,
 onLive,
 onError,
 fetchLive = fetchMyConfirmedShifts,
 readSnapshot = readConfirmedShiftSnapshot,
 saveSnapshot = saveConfirmedShiftSnapshot,
}: {
 userId: number;
 isCurrent: () => boolean;
 onCached: (snapshot: { rows: ConfirmedShiftDisplayRow[]; savedAt: string }) => void;
 onLive: (rows: ConfirmedShiftDisplayRow[]) => void;
 onError: (msg: string) => void;
 fetchLive?: () => Promise<any[]>;
 readSnapshot?: (id: number) => Promise<{ rows: ConfirmedShiftDisplayRow[]; savedAt: string } | null>;
 saveSnapshot?: (id: number, shifts: any[]) => Promise<unknown>;
}): Promise<void> {
 try {
  const saved = await readSnapshot(userId).catch(() => null);
  if (!isCurrent()) return;
  if (saved) onCached(saved);
  const current = await fetchLive();
  if (!isCurrent()) return;
  if (current.some((shift) => !Array.isArray(shift.assignedOccurrences))) {
   onError('Confirmed shift dates cannot be verified until the service is updated. Please use your main shift page.');
   return;
  }
  const liveRows = sanitizeConfirmedShifts(current, userId);
  onLive(liveRows);
  void saveSnapshot(userId, current).catch(() => undefined);
 } catch {
  if (isCurrent()) {
   onError('Live shifts could not be verified. Refresh to check your confirmed shifts again.');
  }
 }
}

/** A cached or previously loaded row is display-only. Recheck the worker's
 * current booking before handing any address or calendar details to another app. */
export async function openVerifiedShiftLink({
 row, kind, userId, isCurrent, openLink, fetchLive = fetchMyConfirmedShifts,
}: {
 row: ConfirmedShiftDisplayRow;
 kind: 'calendar' | 'directions';
 userId: number;
 isCurrent: () => boolean;
 openLink: (url: string) => Promise<unknown>;
 fetchLive?: () => Promise<any[]>;
}): Promise<'opened' | 'unavailable' | 'stale-session' | 'failed'> {
 if (!isCurrent()) return 'stale-session';
 if (kind === 'calendar' && row.timeZone === null) return 'unavailable';
 try {
  const current = await fetchLive();
  if (!isCurrent()) return 'stale-session';
  if (!Array.isArray(current) || current.some(shift => !Array.isArray(shift.assignedOccurrences))) {
   return 'unavailable';
  }
  const displayRows = sanitizeConfirmedShifts(current, userId);
  const upcoming = upcomingShifts(displayRows);
  const candidates = kind === 'directions' ? [...upcoming, ...displayRows.filter(item => item.timeZone === null)] : upcoming;
  const latest = candidates.find(
   candidate => offlineShiftKey(candidate) === offlineShiftKey(row)
    && (row.assignmentId == null || candidate.assignmentId === row.assignmentId)
  );
  if (!latest) return 'unavailable';
  const url = kind === 'calendar' ? calendarEditorUrl(latest) : directionsUrl(latest);
  if (!url) return 'unavailable';
  if (!isCurrent()) return 'stale-session';
  await openLink(url);
  return 'opened';
 } catch {
  return isCurrent() ? 'failed' : 'stale-session';
 }
}

export default function NextShiftScreen() {
 const { user, identityGeneration, isLoading } = useAuth();
 const session = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
 // Redirect effects are too late: guard against worker API calls before the
 // child is mounted, using the same persona policy as the Shifts surface.
 const surface = resolveShiftSurface({ pathname: '/next-shifts', role: user?.role, userId: user?.id });
 if (isLoading) return <ActivityIndicator accessibilityLabel="Checking shift access" />;
 if (!user || !isWorkerPersona(surface.persona) || surface.publicOnly) {
  return <Redirect href={surface.persona === 'explorer' ? '/explorer/shifts?section=public' : '/'} />;
 }
 // A signed-in identity must belong to the current authenticated generation
 // before a personal snapshot or booking read is allowed to mount.
 if (identityGeneration !== session) return <ActivityIndicator accessibilityLabel="Checking shift access" />;
 return <ScopedNextShifts key={`${user.id}:${surface.persona}:${session}`} userId={user.id} session={session} />;
}

function ScopedNextShifts({userId,session}:{userId?:number;session:number}) {
 const generation=useRef(0);
 const [rows,setRows]=useState<ConfirmedShiftDisplayRow[]>([]);
 const [cachedAt,setCachedAt]=useState('');
 const hasSnapshot=useRef(false);
 const [offline,setOffline]=useState(true);
 const [loading,setLoading]=useState(true);
 const [loadIssue,setLoadIssue]=useState('');
 const [message,setMessage]=useState('');
 const [opening,setOpening]=useState(false);
 const openingRef=useRef(false);

 const load=useCallback(async()=>{
  if(session!==getSessionGeneration())return;
  const gen=++generation.current;
  const isCurrent=()=>gen===generation.current && session===getSessionGeneration();
  if(userId==null){setRows([]);setLoading(false);return;}
  setLoading(true);setMessage('');
  try{
   await loadNextShiftsSequence({
    userId,
    isCurrent,
    onCached:(saved)=>{
     // A disk fallback must not replace a more recently loaded in-memory list.
     if(hasSnapshot.current)return;
     hasSnapshot.current=true;
     setRows(saved.rows);setCachedAt(saved.savedAt);setOffline(true);
    },
    onLive:(liveRows)=>{
     hasSnapshot.current=true;
     setRows(liveRows);setCachedAt(new Date().toISOString());setOffline(false);setLoadIssue('');
    },
    onError:(msg)=>{setOffline(true);setLoadIssue(msg);},
   });
  }finally{
   if(isCurrent())setLoading(false);
  }
 },[userId,session]);

 useEffect(()=>{
  void load();
  return ()=>{generation.current++;};
 },[load]);

 const open=async(row:ConfirmedShiftDisplayRow, kind:'calendar'|'directions')=>{
  if(userId==null || openingRef.current || session!==getSessionGeneration())return;
  openingRef.current=true;
  const gen=generation.current;
  const isCurrent=()=>gen===generation.current && session===getSessionGeneration();
  setOpening(true);setMessage('');
  try{
   const result=await openVerifiedShiftLink({row,kind,userId,isCurrent,openLink:url=>Linking.openURL(url)});
   if(!isCurrent())return;
   if(result==='unavailable'){
    setMessage('This booking could not be verified or has changed. Refresh your confirmed shifts before continuing.');
    setOffline(true);
   }else if(result==='failed'){
    setMessage('Could not verify the booking or open the link. Connect to the internet and try again.');
   }
  }finally{
   openingRef.current=false;
   if(session===getSessionGeneration())setOpening(false);
  }
 };
 const refresh=<Button mode="contained" onPress={()=>void load()} disabled={loading || opening} loading={loading}>Refresh confirmed shifts</Button>;
 const needsRecovery=Boolean(loadIssue || (offline && message));
 const upcoming=upcomingShifts(rows);
 const withoutZone=rows.filter(row=>row.timeZone===null);
 const dates=(row:ConfirmedShiftDisplayRow)=>{
  // The booked wall clock belongs to the pharmacy. Never re-interpret it using device time zone.
  const formatDate=(wall:string)=>new Date(wall.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-AU',{
   weekday:'short',day:'numeric',month:'short',timeZone:'UTC'
  });
  const wallTime=(wall:string)=>formatTime(wall.slice(11,16));
  const dayStart=row.wallStart.slice(0,10),dayEnd=row.wallEnd.slice(0,10);
  return formatDate(row.wallStart)+' · '+wallTime(row.wallStart)+'–'+
   (dayEnd!==dayStart ? formatDate(row.wallEnd)+' ' : '')+wallTime(row.wallEnd);
 };
 return <SafeAreaView edges={['left','right','bottom']} style={styles.page}>
  <RootPageHeader title="My next shifts" />
  <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={()=>void load()}/>}>
   <Text style={styles.muted}>Your confirmed shifts. Pull down to refresh before you head in.</Text>
   {cachedAt?<Text accessibilityRole="alert" style={offline?styles.warning:styles.muted}>
     {loading ? 'Checking your confirmed shifts…' : offline ? (rows.length ? 'Last loaded shift details, not a live confirmation' : 'Last checked, not a live confirmation') : 'Updated'}
     {loading ? null : <>{offline ? ' · ' : ' '}{new Date(cachedAt).toLocaleString('en-AU',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}).replace(',', '')}</>}
   </Text>:null}
   {loadIssue&&!loading?<Text accessibilityRole="alert" style={styles.warning}>{loadIssue}</Text>:null}
   {message?<Text accessibilityRole="alert" style={styles.warning}>{message}</Text>:null}
   {needsRecovery?refresh:null}
   {loading&&!rows.length?<ActivityIndicator accessibilityLabel="Loading confirmed shifts"/>:null}
   {upcoming.length===0&&withoutZone.length===0&&!loading&&!offline&&!message?<Card mode="outlined"><Card.Content>
     <Text variant="titleMedium">No upcoming confirmed shifts</Text>
     <Text style={styles.muted}>Shifts will appear here once confirmed.</Text>
   </Card.Content></Card>:null}
   {[...upcoming,...withoutZone].map((row,index)=><Card key={offlineShiftKey(row)} mode="outlined" style={styles.card}>
     <Card.Content style={styles.group}>
      {index===0&&row.timeZone!==null&&!offline&&!loading?<Text style={styles.marker}>NEXT SHIFT</Text>:null}
      <Text variant="titleMedium" style={styles.title}>{row.pharmacy} · {roleWord(row.role)}</Text>
      <Text>{dates(row)}</Text>
      <Text style={row.timeZone===null?styles.warning:styles.muted}>
       {row.timeZone===null
        ? row.unverifiedTimeZone ? `Booked time could not be verified in ${row.unverifiedTimeZone}` : unavailablePharmacyTimezone
        : `${row.timeZone.split('/').pop()?.replaceAll('_', ' ')} time`}
      </Text>
      {row.timeZone===null?<Text style={styles.muted}>This is the booked local date and time. Calendar and attendance actions need a verified booking time.</Text>:null}
      <Text style={styles.muted}>{row.address||'Pharmacy address not supplied'}</Text>
      <View style={styles.actions}>
       {row.timeZone!==null && row.assignmentId && row.arrivalStampAvailable ? <Link asChild href={{ pathname: '/attendance/location', params: { assignment_id: String(row.assignmentId) } } as any}>
         <Button style={index===0?styles.primaryAction:styles.action} contentStyle={styles.actionContent} mode={index===0?"contained":"outlined"} icon="map-marker-check-outline" disabled={opening || loading || offline}>Location clock-in / out</Button>
       </Link> : null}
       {row.timeZone!==null?<Button style={styles.action} contentStyle={styles.actionContent} mode={index===0 && !(row.assignmentId && row.arrivalStampAvailable)?"contained":"outlined"} icon="calendar-plus" disabled={opening || loading} onPress={()=>void open(row,'calendar')}>Add to calendar</Button>:null}
       {directionsUrl(row)?<Button style={styles.action} contentStyle={styles.actionContent} mode={index===0 && row.timeZone===null?"contained":"outlined"} icon="map-marker" disabled={opening || loading} onPress={()=>void open(row,'directions')}>Directions</Button>:null}
       {opening?<Text accessibilityRole="alert" style={styles.muted}>Checking your current booking…</Text>:null}
      </View>
      {offline?<Text style={styles.warning}>Saved information may be outdated. Do not assume this shift is still booked until you reconnect.</Text>:null}
      {row.timeZone!==null?<ShiftEvidenceActions row={row} />:null}
     </Card.Content>
   </Card>)}
   {!needsRecovery?refresh:null}
   <OfflineActionsPanel />
   <PrivateShiftEvidenceHistory />
  </ScrollView>
 </SafeAreaView>;
}
const styles=StyleSheet.create({
 page:{flex:1,backgroundColor:colors.pageBg},
 content:{padding:space.lg,gap:space.lg,paddingBottom:space['3xl']},
 card:{borderColor:colors.border,borderRadius:radius.card,backgroundColor:colors.surfaceBg},
 group:{gap:space.md},actions:{flexDirection:'row',flexWrap:'wrap',gap:space.sm}, action:{flexGrow:1,flexBasis:140}, primaryAction:{flexBasis:"100%"}, actionContent:{minHeight:touch.min},
 title:{color:colors.textPrimary,fontWeight:'700'},
 muted:{color:colors.textSecondary,lineHeight:22},
 marker:{color:colors.primary,fontWeight:'700',letterSpacing:1,fontSize:12},
 warning:{color:colors.status.amber.fg,lineHeight:22}
});


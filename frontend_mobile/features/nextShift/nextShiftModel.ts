import { remainingWorkStartInstant, type Shift } from '@chemisttasker/shared-core';
import { confirmedShiftDisplayTimezone } from './confirmedShiftTimezone';

type ShiftDisplay = {
 shiftId: number; slotId: number; pharmacy: string; address: string; role: string;
 wallStart: string; wallEnd: string;
};
export type OfflineShift = ShiftDisplay & {
 start: string; end: string; timeZone: string;
 assignmentId?: number; arrivalStampAvailable?: boolean;
};
export type ConfirmedShiftDisplayRow = OfflineShift | (ShiftDisplay & {
 start: null; end: null; timeZone: null;
 assignmentId?: number; arrivalStampAvailable?: never;
 /** For display only: the known zone could not produce unique booked instants. */
 unverifiedTimeZone?: string;
});
const STATE_ZONE: Record<string,string> = {
 QLD:'Australia/Brisbane', NSW:'Australia/Sydney', ACT:'Australia/Sydney',
 VIC:'Australia/Melbourne', TAS:'Australia/Hobart', SA:'Australia/Adelaide',
 WA:'Australia/Perth', NT:'Australia/Darwin',
};
function validDate(date: string): boolean {
 if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
 const dt=new Date(date+'T00:00:00Z');
 return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0,10)===date;
}
function validTime(time: string): boolean {
 if(!/^\d{2}:\d{2}(?::\d{2})?$/.test(time))return false;
 const [h,m,s=0]=time.split(':').map(Number);
 return h<24 && m<60 && s<60;
}
function zoneFor(state?: string | null, explicit?: string | null): string | null {
 const zone=(explicit||'').trim() || STATE_ZONE[String(state||'').toUpperCase()] || '';
 if (!zone || !/^Australia\/[A-Za-z_]+$/.test(zone)) return null;
 try {new Intl.DateTimeFormat('en-AU',{timeZone:zone});return zone;}
 catch{return null;}
}
/** Resolve the booked minute uniquely before adding any supplied seconds. */
function zonedInstant(date:string,time:string,zone:string):string|null {
 const minute=remainingWorkStartInstant(`${date}T${time.slice(0,5)}`,zone);
 if(!minute)return null;
 const seconds=Number(time.slice(6));
 return seconds ? new Date(Date.parse(minute)+seconds*1000).toISOString() : minute;
}
function nextDate(date:string):string{
 return new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
}

export function offlineShiftKey(shift: Pick<ShiftDisplay, 'shiftId' | 'slotId' | 'wallStart'>): string {
 return `${shift.shiftId}:${shift.slotId}:${shift.wallStart}`;
}

/** A v2 snapshot written by an older app can contain a guessed DST instant. */
export function verifyCachedConfirmedShift(row:ConfirmedShiftDisplayRow):ConfirmedShiftDisplayRow {
 if(row.timeZone===null)return row;
 const matches=(wall:string,instant:string)=>{
  const minute=remainingWorkStartInstant(wall.slice(0,16),row.timeZone);
  if(!minute)return false;
  const delta=Date.parse(instant)-Date.parse(minute);
  return delta>=0&&delta<60000;
 };
 if(matches(row.wallStart,row.start)&&matches(row.wallEnd,row.end)&&Date.parse(row.end)>Date.parse(row.start))return row;
 return {...row,start:null,end:null,timeZone:null,arrivalStampAvailable:undefined,unverifiedTimeZone:row.timeZone};
}

export function sanitizeConfirmedShifts(shifts: Shift[], userId?: number | string | null): ConfirmedShiftDisplayRow[] {
 if(userId==null)return [];
 const rows:ConfirmedShiftDisplayRow[]=[];
 for(const shift of shifts){
  if(!Number.isSafeInteger(shift?.id)||shift.id<=0)continue;
  const pharmacy=shift.pharmacyDetail;
  const address=[pharmacy?.streetAddress,pharmacy?.suburb,pharmacy?.state,pharmacy?.postcode].filter(Boolean).join(', ');
  // Source of truth is the worker-only assignment projection, never the recurring slot template.
  for(const occurrence of shift.assignedOccurrences||[]){
   if(!Number.isSafeInteger(occurrence.slotId)||occurrence.slotId<=0)continue;
   const date=occurrence.date||'',from=occurrence.startTime||'',to=occurrence.endTime||'';
   if(!validDate(date)||!validTime(from)||!validTime(to)||from.slice(0,5)===to.slice(0,5))continue;
   const endDate=to.slice(0,5)<from.slice(0,5)?nextDate(date):date;
   const assignmentId=Number.isSafeInteger(occurrence.assignmentId)&&occurrence.assignmentId!>0?occurrence.assignmentId:undefined;
   const display={
    shiftId:shift.id,slotId:occurrence.slotId,pharmacy:String(pharmacy?.name||'Pharmacy').slice(0,120),
    address:address.slice(0,300),role:String(shift.roleLabel||shift.roleNeeded||'Shift').slice(0,100),
    wallStart:date+'T'+from.slice(0,5)+':00',wallEnd:endDate+'T'+to.slice(0,5)+':00',
    ...(assignmentId ? { assignmentId } : {}),
   };
   const displayZone=confirmedShiftDisplayTimezone(occurrence);
   if(displayZone===null){
    rows.push({...display,start:null,end:null,timeZone:null});
    continue;
   }
   const zone=displayZone===undefined?zoneFor(pharmacy?.state,occurrence.timezone):displayZone;
   if(!zone)continue;
   const start=zonedInstant(date,from,zone),end=zonedInstant(endDate,to,zone);
   if(!start||!end||Date.parse(end)<=Date.parse(start)){
    rows.push({...display,start:null,end:null,timeZone:null,unverifiedTimeZone:zone});
    continue;
   }
   rows.push({...display,start,end,timeZone:zone,
    ...(assignmentId ? { arrivalStampAvailable: occurrence.arrivalStampAvailable===true } : {}),
   });
  }
 }
 const seen=new Set<string>();
 return rows.sort((a,b)=>{
  if(a.start===null)return b.start===null?a.wallStart.localeCompare(b.wallStart):1;
  return b.start===null?-1:a.start.localeCompare(b.start);
 }).filter(row=>{
  const key=offlineShiftKey(row);if(seen.has(key))return false;seen.add(key);return true;
 }).slice(0,100);
}
export function upcomingShifts(rows:ConfirmedShiftDisplayRow[],now=new Date()):OfflineShift[]{
 return rows.filter((row):row is OfflineShift=>row.timeZone!==null&&Date.parse(row.end)>now.getTime())
  .sort((a,b)=>a.start.localeCompare(b.start));
}
export function calendarEditorUrl(shift:ConfirmedShiftDisplayRow):string|null{
 if(shift.timeZone===null)return null;
 const wall=(value:string)=>value.replace(/[-:]/g,'');
 const query=new URLSearchParams({
  action:'TEMPLATE',text:shift.role+' — '+shift.pharmacy,
  dates:wall(shift.wallStart)+'/'+wall(shift.wallEnd),ctz:shift.timeZone,
  details:'Confirmed ChemistTasker shift. Recheck the app for changes before travelling.',
  location:shift.address
 });
 return 'https://calendar.google.com/calendar/render?'+query.toString();
}
export function directionsUrl(shift:ShiftDisplay):string|null{
 return shift.address?'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(shift.address):null;
}

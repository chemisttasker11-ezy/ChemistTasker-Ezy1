import { Platform } from 'react-native';
import type * as ExpoCalendar from 'expo-calendar';
import { MANAGED_EVENT_PREFIX, type NativeCalendar, type CalendarWindow, type DeviceCalendarEvent } from './model';

function api(): typeof ExpoCalendar {
  if(Platform.OS==='web')throw new Error('Personal calendar linking is available in the Android and iPhone app.');
  // Load only when the opted-in feature is used. Expo Go is not a supported
  // calendar runtime; an installed development/store build is required.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-calendar');
}
const missingEvent = (failure: unknown) => /^ERR_(EVENT|CALENDAR_EVENT)_NOT_FOUND$/.test(String((failure as {code?:string})?.code));
const iso=(value:string|Date)=>new Date(value).toISOString();
const outputTitle=(scopeId:string)=>`ChemistTasker work ${scopeId}`;
function assertOutput(calendar:ExpoCalendar.ExpoCalendar,scopeId:string){
  if(calendar.title!==outputTitle(scopeId))throw new Error('The saved work calendar changed. Review it before reconnecting; personal calendars were kept.');
  if(!calendar.allowsModifications || calendar.isVisible===false || calendar.isSynced===false)throw new Error('Your ChemistTasker work calendar is hidden or read-only. Enable it in your calendar app to continue.');
}
function projected(event: ExpoCalendar.ExpoCalendarEvent, calendarZone?:string):DeviceCalendarEvent {
  const module=api();
  const own=event.notes?.startsWith(MANAGED_EVENT_PREFIX) ? event.notes : undefined;
  return {id:event.id,calendarId:event.calendarId,start:iso(event.startDate),end:iso(event.endDate),
    marker:own,free:event.availability===module.Availability.FREE,cancelled:event.status===module.EventStatus.CANCELED,
    recurring:!!event.recurrenceRule,
    ...(Platform.OS==='android' && event.allDay ? {allDayDates:{
      start:iso(event.startDate).slice(0,10),end:iso(event.endDate).slice(0,10),
      timeZone:calendarZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    }}:{})};
}
async function nativeEvent(id:string) {
  try{return await api().ExpoCalendarEvent.get(id);}catch(failure){if(missingEvent(failure))return null;throw failure;}
}
function eventDetails(details:{start:string;end:string;timeZone:string;marker:string}) {
  return {title:'ChemistTasker work shift',startDate:new Date(details.start),endDate:new Date(details.end),
    timeZone:details.timeZone,notes:details.marker,allDay:false,alarms:[],availability:api().Availability.BUSY,
    recurrenceRule:null,location:''};
}
export const nativeCalendar:NativeCalendar={
  async permission(){if(Platform.OS==='web')return false;return (await api().getCalendarPermissions(false)).granted;},
  async requestPermission(){return (await api().requestCalendarPermissions(false)).granted;},
  async calendars(){
    return (await api().getCalendars(api().EntityTypes.EVENT)).filter(row=>row.isVisible!==false && row.isSynced!==false)
      .map(row=>({id:row.id,title:row.title,writable:row.allowsModifications,timeZone:row.timeZone}));
  },
  async ensureOutputCalendar(scopeId,previousId){
    const module=api();const calendars=await module.getCalendars(module.EntityTypes.EVENT);
    const title=outputTitle(scopeId);
    const existing=calendars.find(row=>row.id===previousId)||calendars.find(row=>row.title===title);
    if(existing){
      assertOutput(existing,scopeId);
      return existing.id;
    }
    const source=Platform.OS==='ios'?module.getDefaultCalendarSync().source:undefined;
    const calendar=await module.createCalendar({title,color:'#3a1f95',entityType:module.EntityTypes.EVENT,
      ...(Platform.OS==='ios'?{source,sourceId:source?.id}:{name:`chemisttasker-${scopeId}`,ownerAccount:'ChemistTasker',
        source:{name:'ChemistTasker',type:module.SourceType.LOCAL,isLocalAccount:true},accessLevel:module.CalendarAccessLevel.OWNER,isVisible:true,isSynced:true})});
    return calendar.id;
  },
  async events(calendarIds:string[],window:CalendarWindow){
    if(!calendarIds.length)return [];
    const module=api();const calendars=await module.getCalendars(module.EntityTypes.EVENT);
    const visible=(rows:ExpoCalendar.ExpoCalendar[])=>calendarIds.every(id=>rows.some(row=>row.id===id && row.isVisible!==false && row.isSynced!==false));
    if(!visible(calendars))throw new Error('A selected calendar is no longer visible. Previous busy times were kept.');
    const rows:DeviceCalendarEvent[]=[];
    // EventKit limits long-range predicates; chunks also bound recurrence expansion.
    for(let start=Date.parse(window.start);start<Date.parse(window.end);start+=90*86400000){
      const end=Math.min(Date.parse(window.end),start+90*86400000);
      const events=await module.listEvents(calendarIds,new Date(start),new Date(end));
      for(const event of events)rows.push(projected(event,calendars.find(row=>row.id===event.calendarId)?.timeZone));
      if(rows.length>20000)throw new Error('This calendar contains too many occurrences. Choose fewer calendars.');
    }
    if(!visible(await module.getCalendars(module.EntityTypes.EVENT)))throw new Error('A calendar changed during synchronization. Retry after reviewing your selection.');
    const seen=new Set<string>();return rows.filter(row=>{const key=row.id+':'+row.start+':'+row.end;
      if(seen.has(key))return false;seen.add(key);return true;});
  },
  async event(id){const event=await nativeEvent(id);return event?projected(event):null;},
  async create(calendarId,details){const calendar=await api().ExpoCalendar.get(calendarId);
    const scopeId=details.marker.startsWith(MANAGED_EVENT_PREFIX)?details.marker.slice(MANAGED_EVENT_PREFIX.length).split(':')[0]:'';
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scopeId))throw new Error('The work calendar identity could not be verified.');
    // Recheck after the asynchronous lookup: providers can recycle a removed
    // calendar ID between reconciliation and event creation.
    assertOutput(calendar,scopeId);
    return (await calendar.createEvent(eventDetails(details))).id;},
  async update(id,details){const event=await nativeEvent(id);if(!event)throw new Error('An exported event was removed. Synchronize again to restore it.');
    if(event.notes!==details.marker || event.recurrenceRule)throw new Error('An exported calendar entry was edited. Your personal changes were kept; synchronize again to restore work.');
    await event.update(eventDetails(details));},
  async remove(id,marker){const event=await nativeEvent(id);if(event && event.notes===marker && !event.recurrenceRule)await event.delete();},
};

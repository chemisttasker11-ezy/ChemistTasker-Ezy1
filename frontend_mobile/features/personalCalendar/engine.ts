import type { personalCalendar, PersonalCalendarStatus } from '@chemisttasker/shared-core';
import { combineWindow, eventMarker, managedKey, privateBusyIntervals, synchronizationWindow, verifiedWork,
  type CalendarState, type NativeCalendar, type DeviceCalendarEvent } from './model';

type CalendarApi = typeof personalCalendar;
export interface CalendarEngineDependencies {
  accountId: number;
  native: NativeCalendar;
  api: CalendarApi;
  load(): Promise<CalendarState>;
  save(state: CalendarState): Promise<void>;
  current(): boolean;
  online(): Promise<boolean>;
  now(): number;
  uuid(): string;
}
export function createCalendarEngine(deps: CalendarEngineDependencies) {
  let pending: Promise<unknown> | null = null;
  const guard = () => { if (!deps.current()) throw new Error('Calendar operation cancelled after the account changed.'); };
  const save = async (state: CalendarState) => { guard(); await deps.save(state); guard(); };
  const statusGuard = (status: PersonalCalendarStatus) => {
    guard(); if (status.account_id!==deps.accountId) throw new Error('Calendar response belongs to a different account.');
    return status;
  };
  const exclusive = <T,>(operation:()=>Promise<T>):Promise<T> => {
    if (pending) return Promise.reject(new Error('A calendar update is already running.'));
    const running = Promise.resolve().then(operation).catch(async failure=>{
      // Persist an actionable, content-free message while still holding the
      // engine lock. The foreground gate cannot race a newer consent write.
      if(deps.current())try{const state=await deps.load();state.lastError='Calendar synchronization needs attention. Open Personal calendar to retry.';await save(state);}catch{/* Preserve the original operation failure. */}
      throw failure;
    }); pending=running;
    return running.finally(()=>{ if(pending===running)pending=null; });
  };
  const requireOnline = async () => { guard(); const online=await deps.online();guard();if(!online)throw new Error('Calendar synchronization needs a connection. Existing work and busy times were kept.'); };

  async function cleanup(state: CalendarState) {
    const native=deps.native;
    if (!await native.permission()) return false;
    guard();
    const byId = new Map<string,DeviceCalendarEvent>();
    // The recovery window captures the operation before any native creation;
    // a lost native response can therefore be discovered on the next run.
    if (state.outputCalendarId && state.recoveryWindow) {
      const calendars=await native.calendars();guard();
      if (calendars.some(row=>row.id===state.outputCalendarId)) {
        for(const event of await native.events([state.outputCalendarId],state.recoveryWindow))byId.set(event.id,event);
      }
    }
    for (const id of Object.values(state.events)) {
      guard(); const event=await native.event(id);if(event)byId.set(event.id,event);
    }
    for(const event of byId.values()) {
      guard();if(managedKey(event,state.scopeId))await native.remove(event.id,event.marker!);
    }
    guard();state.events={};state.outputCalendarId=null;state.recoveryWindow=null;
    return true;
  }

  async function disconnectWork(state: CalendarState) {
    state.enabled=false;state.selectedCalendarIds=[];state.pendingConsent=undefined;
    state.pendingDisconnect=!!state.consentId;
    await save(state);
    let remote=false;
    try { if(await deps.online()) {
      guard();
      if(state.consentId) {
        const response=statusGuard(await deps.api.disconnect(deps.accountId,state.deviceId,state.consentId));
        if(!response.revoked)throw new Error('Calendar disconnection could not be confirmed.');
      }
      state.pendingDisconnect=false;remote=true;
    }} catch { guard(); }
    const removed=await cleanup(state);
    state.lastError=(!remote ? 'This device is disconnected. Its saved busy times will be removed when this account reconnects.' : '')
      + (!removed ? ' Restore calendar permission to remove previously exported work, or delete the ChemistTasker work calendar in your calendar app.' : '');
    await save(state);return state;
  }

  async function synchronizeWork() {
    guard();let state=await deps.load();guard();
    if(!state.enabled) {
      if(state.pendingDisconnect || Object.keys(state.events).length || state.outputCalendarId) return disconnectWork(state);
      return state;
    }
    if(!await deps.native.permission()) {
      guard();return disconnectWork(state);
    }
    await requireOnline();
    const status=statusGuard(await deps.api.status(deps.accountId,state.deviceId));
    if(status.revoked || status.consent_id!==state.consentId || status.export_enabled!==state.exportEnabled || status.import_enabled!==state.importEnabled) {
      state.enabled=false;state.lastError='Calendar consent changed. Review settings before reconnecting.';await save(state);
      // Do not revoke a newer consent created on another live app session.
      await cleanup(state);await save(state);return state;
    }
    const window=synchronizationWindow(deps.now());
    const work=state.exportEnabled ? verifiedWork(await deps.api.work(deps.accountId,window.start,window.end),deps.accountId,window) : [];
    guard();
    let busy;
    if(state.importEnabled) {
      const calendars=await deps.native.calendars();guard();
      const ids=state.selectedCalendarIds.filter(id=>id!==state.outputCalendarId);
      if(!ids.length || ids.some(id=>!calendars.some(row=>row.id===id)))throw new Error('A selected calendar is no longer available. Review your selection; previous busy times were kept.');
      busy=privateBusyIntervals(await deps.native.events(ids,window),window);guard();
      statusGuard(await deps.api.sync(state.deviceId,{account_id:deps.accountId,consent_id:state.consentId!,
        sequence:status.sequence+1,window_start:window.start,window_end:window.end,busy}));
    }
    if(state.exportEnabled) {
      guard();state.outputCalendarId=await deps.native.ensureOutputCalendar(state.scopeId,state.outputCalendarId);guard();
      state.recoveryWindow=combineWindow(state.recoveryWindow,window);await save(state);
      const existing=await deps.native.events([state.outputCalendarId],state.recoveryWindow);guard();
      const byId=new Map(existing.map(event=>[event.id,event]));
      for(const id of Object.values(state.events)) {
        guard();if(!byId.has(id)){const found=await deps.native.event(id);if(found)byId.set(id,found);}
      }
      const byKey=new Map<string,DeviceCalendarEvent[]>();
      for(const event of byId.values()) {
        const key=managedKey(event,state.scopeId);if(key)byKey.set(key,[...(byKey.get(key)||[]),event]);
      }
      const desired=new Set(work.map(row=>row.key));
      for(const [key,events] of byKey) {
        for(const event of desired.has(key)?events.slice(1):events) { guard();await deps.native.remove(event.id,event.marker!); }
      }
      for(const key of Object.keys(state.events))if(!desired.has(key))delete state.events[key];
      for(const row of work) {
        guard();
        const details={start:row.start_at,end:row.end_at,timeZone:row.timezone,marker:eventMarker(state.scopeId,row.key)};
        const existing=byKey.get(row.key)?.[0];
        if(existing) { await deps.native.update(existing.id,details);state.events[row.key]=existing.id; }
        else {
          const id=await deps.native.create(state.outputCalendarId,details);
          if(!deps.current()) {
            // A native create may finish after logout. Remove that exact event,
            // never run another operation using the next account's identity.
            await deps.native.remove(id,details.marker).catch(()=>undefined);
            guard();
          }
          state.events[row.key]=id;
        }
        await save(state);
      }
    } else if(state.outputCalendarId || Object.keys(state.events).length) {await cleanup(state);}
    if(state.exportEnabled)state.recoveryWindow=window;
    state.lastSyncAt=new Date(deps.now()).toISOString();state.lastError='';await save(state);return state;
  }

  return {
    sync:()=>exclusive(synchronizeWork),
    disconnect:()=>exclusive(async()=>{guard();return disconnectWork(await deps.load());}),
    connect:(options:{exportEnabled:boolean;importEnabled:boolean;selectedCalendarIds:string[]})=>exclusive(async()=>{
      guard();if(!options.exportEnabled&&!options.importEnabled)throw new Error('Choose at least one calendar direction.');
      if(options.importEnabled&&!options.selectedCalendarIds.length)throw new Error('Choose the calendars whose busy times you want to import.');
      if(!await deps.native.permission())throw new Error('Allow full calendar access in device settings to synchronize.');
      await requireOnline();
      let state=await deps.load();guard();
      if(state.pendingDisconnect)state=await disconnectWork(state);
      const status=statusGuard(await deps.api.status(deps.accountId,state.deviceId));
      const prior=state.pendingConsent;
      const consent=prior && prior.exportEnabled===options.exportEnabled && prior.importEnabled===options.importEnabled
        && JSON.stringify(prior.selectedCalendarIds)===JSON.stringify(options.selectedCalendarIds)
        ? prior : {consentId:deps.uuid(),expectedConsentId:status.consent_id,...options};
      state.pendingConsent=consent;await save(state);
      const response=statusGuard(await deps.api.connect(state.deviceId,{account_id:deps.accountId,consent_id:consent.consentId,
        expected_consent_id:consent.expectedConsentId,export_enabled:consent.exportEnabled,import_enabled:consent.importEnabled}));
      if(response.consent_id!==consent.consentId || response.revoked)throw new Error('Calendar consent could not be confirmed.');
      state={...state,enabled:true,exportEnabled:options.exportEnabled,importEnabled:options.importEnabled,
        selectedCalendarIds:options.importEnabled?options.selectedCalendarIds:[],consentId:response.consent_id,
        pendingConsent:undefined,pendingDisconnect:false,lastError:''};await save(state);
      return synchronizeWork();
    }),
  };
}

/** Native-only posting recovery. A bounded SecureStore record is published only
 * after all of its parts are written. It never contains payment or auth commands. */
export const EXPIRED_POSTING_TTL = 30 * 60 * 1000;
const PREFIX = 'ct.expired.posting.v1';
const HEADER = PREFIX + '.header';
const PART_SIZE = 400;
const MAX_PARTS = 82;
type SecureStorage = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};
export type ExpiredPostingEnvelope = {
  version: 1; owner: number; environment: string; scope: string;
  returnTo: string; expiresAt: number; inputs: unknown;
};
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const only = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).every(k => keys.includes(k));
const str = (v: unknown, max = 32768): v is string => typeof v === 'string' && v.length <= max;
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const uuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const day = (v: unknown): v is string => typeof v === 'string' && /^(?:\d{4}-\d{2}-\d{2})?$/.test(v);
const clock = (v: unknown) => typeof v === 'string' && /^(?:(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.test(v);
const days = (v: unknown) => Array.isArray(v) && v.length <= 7 && v.every(x => Number.isInteger(x) && x >= 0 && x <= 6);
const list = (v: unknown, check: (item: unknown) => boolean) => Array.isArray(v) && v.length <= 1500 && v.every(check);
const strings = 'roleNeeded employmentType description vacancyCount rateType ownerBonus paymentPreference rateWeekday rateSaturday rateSunday ratePublicHoliday rateEarlyMorning rateLateNight ftptPayMode minHourly maxHourly minAnnual maxAnnual superPercent visibility escalationRegion'.split(' ');
const bools = 'singleUserOnly flexibleTiming postAnonymously hasTravel hasAccommodation isUrgent notifyPharmacyStaff notifyFavoriteStaff notifyChainMembers locumSuperIncluded'.split(' ');
const tiers = ['LOCUM_CASUAL','OWNER_CHAIN','REGION','ORG_CHAIN','PLATFORM'];
function validSlot(v: unknown) {
  if (!record(v) || !only(v,['date','startTime','endTime','isRecurring','recurringDays','recurringEndDate'])
    || !day(v.date) || !clock(v.startTime) || !clock(v.endTime) || typeof v.isRecurring !== 'boolean'
    || !days(v.recurringDays) || !(v.recurringEndDate == null || day(v.recurringEndDate))) return false;
  if (v.date && v.recurringEndDate) {
    const span = Date.parse(String(v.recurringEndDate)) - Date.parse(v.date);
    if (!Number.isFinite(span) || Math.abs(span) > 367 * 86400000) return false;
  }
  return true;
}
export function validExpiredPostingInputs(v: unknown): boolean {
  if (!record(v) || !only(v,['site','payload','step','plan','notices','baseline','named','saved','draftWrite','timetable'])
    || !positive(v.site) || !['details','skills','visibility','timetable','payrate','review'].includes(String(v.step))
    || !record(v.payload) || !record(v.plan) || !record(v.timetable)) return false;
  const p = v.payload, plan = v.plan, t = v.timetable;
  if (v.draftWrite !== undefined) {
    const write = v.draftWrite;
    if (!record(write) || !only(write,['id','pharmacy_id','expected_revision','payload']) || !uuid(write.id)
      || write.pharmacy_id !== v.site || typeof write.expected_revision !== 'number' || !Number.isSafeInteger(write.expected_revision)
      || write.expected_revision < 0 || !record(write.payload)) return false;
    const { automaticWidening, ...payload } = write.payload;
    if (automaticWidening !== undefined && (!record(automaticWidening) || !only(automaticWidening,['everyHours'])
      || typeof automaticWidening.everyHours !== 'number' || ![12,24,48].includes(automaticWidening.everyHours)
      || !record(payload.escalationDates) || Object.keys(payload.escalationDates).length)) return false;
    if (!validExpiredPostingInputs({ ...v, draftWrite: undefined, payload })) return false;
  }
  if (!str(p.roleNeeded) || !str(p.employmentType) || p.dedicatedUserId !== null
    || !only(plan,['mode','everyHours']) || !['off','auto','custom'].includes(String(plan.mode))
    || typeof plan.everyHours !== 'number' || ![12,24,48].includes(plan.everyHours)) return false;
  for (const [key,item] of Object.entries(p)) {
    if (strings.includes(key)) { if (!str(item)) return false; }
    else if (bools.includes(key)) { if (typeof item !== 'boolean') return false; }
    else if (['workloadTags','mustHave','niceToHave'].includes(key)) { if (!list(item,x=>str(x,200))) return false; }
    else if (key === 'dedicatedUserId') { if (item !== null) return false; }
    else if (key === 'slots') { if (!list(item,validSlot)) return false; }
    else if (key === 'slotRateRows') {
      if (!list(item,row=>record(row) && only(row,['rate','dirty']) && str(row.rate,128) && typeof row.dirty === 'boolean')) return false;
    } else if (key === 'supportOnShift') {
      if (!list(item,row=>record(row) && only(row,['role','count']) && str(row.role,200)
        && typeof row.count === 'number' && Number.isInteger(row.count) && row.count >= 0 && row.count <= 1000)) return false;
    } else if (key === 'escalationDates') {
      if (!record(item) || !only(item,tiers) || !Object.values(item).every(x=>x === null || x === '' || str(x,80) && Number.isFinite(Date.parse(x)))) return false;
    } else return false;
  }
  if (!Array.isArray(p.slots) || !Array.isArray(p.slotRateRows) || !record(p.escalationDates)) return false;
  if (v.baseline !== undefined && !str(v.baseline)) return false;
  if (v.notices !== undefined && (!record(v.notices) || !only(v.notices,['notifyPharmacyStaff','notifyFavoriteStaff','notifyChainMembers']) || !Object.values(v.notices).every(x=>typeof x === 'boolean'))) return false;
  if (v.saved !== undefined && (!record(v.saved) || !only(v.saved,['id','revision']) || !uuid(v.saved.id) || !positive(v.saved.revision))) return false;
  if (v.named !== undefined && (!record(v.named) || !only(v.named,['id','pharmacyId','name','revision']) || !uuid(v.named.id)
    || v.named.pharmacyId !== v.site || !str(v.named.name,200) || !positive(v.named.revision) || !v.baseline)) return false;
  return only(t,['date','start','end','recurring','recurringDays','recurringEnd','selectedDates','selectedDateTimes'])
    && day(t.date) && clock(t.start) && clock(t.end) && typeof t.recurring === 'boolean'
    && days(t.recurringDays) && day(t.recurringEnd) && list(t.selectedDates,day) && record(t.selectedDateTimes)
    && Object.keys(t.selectedDateTimes).length <= 1500 && Object.entries(t.selectedDateTimes).every(([date,row])=>day(date) && record(row) && only(row,['startTime','endTime']) && clock(row.startTime) && clock(row.endTime));
}
/** Do not retain arbitrary return parameters, checkout IDs or capabilities. */
export function validExpiredPostingRoute(v: unknown): v is string {
  if (!str(v,4096) || /[\\\x00-\x1f#]/.test(v)) return false;
  const [path,query,...rest] = v.split('?');
  if (rest.length || !/^\/(?:owner|organization|admin(?:\/[1-9]\d*)?)\/post-shift$/.test(path)) return false;
  const keys = 'edit pharmacyId pharmacy_id pharmacy copyFromShiftId dates slot_dates date slot_date role_needed role start_time start end_time end visibility employment_type embedded'.split(' ');
  try {
    for (const [key,raw] of new URLSearchParams(query || '')) {
      if (!keys.includes(key) || !/^[a-z0-9_,: -]{0,1000}$/i.test(raw) || (key === 'embedded' && raw === '1')) return false;
    }
    return true;
  } catch { return false; }
}
function validEnvelope(v: unknown, now: number): v is ExpiredPostingEnvelope {
  return record(v) && only(v,['version','owner','environment','scope','returnTo','expiresAt','inputs'])
    && v.version === 1 && positive(v.owner) && str(v.environment,2048) && Boolean(v.environment)
    && str(v.scope,8192) && Boolean(v.scope) && validExpiredPostingRoute(v.returnTo)
    && typeof v.expiresAt === 'number' && Number.isSafeInteger(v.expiresAt)
    && v.expiresAt > now && v.expiresAt <= now + EXPIRED_POSTING_TTL && validExpiredPostingInputs(v.inputs);
}
export function createExpiredPostingStore(storage: SecureStorage, now = Date.now) {
  let tail: Promise<unknown> = Promise.resolve();
  let generation = 0;
  const part = (i: number) => PREFIX + '.' + i;
  const ordered = <T,>(work: () => Promise<T>): Promise<T> => {
    const result = tail.catch(()=>undefined).then(work);
    tail = result.catch(()=>undefined);
    return result;
  };
  async function invalidate() {
    try { await storage.deleteItemAsync(HEADER); }
    catch { await storage.setItemAsync(HEADER,'discarded'); }
  }
  async function eraseParts() {
    await Promise.allSettled(Array.from({length:MAX_PARTS},(_,i)=>storage.deleteItemAsync(part(i))));
  }
  return {
    clear() {
      ++generation;
      return ordered(async()=>{ await invalidate(); await eraseParts(); });
    },
    save(value: ExpiredPostingEnvelope) {
      const stamp = ++generation;
      return ordered(async()=>{
        await invalidate();
        if (stamp !== generation) return false;
        try {
          if (!validEnvelope(value,now())) return false;
          const raw = JSON.stringify(value);
          if (raw.length > 32768) return false;
          // Split by Unicode code point to avoid cutting surrogate pairs.
          const chars = Array.from(raw);
          const chunks = Array.from({length:Math.ceil(chars.length/PART_SIZE)},(_,i)=>chars.slice(i*PART_SIZE,(i+1)*PART_SIZE).join(''));
          if (!chunks.length || chunks.length > MAX_PARTS) return false;
          for (let i=0;i<chunks.length;i++) {
            if (stamp !== generation) return false;
            await storage.setItemAsync(part(i),chunks[i]);
          }
          if (stamp !== generation || value.expiresAt <= now()) return false;
          await storage.setItemAsync(HEADER,JSON.stringify({version:1,parts:chunks.length,length:raw.length}));
          if (stamp !== generation) { await invalidate(); return false; }
          return true;
        } catch {
          await invalidate().catch(()=>undefined);
          return false;
        }
      });
    },
    load() {
      const stamp = generation;
      return ordered(async()=>{
        if (stamp !== generation) return undefined;
        try {
          const raw = await storage.getItemAsync(HEADER);
          if (!raw) return undefined;
          const header: unknown = JSON.parse(raw);
          if (!record(header) || !only(header,['version','parts','length']) || header.version !== 1
            || !positive(header.parts) || header.parts > MAX_PARTS || !positive(header.length) || header.length > 32768) throw Error('Invalid recovery header');
          const parts = await Promise.all(Array.from({length:header.parts},(_,i)=>storage.getItemAsync(part(i))));
          if (stamp !== generation) return undefined;
          if (parts.some(x=>typeof x !== 'string' || Array.from(x).length > PART_SIZE)) throw Error('Incomplete recovery');
          const body = parts.join('');
          if (body.length !== header.length) throw Error('Incomplete recovery');
          const value: unknown = JSON.parse(body);
          if (!validEnvelope(value,now())) throw Error('Invalid recovery');
          return value;
        } catch {
          if (stamp === generation) { await invalidate().catch(()=>undefined); await eraseParts(); }
          return undefined;
        }
      });
    },
    settled: () => tail.then(()=>undefined),
  };
}

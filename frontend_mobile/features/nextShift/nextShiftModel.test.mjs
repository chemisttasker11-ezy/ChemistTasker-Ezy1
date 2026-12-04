import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
const source=readFileSync(new URL('./nextShiftModel.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const timezone={exports:{},Intl};
runInNewContext(ts.transpileModule(readFileSync(new URL('./confirmedShiftTimezone.ts',import.meta.url),'utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,timezone);
const canonical={exports:{},Date,Intl};
runInNewContext(ts.transpileModule(readFileSync(new URL('../../../shared-core/src/domains/shifts/remainingWork.ts',import.meta.url),'utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,canonical);
const scope={exports:{},Date,Intl,Set,Number,String,URLSearchParams,Object,encodeURIComponent,
 require:id=>{
  if(id==='@chemisttasker/shared-core')return canonical.exports;
  assert.equal(id,'./confirmedShiftTimezone');return timezone.exports;
 }};
runInNewContext(js,scope);
const {sanitizeConfirmedShifts,upcomingShifts,calendarEditorUrl,directionsUrl,offlineShiftKey}=scope.exports;
const sample={id:5,roleNeeded:'PHARMACIST',pharmacyDetail:{name:'Test pharmacy',streetAddress:'10 Example St',suburb:'Brisbane',state:'QLD'},assignedOccurrences:[{slotId:9,date:'2027-01-08',startTime:'09:00:00',endTime:'17:00:00',timezone:'Australia/Brisbane'},{slotId:10,date:'2027-01-10',startTime:'09:00',endTime:'17:00',timezone:'Australia/Brisbane'}],hourlyRate:'999.99',lineItems:[{bankAccount:'PRIVATE'}]};
test('worker offline projection is local-time aware and excludes payment details',()=>{
 const rows=sanitizeConfirmedShifts([sample],123);
 assert.equal(rows.length,2);
 assert.deepEqual(Object.keys(rows[0]).sort(),['address','end','pharmacy','role','shiftId','slotId','start','wallStart','wallEnd','timeZone'].sort());
 assert.equal(rows[0].start,'2027-01-07T23:00:00.000Z');
 assert.doesNotMatch(JSON.stringify(rows),/999.99|PRIVATE|bankAccount/);
 assert.equal(sanitizeConfirmedShifts([sample],null).length,0);
});
test('overnight shifts cross midnight; duplicate and impossible dates are rejected',()=>{
 const bad={...sample,assignedOccurrences:[sample.assignedOccurrences[0],sample.assignedOccurrences[0],{slotId:100,date:'2027-01-08',startTime:'19:00',endTime:'08:00',timezone:'Australia/Brisbane'},{slotId:101,date:'2027-02-30',startTime:'10:00',endTime:'11:00',timezone:'Australia/Brisbane'}]};
 const rows=sanitizeConfirmedShifts([bad],7);
 assert.equal(rows.length,2);
 const overnight=rows.find(x=>x.slotId===100);
 assert.equal(overnight.wallEnd,'2027-01-09T08:00:00');
});
test('Sydney DST differs from Queensland and calendar preserves source zone',()=>{
 const s={...sample,pharmacyDetail:{...sample.pharmacyDetail,state:'NSW'},assignedOccurrences:sample.assignedOccurrences.map(o=>({...o,timezone:'Australia/Sydney'}))};
 const rows=sanitizeConfirmedShifts([s],7);
 assert.equal(rows[0].start,'2027-01-07T22:00:00.000Z');
 const cal=new URL(calendarEditorUrl(rows[0]));
 assert.equal(cal.searchParams.get('ctz'),'Australia/Sydney');
 assert.equal(cal.searchParams.get('dates'),'20270108T090000/20270108T170000');
});
test('upcoming order and navigation use safe external destinations',()=>{
 const rows=sanitizeConfirmedShifts([sample],7);
 assert.equal(upcomingShifts(rows,new Date('2027-01-09T00:00:00Z')).length,1);
 assert.match(directionsUrl(rows[0]),/^https:\/\/www\.google\.com\/maps\/dir\//);
});

test('distinct recurring assignments survive even when backed by one template slot',()=>{
 const recurring={...sample,slots:[{id:55,date:'2026-01-01',isRecurring:true,startTime:'09:00',endTime:'17:00'}],assignedOccurrences:[
  {slotId:55,date:'2027-01-08',startTime:'09:00',endTime:'17:00',timezone:'Australia/Brisbane'},
  {slotId:55,date:'2027-01-10',startTime:'10:00',endTime:'18:00',timezone:'Australia/Brisbane'},
 ]};
 const rows=sanitizeConfirmedShifts([recurring],7);
 assert.equal(rows.length,2);
 assert.deepEqual(Array.from(rows,row=>row.wallStart),['2027-01-08T09:00:00','2027-01-10T10:00:00']);
 assert.equal(sanitizeConfirmedShifts([{...recurring,assignedOccurrences:undefined}],7).length,0);
});
test('explicit pharmacy time zone overrides state for regional daylight saving',()=>{
 const broken={...sample,assignedOccurrences:[{slotId:9,date:'2027-01-08',startTime:'09:00',endTime:'17:00',timezone:'Australia/Broken_Hill'}]};
 const rows=sanitizeConfirmedShifts([broken],7);
 assert.equal(rows.length,1);
 assert.equal(rows[0].start,'2027-01-07T22:30:00.000Z');
});

test('distinct occurrence keys avoid collision for repeated slot assignments',()=>{
 const recurring={...sample,assignedOccurrences:[
  {slotId:55,date:'2027-01-08',startTime:'09:00',endTime:'17:00',timezone:'Australia/Brisbane'},
  {slotId:55,date:'2027-01-10',startTime:'10:00',endTime:'18:00',timezone:'Australia/Brisbane'},
 ]};
 const rows=sanitizeConfirmedShifts([recurring],7);
 const keys=rows.map(offlineShiftKey);
 assert.equal(new Set(keys).size,2);
 assert.equal(keys[0],'5:55:2027-01-08T09:00:00');
 assert.equal(keys[1],'5:55:2027-01-10T10:00:00');
});

test('explicit unknown zones retain the booked wall date but never produce an instant or calendar URL',()=>{
 const shifts={...sample,assignedOccurrences:[{...sample.assignedOccurrences[0],displayTimezone:null,
  assignmentId:88,arrivalStampAvailable:true,startTime:'19:00',endTime:'08:00'}]};
 const [row]=sanitizeConfirmedShifts([shifts],7);
 assert.equal(row.wallStart,'2027-01-08T19:00:00');
 assert.equal(row.wallEnd,'2027-01-09T08:00:00');
 assert.equal(row.timeZone,null);
 assert.equal(row.start,null);
 assert.equal(row.end,null);
 assert.equal(row.arrivalStampAvailable,undefined);
 assert.equal(upcomingShifts([row],new Date('2027-01-07T00:00:00Z')).length,0);
 assert.equal(calendarEditorUrl(row),null);
 assert.match(directionsUrl(row),/google\.com/);
});

test('known display zone overrides the legacy serializer zone and state; old clients retain compatibility',()=>{
 const shifts={...sample,assignedOccurrences:[
  {...sample.assignedOccurrences[0],displayTimezone:'Australia/Sydney'},
  {...sample.assignedOccurrences[1],timezone:''},
 ]};
 const rows=sanitizeConfirmedShifts([shifts],7);
 assert.equal(rows[0].start,'2027-01-07T22:00:00.000Z');
 assert.equal(rows[1].start,'2027-01-09T23:00:00.000Z');
});

test('Sydney folds and gaps preserve booked wall rows but never invent either instant',()=>{
 const shifts={...sample,assignedOccurrences:[
  {slotId:20,date:'2030-04-07',startTime:'02:30:20',endTime:'04:00',timezone:'Australia/Sydney'},
  {slotId:21,date:'2030-10-06',startTime:'02:30:40',endTime:'04:00',timezone:'Australia/Brisbane',displayTimezone:'Australia/Sydney'},
  {slotId:22,date:'2030-04-06',startTime:'23:30',endTime:'02:15:35',timezone:'Australia/Brisbane',displayTimezone:'Australia/Sydney'},
  {slotId:23,date:'2030-04-07',startTime:'01:45',endTime:'03:00',timezone:'Australia/Brisbane',displayTimezone:'Australia/Lord_Howe'},
 ]};
 const rows=sanitizeConfirmedShifts([shifts],7);
 assert.equal(rows.length,4);
 const bySlot=new Map(rows.map(row=>[row.slotId,row]));
 assert.equal(bySlot.get(20).wallStart,'2030-04-07T02:30:00');
 assert.equal(bySlot.get(21).wallStart,'2030-10-06T02:30:00');
 assert.equal(bySlot.get(22).wallEnd,'2030-04-07T02:15:00');
 assert.equal(bySlot.get(23).unverifiedTimeZone,'Australia/Lord_Howe');
 assert.equal(upcomingShifts(rows,new Date('2030-01-01')).length,0);
 for(const row of rows){
  assert.equal(row.start,null);
  assert.equal(row.end,null);
  assert.equal(row.timeZone,null);
  assert.equal(calendarEditorUrl(row),null);
  assert.match(directionsUrl(row),/google\.com/);
 }
});

test('verified Sydney, Brisbane and Broken Hill minutes retain supplied seconds and civil overnight rollover',()=>{
 const shifts={...sample,assignedOccurrences:['Australia/Sydney','Australia/Brisbane','Australia/Broken_Hill']
  .map((displayTimezone,index)=>({slotId:index+30,date:'2030-01-08',startTime:'19:30:42',endTime:'08:15:17',
   timezone:'Australia/Perth',displayTimezone}))};
 const rows=sanitizeConfirmedShifts([shifts],7);
 const bySlot=new Map(rows.map(row=>[row.slotId,row]));
 assert.equal(bySlot.get(30).start,'2030-01-08T08:30:42.000Z');
 assert.equal(bySlot.get(31).start,'2030-01-08T09:30:42.000Z');
 assert.equal(bySlot.get(32).start,'2030-01-08T09:00:42.000Z');
 assert.equal(bySlot.get(30).end,'2030-01-08T21:15:17.000Z');
 assert.equal(bySlot.get(31).end,'2030-01-08T22:15:17.000Z');
 assert.equal(bySlot.get(32).end,'2030-01-08T21:45:17.000Z');
 assert.equal(bySlot.get(32).wallEnd,'2030-01-09T08:15:00');
});

import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const fixture = window;
const scenario = new URLSearchParams(location.search).get('scenario');
const preflight = scenario?.startsWith('preflight-');
const preflightReads = {};
const cover = scenario?.startsWith('cover-');
const coverWorker = scenario?.startsWith('cover-worker-');
const publication = scenario?.startsWith('publication-');
const inspection = scenario?.startsWith('inspection-');
const inspectionClock = scenario?.includes('-clock-');
const inspectionInstants = [
  ['First autumn hour', '2027-04-03T15:30:00Z'],
  ['Second autumn hour', '2027-04-03T16:30:00Z'],
  ['Before spring jump', '2027-10-02T15:59:00Z'],
  ['After spring jump', '2027-10-02T16:00:00Z'],
  ['Summer midnight', '2026-12-03T13:30:00Z'],
];
const exactPharmacyTimeField = pharmacy => scenario?.endsWith('-absent') ? {} :
  { pharmacy_timezone: scenario?.endsWith('-invalid') ? '+10:00' :
    scenario?.endsWith('-null') ? null : pharmacy === 12 ? 'Australia/Brisbane' : 'Australia/Sydney' };
const inspectionInstant = instant => scenario?.endsWith('-wall') ? instant.slice(0,-1) : instant;
const site = 11;
const user = { id: coverWorker ? 78 : 77, role: coverWorker ? 'PHARMACIST' : 'PHARMACY_MANAGER', is_mobile_verified: true };
const auth = { user, hasCapability: (permission, pharmacyId) => !coverWorker && permission === 'MANAGE_ROSTER' && (pharmacyId === site || (cover || preflight) && pharmacyId === 12) };
let workspace = { workspace: 'internal', selectedPharmacyId: scenario === 'no-site' ? null : ((cover || preflight) && !coverWorker || scenario?.endsWith('-brisbane') && inspectionClock) ? 12 : site,
  selectedPharmacyName: ((cover || preflight) && !coverWorker || scenario?.endsWith('-brisbane') && inspectionClock) ? 'Synthetic Brisbane Pharmacy' : 'Synthetic Sydney Pharmacy', isLoading: false };
export const useAuth = () => auth;
const workspaceListeners = new Set();
const subscribeWorkspace = fn => { workspaceListeners.add(fn); return () => workspaceListeners.delete(fn); };
const snapshotWorkspace = () => workspace;
export const useWorkspace = () => useSyncExternalStore(subscribeWorkspace, snapshotWorkspace);
fixture.selectInspectionPharmacy = () => {
  workspace = {...workspace, selectedPharmacyId: 12, selectedPharmacyName: 'Synthetic Brisbane Pharmacy'};
  workspaceListeners.forEach(fn => fn());
};
export const getSessionGeneration = () => 1;
const response = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const assignment = { id: 311, assignment_id: 311, worker_name: 'Taylor Fixture',
  user_detail: { first_name: 'Taylor', last_name: 'Fixture' }, role: 'PHARMACIST', shift_id: 61, slot_id: 71,
  slot_date: '2027-01-13', start_time: '09:15:00', end_time: '12:45:00',
  slot_detail: { start_time: '09:15:00', end_time: '12:45:00' }, shift_detail: {pharmacy:site}, is_published_roster:true,
  planned_breaks: [{kind:'PAID',minutes:10,start_time:'10:30:00'}] };
const readPaths = new Set(['/api/v1/attendance/roster/period/', '/api/v1/roster-owner/',
  '/api/v1/roster-shifts/list-open-shifts/', '/api/v1/worker-shift-requests/', '/api/v1/roster-owner/members-for-roster/']);
fixture.calls = [];
fixture.unexpected = [];
let releasePublicationRead;
fixture.finishPublicationRead = () => releasePublicationRead?.();
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET';
  const query = Object.fromEntries(url.searchParams);
  const key = url.pathname;
  fixture.calls.push({ method, path:key, query });
  if (scenario?.startsWith('preflight-calendar-')) {
    const authorised = url.origin === 'https://fixture.invalid' && method === 'GET'
      && new Headers(options.headers).get('Authorization') === 'Bearer synthetic-only';
    if (authorised && key === '/api/v1/attendance/roster/period/' && query.pharmacy_id === '11'
        && Object.keys(query).length === 2) {
      const entry = location.pathname === '/manager/roster/calendar';
      const attempts = preflightReads[location.pathname] = (preflightReads[location.pathname] ?? 0) + 1;
      if (entry && !['2031-02-03','2031-02-10'].includes(query.week_start)) {
        fixture.unexpected.push(fixture.calls.at(-1));
        return response(500, { detail:'Unexpected roster calendar week' });
      }
      if (entry && scenario === 'preflight-calendar-denied') return response(403, { detail:'Synthetic private diagnostic' });
      if (entry && attempts === 1) return response(503, { detail:'Synthetic private diagnostic' });
      const wrong = entry && attempts === 2;
      const empty = query.week_start === '2031-02-10';
      return response(200, {
        period_id:101, pharmacy_id:wrong ? 12 : 11, week_start:query.week_start, status:'PUBLISHED',
        pharmacy_name:'Harbour Fixture Pharmacy', draft_revision:1, total_assignments:empty ? 0 : 1,
        assignments:empty ? [] : [{...assignment, slot_date:'2031-02-04',
          worker_name:wrong ? 'Other Pharmacy Synthetic Worker' : 'Harbour Pharmacy Synthetic Worker'}], vacant_slots:[],
      });
    }
    fixture.unexpected.push(fixture.calls.at(-1));
    return response(500, { detail:'Unexpected roster calendar fixture request' });
  }
  if (preflight) {
    const route = location.pathname;
    const allowedRead = url.origin === 'https://fixture.invalid' && method === 'GET'
      && new Headers(options.headers).get('Authorization') === 'Bearer synthetic-only'
      && query.pharmacy_id === (scenario === 'preflight-tools-default' ? '12' : '11');
    if (allowedRead && scenario.startsWith('preflight-tools-') && route.endsWith('/shift-editor')
      && key === '/api/v1/roster-owner/members-for-roster/' && query.role === 'PHARMACIST') {
      return response(200, [{id:181,user:211,role:'PHARMACIST',user_detail:{ first_name:'Harbour Fixture',last_name:'Pharmacist' }}]);
    }
    if (allowedRead && scenario.startsWith('preflight-staffing-') && key === '/api/v1/attendance/roster/templates/') {
      const attempts = preflightReads.templates = (preflightReads.templates ?? 0) + 1;
      if (scenario === 'preflight-staffing-denied') return response(403, { detail:'Synthetic private roster diagnostic' });
      if (scenario === 'preflight-staffing-linked' && attempts === 1) return response(200, {results:null});
      return response(200, scenario === 'preflight-staffing-empty' ? [] : [{
        id:526, pharmacy_id:11, name:'Harbour Fixture Template', total_slots:4,
        created_at:'2031-01-14T01:00:00Z', updated_at:'2031-01-14T01:00:00Z',
      }]);
    }
    if (allowedRead && key === '/api/v1/attendance/roster/period/') {
      const attempts = preflightReads[route] = (preflightReads[route] ?? 0) + 1;
      const entry = route === '/manager/roster/validate' || route === '/manager/roster/publish';
      if (entry && query.week_start !== '2031-02-03') {
        fixture.unexpected.push(fixture.calls.at(-1));
        return response(500, {detail:'Unexpected preflight week'});
      }
      if (entry && scenario === 'preflight-denied') return response(403, {detail:'Synthetic private roster diagnostic'});
      if (entry && scenario === 'preflight-linked' && attempts === 1 && route.endsWith('/validate')) {
        return response(503, {detail:'Synthetic private roster diagnostic'});
      }
      if (entry && scenario === 'preflight-linked' && attempts === 2 && route.endsWith('/validate')) {
        await new Promise(resolve => { fixture.finishPreflightRead = resolve; });
      }
      const copy = route.endsWith('/copy-week');
      const editor = route.endsWith('/shift-editor');
      if (editor && scenario === 'preflight-tools-denied') return response(403, {detail:'Synthetic private roster diagnostic'});
      if (copy && scenario === 'preflight-tools-linked' && attempts === 1) return response(503, {detail:'Synthetic private roster diagnostic'});
      const wrongWeek = (entry && scenario === 'preflight-linked' && route.endsWith('/publish')
        || editor && scenario === 'preflight-tools-linked') && attempts === 1;
      const periodMissing = entry && scenario === 'preflight-empty' || copy && scenario === 'preflight-tools-empty';
      const staff = route.endsWith('/staff');
      const templates = route.endsWith('/templates');
      const nextWeek = query.week_start === '2031-02-10';
      if (staff && scenario === 'preflight-staffing-linked' && attempts === 1) {
        return response(503, {detail:'Synthetic private roster diagnostic'});
      }
      if ((staff || templates || copy || editor && scenario !== 'preflight-tools-default')
        && !(query.week_start === '2031-02-03' || staff && nextWeek)) {
        fixture.unexpected.push(fixture.calls.at(-1));
        return response(500, {detail:'Unexpected staff/template week'});
      }
      const candidate = query.week_start === '2031-02-03' || staff && nextWeek;
      return response(200, {
        period_id:periodMissing ? null : candidate ? 221 : 101, pharmacy_id:Number(query.pharmacy_id),
        pharmacy_name:query.pharmacy_id === '12' ? 'Synthetic Brisbane Pharmacy' : 'Harbour Fixture Pharmacy',
        week_start:wrongWeek ? '2031-02-10' : query.week_start,
        status:periodMissing || candidate && !wrongWeek ? 'DRAFT' : 'PUBLISHED',
        draft_revision:3,
        total_assignments:periodMissing || staff && nextWeek ? 0 : candidate ? 2 : 1,
        assignments:periodMissing || staff && nextWeek ? [] : [assignment], vacant_slots:[],
      });
    }
    fixture.unexpected.push(fixture.calls.at(-1));
    return response(500, { detail:'Unexpected publication entry fixture request' });
  }
  if (cover) {
    const authorised = url.origin === 'https://fixture.invalid' && method === 'GET'
      && new Headers(options.headers).get('Authorization') === 'Bearer synthetic-only';
    if (authorised && !coverWorker && key === '/api/v1/attendance/roster/period/' && query.pharmacy_id === '11') {
      return response(200,{period_id:101,pharmacy_id:11,week_start:query.week_start,status:'PUBLISHED',
        total_assignments:1,assignments:[assignment],vacant_slots:[]});
    }
    if (authorised && !coverWorker && key === '/api/v1/worker-shift-requests/' && query.pharmacy === '11') {
      const attempt = fixture.calls.filter(call => call.path === key).length;
      if (scenario === 'cover-manager-denied') return response(403, { detail:'Fixture authority diagnostic' });
      if (scenario === 'cover-manager-retry' && attempt === 1) return response(503, { detail:'Fixture transport diagnostic' });
      if (scenario === 'cover-manager-retry' && attempt === 2) await new Promise(resolve => { fixture.finishCoverRead = resolve; });
      return response(200, scenario === 'cover-manager-empty' ? [] : [{ id:314, requester_name:'Harbour Fixture Worker',
        status:'PENDING', slot_date:'2027-01-13', start_time:'09:15:00', end_time:'12:45:00', role:'PHARMACIST' }]);
    }
    if (authorised && key === '/api/v1/attendance/roster/team-cover/' && query.pharmacy_id === '11') {
      const attempt = fixture.calls.filter(call => call.path === key).length;
      if (scenario === 'cover-worker-denied') return response(403, { detail:'Fixture authority diagnostic' });
      const invalid = scenario === 'cover-worker-retry' && attempt === 1;
      return response(200, { pharmacy_id:11, pharmacy_name:'Harbour Fixture Pharmacy',
        can_manage:!coverWorker, worker_publication_enabled:false,
        requests:invalid ? null : scenario === 'cover-manager-empty' ? [] : [{
          id:314, assignment_id:311, requester_name:'Harbour Fixture Worker', kind:'COVER', own:false, status:'PENDING',
          date:'2027-01-13', start_time:'09:15:00', end_time:'12:45:00', role:'PHARMACIST', timezone:'Australia/Sydney',
          team_visible:false, can_invite:false, can_respond:coverWorker, note:null, candidates:[],
          invitations:[{ id:55,target_id:78,target_name:'Cover Fixture Colleague', status:'INVITED',consent_current:false }],
        }],
      });
    }
    if (authorised && coverWorker && key === '/api/v1/attendance/roster/team-cover/314/') {
      return response(200, { request_id:314, version:'fixture-read', response:null,
        snapshot:{ pharmacy_id:11, pharmacy_name:'Harbour Fixture Pharmacy', date:'2027-01-13',
          start_time:'09:15:00', end_time:'12:45:00', timezone:'Australia/Sydney', role:'PHARMACIST',
          terms:{ employment_type:'CASUAL', rates:{ weekday:'62.50' } } } });
    }
    if (authorised && coverWorker && key === '/api/v1/roster-worker/pharmacies/') return response(200, []);
    fixture.unexpected.push(fixture.calls.at(-1));
    return response(500, { detail:'Unexpected cover fixture request' });
  }
  if (inspection) {
    const pharmacy = workspace.selectedPharmacyId;
    const session = new Headers(options.headers).get('Authorization');
    if (url.origin === 'https://fixture.invalid' && method === 'GET' && session === 'Bearer synthetic-only') {
      const reads = fixture.calls.filter(row=>row.path===key&&row.query.pharmacy_id===query.pharmacy_id).length;
      if (key === '/api/v1/attendance/roster/period/' && Number(query.pharmacy_id) === pharmacy) {
        if (scenario === 'inspection-audit-direct') return response(503,{ detail:'Private weekly diagnostic' });
        return response(200,{period_id:scenario==='inspection-ack-unpublished'?null:pharmacy===12?102:101,pharmacy_id:pharmacy,
          week_start:query.week_start,status:scenario==='inspection-ack-unpublished'?'DRAFT':'PUBLISHED'});
      }
      if (key === '/api/v1/attendance/roster/audits/' && Number(query.pharmacy_id) === pharmacy) {
        const row = { id:441, action_type:'ROSTER_PUBLISHED', performed_by: pharmacy===11?'Sydney fixture manager':'Brisbane fixture manager',
          target_user:null,created_at:'2027-01-13T01:15:00Z' };
        if ((scenario === 'inspection-audit-scope' || scenario === 'inspection-audit-clock-scope') && pharmacy===11)
          await new Promise(resolve => { fixture.releaseInspectionRead = resolve; });
        if (scenario === 'inspection-audit-denied') return response(403,{ detail:'Private audit authority diagnostic' });
        if (scenario === 'inspection-audit-malformed' && reads===1) return response(200,{unavailable:true});
        const items = inspectionClock && !scenario.endsWith('-scope')
          ? inspectionInstants.map(([name,time], index)=>({...row,id:441+index,performed_by:name,created_at:inspectionInstant(time)}))
          : [row];
        return response(200,{...(inspectionClock ? exactPharmacyTimeField(pharmacy) : {}),
          audits:scenario==='inspection-audit-empty'?[]:items});
      }
      if (key === `/api/v1/attendance/roster/acknowledgements/${pharmacy===12?102:101}/`) {
        if (scenario === 'inspection-ack-clock-scope' && pharmacy===11)
          await new Promise(resolve => { fixture.releaseInspectionRead = resolve; });
        if (scenario==='inspection-ack-retry'&&reads===1) return response(503,{detail:'Private acknowledgement diagnostic'});
        if (scenario==='inspection-ack-malformed'&&reads===1) return response(200,{period_id:101,workers:null});
        const workers = inspectionClock && !scenario.endsWith('-scope') ?
          [
            ...inspectionInstants.map(([name,time],index)=>({id:411+index,name,is_acknowledged:true,acknowledged_at:inspectionInstant(time)})),
            {id:421,name:'Drew fixture',is_acknowledged:false,acknowledged_at:null},
          ] : [
            {id:411,name:inspectionClock && pharmacy===12 ? 'Brisbane fixture worker' : 'Jordan fixture',is_acknowledged:true,acknowledged_at:'2027-01-13T01:15:00Z'},
            {id:412,name:'Drew fixture',is_acknowledged:false,acknowledged_at:null},
          ];
        return response(200,{period_id:pharmacy===12?102:101, status:'PUBLISHED',
          ...(inspectionClock ? exactPharmacyTimeField(pharmacy) : {}),
          total_workers:workers.length,acknowledged_count:workers.length-1,pending_count:1,workers});
      }
    }
    fixture.unexpected.push(fixture.calls.at(-1));
    return response(500,{detail:'Unexpected inspection request'});
  }
  // Only the explicitly selected synthetic publication scenarios permit this exact in-memory command.
  if (publication && url.origin === 'https://fixture.invalid' && method === 'POST'
      && key === '/api/v1/attendance/roster/shift/republish/') {
    const body = JSON.parse(options.body);
    fixture.calls.at(-1).body = body;
    if (body.slot_id !== 71 || body.notify !== 'none' || fixture.calls.filter(row => row.method === 'POST').length !== 1) {
      fixture.unexpected.push(fixture.calls.at(-1));
      return response(500, { detail: 'Unexpected publication fixture request' });
    }
    throw new TypeError('Synthetic transport stopped before the confirmation arrived');
  }
  if (url.origin !== 'https://fixture.invalid' || method !== 'GET' || scenario === 'no-site' || !readPaths.has(key)
      || Number(query.pharmacy_id ?? query.pharmacy) !== site) {
    fixture.unexpected.push(fixture.calls.at(-1));
    return response(500, { detail: 'Unexpected roster fixture request' });
  }
  const attempt = fixture.calls.filter(x => x.path === key).length;
  if (publication && key.endsWith('/period/')) {
    if (attempt === 2) await new Promise(resolve => { releasePublicationRead = resolve; });
    if (attempt > 1 && scenario === 'publication-denied') return response(403, { detail: 'Synthetic private denial diagnostic' });
    const published = scenario === 'publication-lost' && attempt > 1;
    return response(200, { period_id:101, pharmacy_id:published && attempt === 2 ? 12 : site,
      week_start:query.week_start, status:'PUBLISHED', draft_revision:2, total_assignments:1,
      assignments:[{...assignment, date: '2027-01-13',
        worker_name: published && attempt === 2 ? 'Wrong pharmacy private row' : 'Taylor Fixture',
        cover_released_at:'2027-01-10T08:00:00+11:00', is_unpublished:!published}], vacant_slots:[] });
  }
  if (scenario === 'forbidden' && (key.endsWith('/period/') || key.endsWith('/roster-owner/')))
    return response(403, { detail:'Internal fixture authorization diagnostic' });
  if (scenario === 'retry' && attempt === 1 && (key.endsWith('/period/') || key.endsWith('/roster-owner/')))
    return response(503, { detail:'Internal fixture connection diagnostic' });
  if (key.endsWith('/period/'))
    return response(200, { period_id:101, status:'PUBLISHED', draft_revision:2, total_assignments:1,
        assignments:scenario === 'empty' ? [] : [assignment], vacant_slots:[] });
  if (key.endsWith('/roster-owner/'))
    return response(200, {results:scenario === 'empty' ? [] : [assignment], next:null});
  return response(200, []);
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL:'https://fixture.invalid/api/v1', getSessionGeneration, getToken:async () => 'synthetic-only', fetchImpl:transport });

import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';

const scenario = new URLSearchParams(location.search).get('scenario') ?? 'open';
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => identity;
const isOtherStaff = scenario === 'application-otherstaff';
const explorerCentre = scenario === 'explorer-centre';
const isExplorer = explorerCentre || scenario === 'application-explorer-community';
const worker = { id: isOtherStaff ? 72 : isExplorer ? 73 : 71,
  role: isOtherStaff ? 'OTHER_STAFF' : isExplorer ? 'EXPLORER' : 'PHARMACIST', is_mobile_verified: true, email: 'fixture-worker@example.invalid' };
const applicationScenario = scenario.startsWith('application-');
let identity = { user: (applicationScenario || explorerCentre) && sessionStorage.fixtureSignedIn === '1' ? worker : null, identityGeneration: 1 };
const hasCapability = () => false;
export function useAuth() {
  return { ...useSyncExternalStore(subscribe, snapshot), hasCapability, isLoading: false, expiredSession: null,
    loginWithCredentials: fakeCredentialCheck };
}
async function fakeCredentialCheck(email, password) {
  if (email !== worker.email || password !== 'synthetic-only') throw new Error('Unexpected fixture login');
  window.loginAttempts++;
  identity = { user: worker, identityGeneration: identity.identityGeneration + 1 };
  listeners.forEach(fn => fn());
  return { user: worker, generation: identity.identityGeneration };
}
const workspace = { isLoading: false, selectedPharmacyId: null, canUsePlatform: true, workspace: 'platform' };
export const useWorkspace = () => workspace;
export const useOptionalAdminWorkspace = () => null;
export const getSessionGeneration = () => identity.identityGeneration;
export const getExpiredPostingDestination = () => null;
export const getBiometricAvailability = async () => ({ available: false, label: 'biometrics' });
export const getSavedBiometricUser = async () => null;
export const authenticateWithBiometrics = async () => false;
export const disableBiometricLogin = async () => {};
export const enableBiometricLogin = async () => {};
export const nativeIdentityTransport = {};
export const getOwnerSetupStatus = async () => ({ nextPath: null });

export const token = '837c52a2-c53a-4361-8983-c34576998734';
const shift = { id: 314, visibility: 'PLATFORM', role_needed: 'PHARMACIST', role_label: 'Pharmacist',
  description: 'Fixture evening dispensary cover', employment_type: 'LOCUM', rate_type: 'FIXED', fixed_rate: 70,
  pharmacy_detail: { name: 'Bayside Mock Pharmacy', suburb: 'Seaview Fixture', state: 'QLD' },
  slots: [{ id: 758, date: '2099-01-02', start_time: '15:00:00', end_time: '20:00:00', rate: 70 }],
  can_apply: true, status: 'OPEN' };
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const emptyBoard = { results: [], count: 0, next: null };
const selectedApplicationShift = { ...shift, id: 817, single_user_only: true,
  can_apply: scenario !== 'application-denied',
  role_needed: isOtherStaff ? 'ASSISTANT' : shift.role_needed,
  role_label: isOtherStaff ? 'Assistant' : shift.role_label,
  pharmacy_detail: { ...shift.pharmacy_detail, name: 'Riverside Fixture Pharmacy' },
  slots: [{ ...shift.slots[0], id: 957, date:'2099-01-05' }] };
const applicationBoard = { results: [shift, selectedApplicationShift], count:2, next:null };
const applicationPosts = [];
window.applicationPosts = applicationPosts;
const savedInterests = () => JSON.parse(sessionStorage.fixtureApplicationInterests ?? '[]');
const applicationWrite = options => {
  const body = JSON.parse(options.body);
  applicationPosts.push(body);
  if (scenario === 'application-denied' || JSON.stringify(body) !== '{"slot_id":null}') {
    window.unexpected.push({ action:'invalid application', body });
    return json(403, { detail:'Internal refusal must not appear as an accepted application.' });
  }
  return new Promise(resolve => {
    window.finishApplicationPost = (persist = true) => {
      window.finishApplicationPost = undefined;
      if (!persist) return resolve(json(503, { detail:'Could not send your application. Try again.' }));
      const records = [{ id:2501, shift:selectedApplicationShift.id, slot:null, user:worker.id }];
      sessionStorage.fixtureApplicationInterests = JSON.stringify(records);
      resolve(json(201, records));
    };
  });
};
const openBoard = { results: [shift], count: 1, next: null };
const explorerShift = { ...shift, id: 931, role_needed: 'EXPLORER', role_label: 'New to Pharmacy',
  pharmacy_detail: { ...shift.pharmacy_detail, name: 'Harbour Fixture Pharmacy' } };
const explorerBoard = { results: [explorerShift], count: 1, next: null };
let explorerCentreReads = 0;
let boardReads = 0;
function publicBoard(url) {
  if (applicationScenario) return json(200, applicationBoard);
  boardReads++;
  const search = url.searchParams.get('search');
  if (scenario === 'board-default') {
    if (boardReads === 2) {
      return new Promise(resolve => {
        window.finishBoardRefresh = () => resolve(json(503, { detail: 'Try again in a moment.' }));
      });
    }
    if (boardReads === 3) return json(200, { unexpected: 'not a shift list' });
    if (boardReads > 3) return json(200, openBoard);
  }
  if (scenario === 'board-filtered') {
    if (search === 'stale') {
      return new Promise(resolve => {
        window.finishStaleBoardSearch = () => resolve(json(200, { ...openBoard, results: [
          { ...shift, id: 997, pharmacy_detail: { ...shift.pharmacy_detail, name: 'Outdated Fixture Pharmacy' } },
        ] }));
      });
    }
    return json(200, search || url.searchParams.has('roles') ? emptyBoard : openBoard);
  }
  return json(200, emptyBoard);
}
window.calls = []; window.unexpected = []; window.loginAttempts = 0;
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET', auth = new Headers(options.headers).get('Authorization') === 'Bearer synthetic-worker';
  window.calls.push({ method, path: url.pathname, query: Object.fromEntries(url.searchParams), auth });
  if (url.origin === 'https://fixture.invalid' && applicationScenario && auth && method === 'POST'
    && url.pathname === '/api/v1/shifts/817/express_interest/') return applicationWrite(options);
  if (url.origin === 'https://fixture.invalid' && method === 'GET') {
    if (url.pathname === '/api/v1/view-shared-shift/' && url.searchParams.get('token') === token) {
      if (!auth && scenario === 'denied') return json(403, { code: 'shared_shift_login_required', detail: 'Fixture private diagnostic' });
      return scenario === 'denied' ? json(404, { detail: 'Fixture private diagnostic' }) : json(200, shift);
    }
    if (explorerCentre && auth) {
      if (url.pathname === '/api/v1/public-shifts/') {
        if (++explorerCentreReads === 1) return json(503, { detail:'Synthetic internal diagnostic' });
        if (explorerCentreReads === 2) return new Promise(resolve => {
          window.finishExplorerBoardRetry = () => resolve(json(200, explorerBoard));
        });
        return json(200, explorerBoard);
      }
      if (url.pathname === '/api/v1/public-job-board/') return json(200, explorerBoard);
      if (url.pathname === '/api/v1/shifts/931/') return json(200, explorerShift);
      if (url.pathname === '/api/v1/explorer/onboarding/me/') return json(200, { verified:true });
      if (url.pathname === '/api/v1/shift-saved/') return json(200, []);
    }
    if (url.pathname === '/api/v1/public-job-board/' && !auth) return publicBoard(url);
    if (applicationScenario && auth && url.pathname === '/api/v1/shifts/817/') {
      return isExplorer ? json(403, {detail:'Internal community shift refusal'}) : json(200, selectedApplicationShift);
    }
    if (applicationScenario && auth && url.pathname === '/api/v1/shift-interests/') return json(200, savedInterests());
    if (auth && url.pathname === '/api/v1/shifts/314/') return json(200, shift);
    if (auth && ['/api/v1/dashboard/pharmacist/', '/api/v1/pharmacist/onboarding/me/', '/api/v1/shifts/counter-offers-batch/'].includes(url.pathname)) return json(200, {});
    if (auth && ['/api/v1/shift-interests/', '/api/v1/shift-rejections/', '/api/v1/shift-offers/'].includes(url.pathname)) return json(200, []);
  }
  window.unexpected.push({ method, path: url.pathname });
  return json(500, { detail: 'Unexpected fixture request' });
};
configureApi({ baseURL: 'https://fixture.invalid/api/v1', fetchImpl: transport, getToken: async () => identity.user ? 'synthetic-worker' : null, getSessionGeneration });

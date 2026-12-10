import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario = new URLSearchParams(location.search).get('scenario') ?? 'healthy';
const roleKey = location.pathname.split('/')[1];
const role = { explorer: 'EXPLORER', pharmacist: 'PHARMACIST', otherstaff: 'OTHER_STAFF' }[roleKey];
let generation = 1;
let scope = { user: { id: 77, role: scenario === 'wrong-role' ? 'OWNER' : role }, isLoading: false, identityGeneration: 1 };
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => scope;
const emit = () => {scope = {...scope}; listeners.forEach(fn => fn());};
export const useAuth = () => useSyncExternalStore(subscribe, snapshot);
export const getSessionGeneration = () => generation;
export const watchSessionGeneration = subscribe;
window.beginBioSwitch = () => { generation++; emit(); };
window.commitBioSwitch = () => {
  scope = { user: { id: 88, role }, identityGeneration: generation, isLoading: false };
  emit();
};
window.bioCalls = []; window.bioUnexpected = [];
let releaseOld, releaseRetry, releaseSecond, releasePicker, releaseSave;
const heldOld = new Promise(resolve => { releaseOld = resolve; });
const heldRetry = new Promise(resolve => { releaseRetry = resolve; });
const heldSecond = new Promise(resolve => { releaseSecond = resolve; });
const heldSave = new Promise(resolve => { releaseSave = resolve; });
window.releaseOld = releaseOld;
window.releaseRetry = releaseRetry;
window.releaseSecond = releaseSecond;
window.releaseSave = releaseSave;
window.fixturePicks = 0;
window.fixturePicksHeld = scenario === 'hold-picker';
window.fixturePickerGate = new Promise(resolve => { releasePicker = resolve; });
window.releasePicker = releasePicker;
let formReads = 0;
const baseURL = 'https://fixture.invalid/api/v1';
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET', id = scope.user.id;
  const authorised = new Headers(options.headers).get('Authorization') === 'Bearer synthetic-' + id;
  const entry = { method, path: url.pathname, id, authorised };
  window.bioCalls.push(entry);
  if (url.origin === 'https://fixture.invalid' && authorised && url.pathname === `/api/v1/${roleKey}/onboarding/me/`) {
    if (method === 'GET') {
      formReads++;
      if (scenario === 'denied') return json(403, { detail: 'Synthetic private server detail' });
      if (scenario === 'temporary' && formReads === 1) return json(503, { detail: 'Synthetic private server detail' });
      if (scenario === 'temporary' && formReads === 2) await heldRetry;
      if (scenario === 'invalid' && formReads === 1) return json(200, null);
      if (scenario === 'switch' && id === 77) await heldOld;
      if ((scenario === 'draft-switch' || scenario === 'hold-save' || scenario === 'hold-picker') && id === 88) await heldSecond;
      return json(200, scenario === 'empty' ? {} : { short_bio: id === 77 ? 'First account bio' : 'Second account bio',
        resume: (id === 77 || scenario === 'healthy') ? 'https://fixture.invalid/synthetic-first-resume.pdf' : null,
        indemnity_status: 'shown', indemnity_insurer: id === 77 ? 'First account cover' : 'Second account cover' });
    }
    if (method === 'PATCH' && (scenario === 'save' || scenario === 'hold-save') && options.body instanceof FormData) {
      entry.payload = Object.fromEntries(options.body.entries());
      if (scenario === 'hold-save') await heldSave;
      return json(200, { short_bio: entry.payload.short_bio, resume: null });
    }
  }
  window.bioUnexpected.push(entry);
  return json(500, { detail: 'Unexpected Bio fixture request' });
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL, fetchImpl: transport, getToken: async () => 'synthetic-' + scope.user.id, getSessionGeneration });

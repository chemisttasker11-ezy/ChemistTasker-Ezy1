import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const fixture = window;
const persona = location.pathname.split('/')[1];
const scenario = new URLSearchParams(location.search).get('scenario');
const denied = scenario === 'denied' || scenario === 'denied-history';
const role = persona === 'owner' ? 'OWNER' : persona === 'organization' ? 'ORG_ADMIN' : 'PHARMACIST';
const id = persona === 'owner' ? 7 : persona === 'organization' ? 8 : 9;
const user = { id: 47, role, memberships: persona === 'organization' ? [{ organization_id: 18, role: 'ORG_ADMIN', capabilities: ['manage_roster'] }] : [] };
const auth = { user, hasCapability: (capability, pharmacyId) => capability === 'MANAGE_ROSTER' && pharmacyId === id && !denied };
const workspace = { workspace: 'internal', canUsePlatform: true, selectedPharmacyId: id, isLoading: false };
const waitingAdmin = { activePharmacyId: null, isLoading: true };
const readyAdmin = { activePharmacyId: id, isLoading: false };
let admin = scenario === 'loading' ? waitingAdmin : readyAdmin;
const listeners = new Set();
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
fixture.completeAdminWorkspace = () => { admin = readyAdmin; listeners.forEach(listener => listener()); };
export const useAuth = () => auth;
export const useWorkspace = () => workspace;
export const useOptionalAdminWorkspace = () => useSyncExternalStore(subscribe, () => persona === 'admin' ? admin : null);
export const getSessionGeneration = () => 1;
export const readExpiredForm = () => null;
export const watchExpiredForm = () => () => { };
const response = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
fixture.calls = [];
fixture.unexpected = [];
let writes = 0;
let pharmacyReads = 0;
const pharmacy = (pharmacyId) => ({
    id: pharmacyId, name: 'Synthetic pharmacy ' + pharmacyId, timezone: 'Australia/Brisbane',
    allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL'], region: 'QLD',
});
const legacy = scenario === 'legacy-default' || scenario === 'legacy-scoped';
const delegatedEntry = scenario === 'delegated-read' || scenario === 'delegated-wrong-scope';
const transport = async (input, options = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    const method = options.method ?? 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    const query = Object.fromEntries(url.searchParams);
    fixture.calls.push(legacy || delegatedEntry ? { method, path: url.pathname, body, query } : { method, path: url.pathname, body });
    if (delegatedEntry) {
        const allowed = url.origin === 'https://fixture.invalid' && method === 'GET' && body === null
            && new Headers(options.headers).get('authorization') === 'Bearer synthetic-only';
        if (allowed && scenario === 'delegated-read' && url.pathname === '/api/v1/pharmacies/') {
            if (++pharmacyReads === 1) return response(503, { detail: 'Synthetic private diagnostic' });
            return response(200, { results: [pharmacy(17),pharmacy(id)], next: null });
        }
        if (allowed && scenario === 'delegated-read' && url.pathname === '/api/v1/shift-description-templates/'
            && query.pharmacy === String(id) && query.role_needed === 'PHARMACIST') return response(200, []);
        if (allowed && scenario === 'delegated-read' && url.pathname === '/api/v1/shift-posting-purchases/capability/')
            return response(200, { enabled:false });
        fixture.unexpected.push({ method, path: url.pathname, query });
        return response(500, { detail: 'Unexpected request in delegated entry' });
    }
    if (legacy) {
        const allowed = url.origin === 'https://fixture.invalid' && method === 'GET' && body === null
            && new Headers(options.headers).get('authorization') === 'Bearer synthetic-only';
        if (allowed && url.pathname === '/api/v1/pharmacies/') {
            if (scenario === 'legacy-scoped' && ++pharmacyReads === 1) return response(503, { detail: 'Synthetic read failure' });
            return response(200, { results: [pharmacy(id), pharmacy(17)], next: null });
        }
        const expected = scenario === 'legacy-scoped' ? '17' : String(id);
        if (allowed && url.pathname === '/api/v1/shift-description-templates/'
            && query.pharmacy === expected && query.role_needed === 'PHARMACIST') return response(200, []);
        fixture.unexpected.push({ method, path: url.pathname, query });
        return response(500, { detail: 'Unexpected request in read-only legacy entry' });
    }
    if (url.origin !== 'https://fixture.invalid' || denied) {
        fixture.unexpected.push({ method, path: url.pathname });
        return response(500, { detail: 'Unexpected call in selected fixture' });
    }
    if (method === 'GET' && url.pathname === '/api/v1/pharmacies/')
        return response(200, { results: [{
                    id, name: 'Synthetic pharmacy ' + id, timezone: 'Australia/Brisbane', allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL'], region: 'QLD',
                }], next: null });
    if (method === 'GET' && url.pathname === '/api/v1/shift-description-templates/')
        return response(200, []);
    if (method === 'GET' && url.pathname === '/api/v1/shift-posting-purchases/capability/')
        return response(200, { enabled: false });
    if (scenario === 'review' && method === 'POST' && url.pathname === '/api/v1/shifts/calculate-rates/'
          && body.pharmacyId === id && body.role === 'PHARMACIST' && body.employmentType === 'LOCUM'
          && Array.isArray(body.slots) && body.slots.length === 1
          && body.slots[0].date === '2027-01-18' && body.slots[0].startTime === '09:15' && body.slots[0].endTime === '17:45')
        return response(200, [{ date: '2027-01-18', rate: 78 }]);
    if (scenario === 'review' && method === 'POST' && url.pathname === '/api/v1/billing/posting-fee-preview/' + id + '/'
          && body.employment_type === 'LOCUM' && JSON.stringify(body.dates) === '["2027-01-18"]')
        return response(200, { currency: 'AUD', price_basis: 'per_worker_days', amount_cents: 4800,
            selected_day_count: 1, trial_days_remaining: 0, trial_covered_days: 0, lines: ['Synthetic estimate for one selected day'] });
    if (scenario !== 'review' && method === 'POST' && url.pathname === '/api/v1/shift-posting-drafts/') {
        writes++;
        if (scenario === 'lost' && writes === 1) {
            await new Promise(resolve => { fixture.releaseLostResponse = resolve; });
            return response(503, { detail: 'Could not confirm the draft save.' });
        }
        return response(200, { id: body.id, pharmacy_id: body.pharmacy_id, revision: body.expected_revision + 1, payload: body.payload });
    }
    fixture.unexpected.push({ method, path: url.pathname });
    return response(500, { detail: 'Unexpected call in posting fixture' });
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL: 'https://fixture.invalid/api/v1', getSessionGeneration, getToken: async () => 'synthetic-only', fetchImpl: transport });

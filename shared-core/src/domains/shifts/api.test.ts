// Replay contract: optional Idempotency-Key; unique (user, operation, key) receipt;
// 409 payload mismatch includes existing shift_id; replay rechecks current authorization.
import { afterEach, expect, it, vi } from 'vitest';
import { createPendingIntentStore } from '../talent/pendingPitch';
import { createOwnerShift, createOwnerShiftService, createShiftCounterOffer, submitShiftCounterOfferService, getViewSharedShift } from './api';
import { fetchPostingCopySeed, shiftPostingPatterns } from './api';
import { configureApi } from '../../transport/application';
import { deleteShiftDescriptionTemplate } from './descriptionTemplates';
import { getActiveShiftDetail, fetchActiveShiftDetailService, getCommunityShiftDetail, getPublicShiftDetail, getActiveShiftsPage, getConfirmedShiftsPage, fetchAllActiveShifts, fetchAllConfirmedShifts, acceptShiftOfferService, fetchShiftOffersService, fetchDeferredPayrollOffersService } from './api';

afterEach(() => vi.unstubAllGlobals());

it.each([null, 'current-native-session'])('shared links retain the current optional session (%s)', async token => {
    const received: Array<string | null> = [];
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => token,
        fetchImpl: (async (_url: unknown, init?: RequestInit) => {
            received.push(new Headers(init?.headers).get('Authorization'));
            return new Response(JSON.stringify({ id: 8 }), { headers: { 'content-type': 'application/json' } });
        }) as typeof fetch });
    expect(await getViewSharedShift({ token: 'share-token' })).toEqual({ id: 8 });
    expect(received).toEqual([token ? `Bearer ${token}` : null]);
});

const replayKey = '165416cf-c485-4aad-8914-d7580f831843';
const shiftBody = { pharmacy: 7, slots: [{ date: '2026-12-01', start_time: '09:00', end_time: '17:00' }] };
const offerBody = { shiftId: 42, slots: [{ slotId: 17, slotDate: '2026-12-01', proposedRate: 75 }] };
// Extra optional arguments are valid JavaScript today: failures must be behavior assertions.
const keyedOwner = createOwnerShift as (body: unknown, key?: string) => Promise<unknown>;
const keyedOwnerService = createOwnerShiftService as (body: unknown, key?: string) => Promise<unknown>;
const keyedOffer = createShiftCounterOffer as (id: number, body: unknown, key?: string) => Promise<unknown>;
const keyedOfferService = submitShiftCounterOfferService as (body: typeof offerBody, key?: string) => Promise<unknown>;

it.each([
    ['owner transport', (body: any, key?: string) => keyedOwner(body, key), shiftBody],
    ['owner service', (body: any, key?: string) => keyedOwnerService(body, key), shiftBody],
    ['offer transport', (body: any, key?: string) => keyedOffer(body.shiftId, body, key), offerBody],
    ['offer service', (body: any, key?: string) => keyedOfferService(body, key), offerBody],
] as const)('REPLAY %s resends persisted key and exact slots after commit + lost response', async (_label, send, body) => {
    const records = new Map<string, string>();
    const storage = { getItem: async (k: string) => records.get(k) ?? null,
        setItem: async (k: string, v: string) => { records.set(k, v); }, removeItem: async (k: string) => { records.delete(k); } };
    const store = () => createPendingIntentStore({ storage, lock: async (_k, run) => run(),
        environment: 'test', userId: 1, operation: _label.includes('owner') ? 'shift.create' : 'shift.counter_offer.create', newKey: () => replayKey });
    const intent = await store().acquire(body);
    const receipts = new Map<string, number>();
    const requests: Array<{ key: string | null; body: string }> = [];
    let outcomes = 0;
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => 'account-1',
        fetchImpl: (async (_url: unknown, init?: RequestInit) => {
            const key = new Headers(init?.headers).get('Idempotency-Key');
            requests.push({ key, body: String(init?.body) });
            const id = key && receipts.get(key) || ++outcomes;
            if (key) receipts.set(key, id);
            if (requests.length === 1) throw Error('response lost AFTER server commit');
            return new Response(JSON.stringify({ id, slots: [] }), { status: 201, headers: { 'content-type': 'application/json' } });
        }) as typeof fetch });
    await expect(send(intent.exactPayload as any, intent.key)).rejects.toThrow();
    expect(outcomes).toBe(1); // The first request committed; no rollback simulation.
    const restored = await store().load(); // New store instance, same durable bytes.
    await send(restored!.exactPayload as any, restored!.key);
    expect(outcomes, 'retry created a second shift/offer because the header was dropped').toBe(1);
    expect(requests[1]).toEqual(requests[0]);
    expect(requests[0].key).toBe(replayKey);
});

it('REPLAY owner service returns the committed ID so recovery can edit the original shift', async () => {
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null,
        fetchImpl: (async () => new Response(JSON.stringify({ id: 42 }), {
            status: 201, headers: { 'content-type': 'application/json' },
        })) as typeof fetch });
    expect(await keyedOwnerService(shiftBody, replayKey)).toMatchObject({ id: 42 });
});

it('REPLAY unkeyed web owner creates remain independent', async () => {
    const keys: Array<string | null> = [];
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null,
        fetchImpl: (async (_url: unknown, init?: RequestInit) => {
            keys.push(new Headers(init?.headers).get('Idempotency-Key'));
            return new Response(JSON.stringify({ id: keys.length }), { status: 201, headers: { 'content-type': 'application/json' } });
        }) as typeof fetch });
    await createOwnerShift(shiftBody);
    await createOwnerShift(shiftBody);
    expect(keys).toEqual([null, null]);
});

it.each([
    ['active', getActiveShiftDetail, 'shifts/active'],
    ['community', getCommunityShiftDetail, 'community-shifts'],
    ['public', getPublicShiftDetail, 'public-shifts'],
] as const)('loads %s shift details without a Django redirect away from the browser proxy', async (_, loadDetail, path) => {
    const requests: Array<{ url: string; method: string }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({ url: String(input), method: init?.method ?? 'GET' });
        return new Response(JSON.stringify({ id: 42 }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
        });
    }) as unknown as typeof fetch;
    configureApi({ baseURL: 'https://dashboard.example.test/api/v1', getToken: async () => null, fetchImpl });

    expect(await loadDetail(42)).toEqual({ id: 42 });
    expect(requests).toEqual([{ url: `https://dashboard.example.test/api/v1/${path}/42/`, method: 'GET' }]);
});

it.each([
    ['active', getActiveShiftsPage, fetchAllActiveShifts],
    ['confirmed', getConfirmedShiftsPage, fetchAllConfirmedShifts],
] as const)('paginates %s shifts through shared-core with no client-built transport URLs', async (kind, fetchPage, fetchAll) => {
    const requests: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requests.push(url);
        const page = Number(new URL(url).searchParams.get('page') || 1);
        return new Response(JSON.stringify({
            results: [{ id: page, pharmacy: 10 }],
            next: page === 1 ? `https://dashboard.example.test/api/v1/shifts/${kind}/?page=2` : null,
        }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    configureApi({ baseURL: 'https://dashboard.example.test/api/v1', getToken: async () => null, fetchImpl });
    const raw = await fetchPage(3);
    expect((raw as { results: Array<{ id: number }> }).results[0].id).toBe(3);
    const all = await fetchAll();
    expect(all).toHaveLength(2);
    expect(requests).toEqual([
        `https://dashboard.example.test/api/v1/shifts/${kind}/?page=3`,
        `https://dashboard.example.test/api/v1/shifts/${kind}/?page=1`,
        `https://dashboard.example.test/api/v1/shifts/${kind}/?page=2`,
    ]);
});

it('echoes the version of each reviewed shift offer while preserving no-consent acceptance', async () => {
    const payloads: Array<Record<string, unknown>> = [];
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        payloads.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ status: 'ACCEPTED_AWAITING_PAYMENT' }), {
            status: 200, headers: { 'content-type': 'application/json' },
        });
    }) as unknown as typeof fetch;
    configureApi({ baseURL: 'https://dashboard.example.test/api/v1', getToken: async () => null, fetchImpl });

    await acceptShiftOfferService(3, {
        engagementTermsAccepted: true, independentContractorStatusConfirmed: true,
        termsVersion: 'reviewed-offer-version-3',
    });
    await acceptShiftOfferService(4);
    expect(payloads[0]).toMatchObject({
        engagement_terms_accepted: true,
        independent_contractor_status_confirmed: true,
        terms_version: 'reviewed-offer-version-3',
    });
    expect(payloads[1]).toEqual({
        engagement_terms_accepted: false,
        independent_contractor_status_confirmed: false,
    });
});

it('loads selected pending offers by exact ID, including the camel-cased advisory', async () => {
    const requests: Array<[string, string | undefined]> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push([String(input), init?.cache]);
        return new Response(JSON.stringify({
            id: 41, status: 'PENDING', engagement_terms_preview: { schedule_overlap_warning: true },
        }), { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null, fetchImpl });
    const offers = await fetchShiftOffersService({ status: 'PENDING', offerIds: [41] });
    expect(offers[0].engagementTermsPreview?.scheduleOverlapWarning).toBe(true);
    expect(requests).toEqual([['https://example.test/api/v1/shift-offers/41/?status=PENDING', 'no-store']]);
    await expect(fetchShiftOffersService({ status: 'PENDING', offerIds: [42] })).rejects.toThrow('no longer available');
});

it('discards an offer preview that resolves after the session changes', async () => {
    let generation = 1, respond!: (response: Response) => void, dispatched!: () => void;
    const started = new Promise<void>(resolve => { dispatched = resolve; });
    const response = new Promise<Response>(resolve => { respond = resolve; });
    const fetchImpl = vi.fn(() => { dispatched(); return response; }) as typeof fetch;
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null,
        getSessionGeneration: () => generation, fetchImpl });
    const result = fetchShiftOffersService({ status: 'PENDING', offerIds: [41] });
    await started;
    generation += 1;
    respond(new Response(JSON.stringify({ id: 41, status: 'PENDING' }), { headers: { 'content-type': 'application/json' } }));
    await expect(result).rejects.toThrow('no longer current');
});

it('deletes a scoped shift-description template through the shared SDK', async () => {
    const requests: Array<{ url: string; method: string }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({url: String(input), method: init?.method ?? 'GET'});
        return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    configureApi({baseURL: 'https://dashboard.example.test/api/v1', getToken: async () => null, fetchImpl});
    await deleteShiftDescriptionTemplate(31);
    expect(requests).toEqual([{url: 'https://dashboard.example.test/api/v1/shift-description-templates/31/', method: 'DELETE'}]);
});

it('paginates both deferred payroll offer states without mobile deep transport imports', async () => {
    const requested: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        const status = url.searchParams.get('status');
        const page = Number(url.searchParams.get('page') || 1);
        requested.push(status + ':' + page);
        return new Response(JSON.stringify({
            results: [{ id: page + (status === 'ACCEPTED' ? 10 : 20), payment_preference_snapshot: 'TFN', engagement_terms_preview: {payroll_activation_required: true} }],
            next: page === 1 ? '?page=2' : null,
        }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    configureApi({ baseURL: 'https://dashboard.example.test/api/v1', getToken: async () => null, fetchImpl });
    const offers = await fetchDeferredPayrollOffersService();
    expect(offers.map((row) => row.id).sort((a,b) => a-b)).toEqual([11,12,21,22]);
    expect(offers[0]).toMatchObject({paymentPreferenceSnapshot: 'TFN'});
    expect(requested.sort()).toEqual(['ACCEPTED:1','ACCEPTED:2','ACCEPTED_AWAITING_PAYMENT:1','ACCEPTED_AWAITING_PAYMENT:2']);
});

it('opts into paginated expired offers while preserving the existing one-page call', async () => {
    const queries: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        const page = Number(url.searchParams.get('page') || 1);
        queries.push(url.search);
        return new Response(JSON.stringify({
            results: [{ id: page, status: 'EXPIRED', offered_slot_date: '2027-01-10' }],
            next: page === 1 ? '?page=2' : null,
        }), { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    configureApi({ baseURL: 'https://dashboard.example.test/api/v1', getToken: async () => null, fetchImpl });
    const legacy = await fetchShiftOffersService({ status: 'EXPIRED' });
    const history = await fetchShiftOffersService({ status: 'EXPIRED', allPages: true });
    expect(legacy.map(offer => offer.id)).toEqual([1]);
    expect(history.map(offer => offer.id)).toEqual([1, 2]);
    expect(history[1].offeredSlotDate).toBe('2027-01-10');
    expect(queries).toEqual(['?status=EXPIRED', '?status=EXPIRED&page=1', '?status=EXPIRED&page=2']);
});

it('copies a shift using the exact private read and does not project prior money or identities', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
        pharmacy_id: 7, booking_id: 77, draft: {
            roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', description: 'Local dispensary',
            supportOnShift: [{ role: 'TECHNICIAN', count: 1, worker: 912 }, { role: 'INTERN', count: 1.5 }],
            slotRateRows: [{ rate: '100.00' }], hasTravel: true, visibility: 'PLATFORM', dedicatedUserId: 12,
        },
        clock_windows: [{ start_time: '22:00', end_time: '06:00', date: '2025-01-10' }, { start_time: '32:00', end_time: '10:00' }],
    }), { headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null, fetchImpl });
    const seed = await fetchPostingCopySeed(81, 7);
    const requests = vi.mocked(fetchImpl).mock.calls;
    expect(requests).toHaveLength(1);
    const [url, init] = requests[0];
    expect(String(url)).toBe('https://example.test/api/v1/shifts/81/copy-seed/?pharmacy_id=7');
    expect(init?.method ?? 'GET').toBe('GET');
    expect(init?.body).toBeUndefined();
    expect(init?.cache).toBe('no-store');
    expect(seed).toEqual({ pharmacyId: 7, job: {
        roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', description: 'Local dispensary', workloadTags: [],
        supportOnShift: [{ role: 'TECHNICIAN', count: 1 }], mustHave: [], niceToHave: [],
        singleUserOnly: false, flexibleTiming: false,
    }, clockWindows: [{ startTime: '22:00', endTime: '06:00' }] });
});

it.each([
    [8, { start_time: '09:00', end_time: '17:00' }],
    [7, { start_time: '25:00', end_time: '17:00' }],
])('refuses an out-of-scope pharmacy or malformed clock data (%s)', async (pharmacy, window) => {
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null,
        fetchImpl: (async () => new Response(JSON.stringify({
            pharmacy_id: pharmacy, draft: { roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', description: '' },
            clock_windows: [window],
        }), { headers: { 'content-type': 'application/json' } })) as typeof fetch });
    await expect(fetchPostingCopySeed(81, 7)).rejects.toThrow();
});

it('posts only reusable pattern data, returns exact owned projections and revision guards', async () => {
    const id='3e00a4cf-254a-4207-b39c-9d35d2b6dc09';
    const summary={id,pharmacy_id:17,name:'Friday evening',revision:3};
    const job={roleNeeded:'PHARMACIST',employmentType:'PART_TIME',description:'Dispensary and counselling',workloadTags:['busy'],
        supportOnShift:[{role:'TECHNICIAN',count:1}],mustHave:[],niceToHave:[],singleUserOnly:false,flexibleTiming:true};
    const calls:{url:string;method:string;cache?:RequestCache;body?:unknown}[]=[];
    let foreign=false;
    configureApi({baseURL:'https://example.test/api/v1',getToken:async()=>null,fetchImpl:(async(url,options)=>{
        const method=options?.method??'GET', address=String(url);
        calls.push({url:address,method,cache:options?.cache,body:options?.body?JSON.parse(String(options.body)):undefined});
        if(method==='DELETE')return new Response(null,{status:204});
        const row={...summary,pharmacy_id:foreign?99:17,name:method==='PATCH'?'New name':summary.name,
            revision:method==='PATCH'?4:3,draft:{...job,visibility:'PUBLIC',current_rate:999,worker_id:4},clock_windows:[]};
        return new Response(JSON.stringify(address.endsWith('templates/?pharmacy_id=17')?[row]:row),{headers:{'Content-Type':'application/json'}});
    }) as typeof fetch});
    expect(await shiftPostingPatterns.list(17)).toEqual([{id,pharmacyId:17,name:'Friday evening',revision:3}]);
    expect(await shiftPostingPatterns.get(17,id)).toEqual({id,pharmacyId:17,name:'Friday evening',revision:3,job,clockWindows:[]});
    const extras={name:'Friday evening',job:{...job,posting_purchase_id:'must-not-send',supportOnShift:[{role:'TECHNICIAN',count:1,user_id:42}]},
        clockWindows:[{startTime:'22:00',endTime:'06:00',date:'2027-01-03',rate:95}]};
    await shiftPostingPatterns.create(17,extras);
    expect((await shiftPostingPatterns.rename(17,id,'New name',3)).revision).toBe(4);
    await shiftPostingPatterns.remove(17,id,4);
    expect(calls.map(call=>[new URL(call.url).pathname+new URL(call.url).search,call.method])).toEqual([
        ['/api/v1/shift-posting-templates/?pharmacy_id=17','GET'],[`/api/v1/shift-posting-templates/${id}/?pharmacy_id=17`,'GET'],
        ['/api/v1/shift-posting-templates/','POST'],[`/api/v1/shift-posting-templates/${id}/`,'PATCH'],[`/api/v1/shift-posting-templates/${id}/`,'DELETE'],
    ]);
    expect(calls.slice(0,2).map(call=>call.cache)).toEqual(['no-store','no-store']);
    expect(calls[2].body).toEqual({name:'Friday evening',pharmacy_id:17,draft:job,clock_windows:[{start_time:'22:00',end_time:'06:00'}]});
    expect(calls[3].body).toEqual({pharmacy_id:17,name:'New name',expected_revision:3});
    expect(calls[4].body).toEqual({pharmacy_id:17,expected_revision:4});
    await expect(shiftPostingPatterns.get(17,'../route')).rejects.toThrow('Invalid shift pattern scope');
    expect(calls).toHaveLength(5);
    foreign=true;
    await expect(shiftPostingPatterns.get(17,id)).rejects.toThrow('Invalid shift pattern response');
});

it('retains named pay, audience and relative auto widening without any old recipients or timestamps', async () => {
    const id = '3e00a4cf-254a-4207-b39c-9d35d2b6dc09';
    const job = { roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', description: 'Review rate and audience',
        workloadTags: [], supportOnShift: [], mustHave: [], niceToHave: [], singleUserOnly: false, flexibleTiming: false };
    const safe = {
        pay: { rateWeekday: '65.25', locumSuperIncluded: false },
        audience: { visibility: 'LOCUM_CASUAL', notifyFavoriteStaff: false },
        automaticEscalation: { everyHours: 12 },
    };
    const withExtra = {
        pay: { ...safe.pay, receiptId: 'not reusable' },
        audience: { ...safe.audience, dedicated_user: 77 },
        automaticEscalation: { ...safe.automaticEscalation, scheduled: '2030-01-01T00:00:00Z' },
        old_stamp: '2030-01-01T00:00:00Z',
    };
    const posted: any[] = [];
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null,
        fetchImpl: (async (_url: unknown, opts: RequestInit) => {
            if (opts.body) posted.push(JSON.parse(String(opts.body)));
            return new Response(JSON.stringify({ id, pharmacy_id: 17, revision: 1, name: 'Evening',
                draft: job, clock_windows: [], settings: withExtra, eligible_audience: ['FULL_PART_TIME', 'LOCUM_CASUAL', 'PLATFORM', 'OTHER', 'PLATFORM'] }), { headers: { 'Content-Type': 'application/json' } });
        }) as typeof fetch });
    expect((await shiftPostingPatterns.get(17, id)).settings).toEqual(safe);
    expect((await shiftPostingPatterns.get(17, id)).eligibleAudience).toEqual(['FULL_PART_TIME', 'LOCUM_CASUAL', 'PLATFORM']);
    await shiftPostingPatterns.create(17, { name: 'Evening', job, clockWindows: [], settings: withExtra });
    await shiftPostingPatterns.create(17, { name: 'Simple', job, clockWindows: [],
        settings: { pay: {}, audience: {}, automaticEscalation: null } });
    expect(posted[0].settings).toEqual(safe);
    expect(posted[1].settings).toEqual({ pay: {}, audience: {}, automaticEscalation: null });
});

it('maps the authoritative booking deadline for both existing private reads without treating offer expiry as pay-by', async () => {
    const payByAt = '2026-12-02T12:00:00+10:00';
    const paymentDueAt = '2026-12-02T10:00:00+10:00';
    const expiresAt = '2026-12-02T08:00:00+10:00';
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input)).pathname;
        const payload = path.includes('/shift-offers/')
            ? { id: 41, status: 'ACCEPTED_AWAITING_PAYMENT', pay_by_at: payByAt, payment_due_at: paymentDueAt, expires_at: expiresAt }
            : { id: 77, payment_options: [{ offer_id: 41, pay_by_at: payByAt, payment_due_at: paymentDueAt }, { offer_id: 42, pay_by_at: null }] };
        return new Response(JSON.stringify(payload), { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null, fetchImpl });
    const workerRows = await fetchShiftOffersService({ offerIds: [41] });
    expect(workerRows[0]).toMatchObject({ payByAt, paymentDueAt, expiresAt });
    const managerShift = await fetchActiveShiftDetailService(77);
    expect(managerShift.paymentOptions).toEqual([{ offerId: 41, payByAt, paymentDueAt }, { offerId: 42, payByAt: null }]);
});

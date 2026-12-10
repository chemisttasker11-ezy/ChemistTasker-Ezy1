import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as publicApi from '../api';
import exportOwners from '../contracts/applicationExports.json';
import { configureApi } from '../transport/application';
import { camelCaseKeysDeep, buildQuery, toPaginatedList } from '../utils/serialization';
import { mapShift } from './shifts/mappers';
import { leaveRequestMemberships } from '../contracts/workforce';
import { mapMembershipSummary } from './memberships/mappers';
import { mapChatMessage } from './chat/mappers';
import { mapPost } from './pharmacyHub/mappers';
import { fetchOrganizationGroupMembers } from './pharmacyHub/api';
import { getPublicJobBoard } from './shifts/api';
import { getPharmacyAdmins, getPendingPharmacyAdminInvitations } from './organizations/api';
import { createMembershipInviteLinkService } from './memberships/api';
import { startDirectMessageByUser, downloadChatAttachment } from './chat/api';
import { attendance } from './attendance/api';
import { financeApi } from './finance/api';

const baseURL = 'https://example.test/api/v1';
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: {'Content-Type':'application/json'} });
function responses(...payloads: unknown[]) {
  const calls: Array<{url:string;init?:RequestInit}> = [];
  const fetchImpl = vi.fn(async (url,init) => {
    calls.push({url:String(url),init});
    if (!payloads.length) throw new Error('Unexpected extra HTTP request.');
    return json(payloads.shift());
  }) as typeof fetch;
  configureApi({baseURL, getToken:()=> 'fixture-token', fetchImpl});
  return calls;
}
afterEach(()=>vi.unstubAllGlobals());

describe('source-backed wire/domain contracts after extraction',()=>{
  it('declares every application export owner once in the raw manifest', () => {
    const raw = readFileSync(new URL('../contracts/applicationExports.json', import.meta.url), 'utf8');
    const names = [...raw.matchAll(/(?:^[\t ]*|[,{]\s*)("(?:[^"\\]|\\.)*")\s*:/gm)]
      .map((match) => JSON.parse(match[1]) as string);
    expect(names).toHaveLength(Object.keys(exportOwners).length);
    expect(new Set(names)).toEqual(new Set(Object.keys(exportOwners)));
  });

  it('opens the exact booking reminder occurrence through one authenticated read', async () => {
    const data = { assignment_id: 51, pharmacy_name: 'Fixture Pharmacy', start_at: '2026-10-03T22:00:00Z', timezone: 'Australia/Sydney' };
    const calls = responses(data);
    const abort = new AbortController();
    expect(await publicApi.getBookingReminderOccurrence('51', 'test+version', abort.signal)).toEqual(data);
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0].url).pathname).toBe('/api/v1/booking-reminders/51/');
    expect(new URL(calls[0].url).searchParams.get('version')).toBe('test+version');
    expect(calls[0].init).toMatchObject({ method: 'GET', signal: abort.signal, cache: 'no-store' });
    expect(calls[0].init?.body).toBeUndefined();
  });


  it('retains existing runtime exports and explicitly owns the two checkout recovery operations',()=>{
    const modules=import.meta.glob(["./**/api.ts", "./auth/browserOperations.ts", "./auth/browserSession.ts", "./auth/logoutQueue.ts", "./auth/nativeWire.ts", "./content/operations.ts", "./talent/personalCalendar.ts", "./memberships/profileQr.ts"],{eager:true});
    const retiredExports = ['createOnboarding', 'getShiftApplications',
      'acceptShiftApplication', 'rejectShiftApplication', 'fetchShiftApplicationsService',
      'acceptShiftApplicationService', 'rejectShiftApplicationService', 'refereeReject'];
    const checkoutRecoveryExports = ['resumeFulfillmentCheckout', 'expireFulfillmentCheckout'] as const;
    const newUtilityExports = {
      fetchPostingCopySeed: 'domains/shifts/api.ts',
      // M13 / GM26-Q40 / decision 59: read and transition the canonical
      // pause/deletion lifecycle. Keep exact owner resolution for each export.
      getAccountLifecycle: 'domains/auth/api.ts',
      updateAccountLifecycle: 'domains/auth/api.ts',
      getNotificationPushPreferences: 'domains/notifications/api.ts',
      updateNotificationPushPreferences: 'domains/notifications/api.ts',
      listSavedProfessionalContacts: 'domains/talent/api.ts',
      saveProfessionalContact: 'domains/talent/api.ts',
      deleteSavedProfessionalContact: 'domains/talent/api.ts',
      downloadChatAttachment: 'domains/chat/api.ts',
      getPharmacyBookingImpact: 'domains/organizations/api.ts',
      // M14 reminder links resolve one recipient-scoped confirmed occurrence.
      getBookingReminderOccurrence: 'domains/shifts/api.ts',
      // M1 posted booking: worker consent to reduced dates and booked amendments, talent reference offers.
      proposeReducedShiftDates: 'domains/shifts/api.ts',
      decideReducedShiftDates: 'domains/shifts/api.ts',
      proposeBookedShiftChange: 'domains/shifts/api.ts',
      decideBookedShiftChange: 'domains/shifts/api.ts',
      offerShiftByTalentReference: 'domains/talent/api.ts',
      // Decisions 7/25: repeat feedback and explicit independent listing clocks.
      fetchReceivedRatingsService: 'domains/ratings/api.ts',
      getRepeatWorkPrompt: 'domains/ratings/api.ts',
      submitRepeatWorkResponse: 'domains/ratings/api.ts',
      renewExplorerPost: 'domains/talent/api.ts',
      confirmExplorerAvailability: 'domains/talent/api.ts',
      // Cumulative A+B operations and existing specialized identity helpers.
      recordWorkerShiftEvidence: 'domains/attendance/api.ts',
      listWorkerShiftEvidence: 'domains/attendance/api.ts',
      skipMobileOverseas: 'domains/auth/api.ts',
      recheckAhpra: 'domains/onboarding/api.ts',
      getRefereeRequest: 'domains/onboarding/api.ts',
      getActiveShiftsPage: 'domains/shifts/api.ts',
      getConfirmedShiftsPage: 'domains/shifts/api.ts',
      fetchAllActiveShifts: 'domains/shifts/api.ts',
      fetchAllConfirmedShifts: 'domains/shifts/api.ts',
      fetchDeferredPayrollOffersService: 'domains/shifts/api.ts',
      confirmPharmacyProprietor: 'domains/organizations/api.ts',
      respondToMyMembership: 'domains/memberships/api.ts',
      getMembershipRemovalImpact: 'domains/memberships/api.ts',
      // Two-way permanent QR networking uses the memberships owner and canonical decisions.
      getProfileQr: 'domains/memberships/profileQr.ts',
      createProfileQr: 'domains/memberships/profileQr.ts',
      updateProfileQr: 'domains/memberships/profileQr.ts',
      rotateProfileQr: 'domains/memberships/profileQr.ts',
      resolveProfileQr: 'domains/memberships/profileQr.ts',
      inviteProfileQr: 'domains/memberships/profileQr.ts',
      applyProfileQr: 'domains/memberships/profileQr.ts',
      submitOfflineAvailabilityChange: 'domains/talent/api.ts',
      payShiftWithPills: 'domains/rewards/api.ts',
      getPillsCancellationReview: 'domains/rewards/api.ts',
      browserCsrfToken: 'domains/auth/browserOperations.ts',
      browserLoginSession: 'domains/auth/browserOperations.ts',
      browserCompleteTwoFactorLogin: 'domains/auth/browserOperations.ts',
      browserSendTwoFactorLoginCode: 'domains/auth/browserOperations.ts',
      browserRefreshSession: 'domains/auth/browserOperations.ts',
      startBrowserLogoutRetry: 'domains/auth/browserOperations.ts',
      browserVerifyEmailOtp: 'domains/auth/browserOperations.ts',
      browserResendEmailOtp: 'domains/auth/browserOperations.ts',
      browserRegisterAccount: 'domains/auth/browserOperations.ts',
      rememberRegistrationCorrection: 'domains/auth/browserOperations.ts',
      getRegistrationCorrection: 'domains/auth/browserOperations.ts',
      clearRegistrationCorrection: 'domains/auth/browserOperations.ts',
      browserCorrectRegistrationEmail: 'domains/auth/browserOperations.ts',
      browserRequestPasswordReset: 'domains/auth/browserOperations.ts',
      browserCheckPasswordResetLink: 'domains/auth/browserOperations.ts',
      browserSubmitReferee: 'domains/auth/browserOperations.ts',
      browserGetRefereeRequest: 'domains/auth/browserOperations.ts',
      browserRejectReferee: 'domains/auth/browserOperations.ts',
      browserMagicMembershipInfo: 'domains/auth/browserOperations.ts',
      browserSubmitMagicMembership: 'domains/auth/browserOperations.ts',
      browserSessionCurrentUser: 'domains/auth/browserOperations.ts',
      browserWebSocketTicket: 'domains/auth/browserOperations.ts',
      browserPublicTalentFeed: 'domains/auth/browserOperations.ts',
      isSessionRejection: 'domains/auth/logoutQueue.ts',
      createLogoutQueue: 'domains/auth/logoutQueue.ts',
      refreshNativeSession: 'domains/auth/api.ts',
      browserSessionIsSignedOut: 'domains/auth/browserSession.ts',
      markBrowserSessionSignedOut: 'domains/auth/browserSession.ts',
      createNativeIdentityOperations: 'domains/auth/nativeWire.ts',
      createContentOperations: 'domains/content/operations.ts',
      previewGeneratedInvoice: 'domains/invoicing/api.ts',
      downloadInvoicePdf: 'domains/invoicing/api.ts',
      fetchAlertsPage: 'domains/notifications/api.ts',
      getAlerts: 'domains/notifications/api.ts',
      getAlertById: 'domains/notifications/api.ts',
      markAlertsRead: 'domains/notifications/api.ts',
      getAlertPreferences: 'domains/notifications/api.ts',
      updateAlertPreferences: 'domains/notifications/api.ts',
      updateAlertEventPreference: 'domains/notifications/api.ts',
      registerPushDeviceToken: 'domains/notifications/api.ts',
      getPharmacyWorkerBlock: 'domains/ratings/api.ts',
      setPharmacyWorkerBlock: 'domains/ratings/api.ts',
      getUnreadRoomSummary: 'domains/chat/api.ts',
      searchDirectMessageContacts: 'domains/chat/api.ts',
      reactToMessageOutcome: 'domains/chat/api.ts',
      applyOwnReactionOutcome: 'domains/chat/api.ts',
      actOnWorkNote: 'domains/calendar/api.ts',
      toggleWorkNoteChecklistItem: 'domains/calendar/api.ts',
      toggleWorkNoteChecklistItemService: 'domains/calendar/api.ts',
      getFulfillmentCheckoutStatus: 'domains/billing/api.ts',
      previewSubscriptionCancellation: 'domains/billing/api.ts',
      cancelSubscriptionRenewal: 'domains/billing/api.ts',
      previewShiftFulfillment: 'domains/billing/api.ts',
      previewShiftPostingFee: 'domains/billing/api.ts',
    } as const;
    const newValueExports = {
      bookingNotes: 'domains/shifts/api.ts',
      shiftPostingPatterns: 'domains/shifts/api.ts',
      offerRequirements: 'domains/shifts/api.ts',
      postLifecycle: 'domains/shifts/api.ts',
      // Owner decision 54: own work export and explicit private busy-time import.
      personalCalendar: 'domains/talent/personalCalendar.ts',
      browserLogoutQueue: 'domains/auth/browserOperations.ts',
      SESSION_ENDED_MESSAGE: 'domains/auth/logoutQueue.ts',
      LOGOUT_QUEUED_MESSAGE: 'domains/auth/logoutQueue.ts',
      NATIVE_IDENTITY_ROUTES: 'domains/auth/nativeWire.ts',
    } as const;
    expect(Object.keys(exportOwners)).toHaveLength(438 - retiredExports.length + checkoutRecoveryExports.length + Object.keys(newUtilityExports).length + Object.keys(newValueExports).length);
    // The test transpiler exposes undefined type-only names; compare actual runtime values.
    expect(Object.keys(publicApi).filter(name => publicApi[name] !== undefined).sort())
      .toEqual([...Object.keys(exportOwners), 'configureApi'].sort());
    for (const [name, owner] of Object.entries(newValueExports)) expect(exportOwners[name]).toBe(owner);
    for (const [name, owner] of Object.entries(newUtilityExports)) {
      expect(exportOwners[name]).toBe(owner);
      expect(typeof publicApi[name]).toBe('function');
    }
    for (const name of checkoutRecoveryExports) {
      expect(exportOwners[name]).toBe('domains/billing/api.ts');
      expect(typeof publicApi[name]).toBe('function');
    }
    for (const name of retiredExports) {
      expect(exportOwners).not.toHaveProperty(name);
      expect(publicApi).not.toHaveProperty(name);
    }
    for(const [name,owner] of Object.entries(exportOwners)) {
      const path='./'+owner.replace(/^domains\//,'');
      expect(publicApi[name],name).toBe(modules[path][name]);
      expect(publicApi[name],name).toBeDefined();
    }
  });

  it('preserves public operation identities through the thin facade',()=>{
    expect(publicApi.getPublicJobBoard).toBe(getPublicJobBoard);
    expect(publicApi.getPharmacyAdmins).toBe(getPharmacyAdmins);
    expect(publicApi.createMembershipInviteLinkService).toBe(createMembershipInviteLinkService);
    expect(publicApi.startDirectMessageByUser).toBe(startDirectMessageByUser);
    expect(publicApi.downloadChatAttachment).toBe(downloadChatAttachment);
    expect(publicApi.attendance).toBe(attendance);
    expect(publicApi.financeApi).toBe(financeApi);
  });
  it('keeps the four new ratings and talent operations on their canonical wire routes', async () => {
    const target = { target_type: 'worker' as const, target_id: 9 };
    const answer = { ...target, assignment_id: 17, would_work_again: false };
    const prompt = { mode: 'followup', assignment_id: 17, date: '2026-11-29' };
    const renewal = { id: 3, expires_at: '2026-12-29T00:00:00Z' };
    const confirmation = { ...renewal, availability_confirmation_due_at: '2027-01-29T00:00:00Z', availability_expires_at: '2027-02-05T00:00:00Z' };
    const calls = responses(prompt, { recorded: true }, renewal, confirmation);
    expect(await publicApi.getRepeatWorkPrompt(target)).toEqual(prompt);
    expect(await publicApi.submitRepeatWorkResponse(answer)).toEqual({ recorded: true });
    expect(await publicApi.renewExplorerPost(3)).toEqual(renewal);
    expect(await publicApi.confirmExplorerAvailability(3)).toEqual(confirmation);
    expect(calls.map(call => call.url)).toEqual([
      baseURL + '/ratings/work-again/?target_type=worker&target_id=9',
      baseURL + '/ratings/work-again/',
      baseURL + '/explorer-posts/3/renew/',
      baseURL + '/explorer-posts/3/confirm-availability/',
    ]);
    expect(calls.slice(1).map(call => call.init?.method)).toEqual(['POST', 'POST', 'POST']);
    expect(JSON.parse(String(calls[1].init?.body))).toEqual(answer);
  });

  it('downloads chat attachments only by authenticated message ID', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    configureApi({
      baseURL,
      getToken: () => 'user-token',
      fetchImpl: (async (url, init) => {
        calls.push({url:String(url), init});
        return new Response(new Blob(['private attachment']), {
          status: 200, headers: {'Content-Type':'application/pdf'},
        });
      }) as typeof fetch,
    });
    await expect(downloadChatAttachment(17)).resolves.toBeInstanceOf(Blob);
    expect(calls[0].url).toBe(baseURL + '/messages/17/attachment/');
    expect(new Headers(calls[0].init?.headers).get('Authorization')).toBe('Bearer user-token');
    await expect(downloadChatAttachment(-1)).rejects.toThrow('Invalid message ID.');
    expect(calls).toHaveLength(1);
  });
  it('scrubs deleted chat content but preserves a legitimate message',()=>{
    const row={id:4,conversation:2,body:'Private preview',original_body:'Original',attachment_url:'/media/private.pdf',attachment_filename:'private.pdf',created_at:'2026-10-26T00:00:00Z',sender:null};
    expect(mapChatMessage({...row,is_deleted:false})).toMatchObject({body:'Private preview',attachment_url:'/media/private.pdf'});
    expect(mapChatMessage({...row,is_deleted:true})).toMatchObject({body:'',original_body:null,attachment_url:null,attachment_filename:null});
  });
  it('retains array query values, false, zero, and query omission',()=>{
    expect(buildQuery({pharmacy:4,role:['PHARMACIST','INTERN'],active:false,page:0,none:null})).toBe('?pharmacy=4&role=PHARMACIST&role=INTERN&active=false&page=0');
  });
  it('preserves nullable membership identity and both published key conventions',()=>{
    const row = {id:7,user:null,pharmacy_id:4,role:null,employment_type:null,user_details:null,invited_name:'Fixture Contact',is_active:false};
    const output=mapMembershipSummary(row);
    expect(output).toMatchObject({...row,pharmacyId:4,invitedName:'Fixture Contact',employmentType:null,userDetails:null,email:null});
    expect(row).not.toHaveProperty('userDetails');
  });
  it('maps nested membership names without mutating the raw presentation',()=>{
    const details={id:9,first_name:'Fixture',last_name:'Worker',email:null};
    const row={id:7,user:9,role:'PHARMACIST',user_details:details};
    const output=mapMembershipSummary(row);
    expect(output.user_details).toEqual(details);
    expect(output.userDetails).toMatchObject({id:9,firstName:'Fixture',lastName:'Worker',email:null});
  });
  it('keeps raw public job-board records raw for the client presentation mapper',async()=>{
    const page={count:1,next:null,results:[{id:2,role_needed:'PHARMACIST',pharmacy_detail:null,slots:[]}]};
    responses(page);
    expect(await getPublicJobBoard({organization:3})).toEqual(page);
  });
  it('offers leave only for accepted pharmacy memberships with a membership id',()=>{
    const rows=[{organization_id:1,role:'ORG_ADMIN'},{pharmacy_id:1,role:'OWNER'},{id:3,pharmacy_id:2,role:'PHARMACIST',status:'ACCEPTED',is_active:true},{id:4,pharmacy_id:5,role:'PHARMACIST',status:'PENDING'}];
    expect(leaveRequestMemberships(rows as any)).toEqual([rows[2]]);
  });
  it('offers leave for a pharmacy membership in the login payload shape',()=>{
    const membership={id:3,pharmacy_id:2,pharmacy_name:'Example pharmacy',role:'PHARMACIST',employment_type:'CASUAL'};
    expect(leaveRequestMemberships([membership])).toEqual([membership]);
  });
  it('preserves role eligibility through public shift mapping',()=>{
    expect(mapShift({id:2,role_needed:'TECHNICIAN',can_apply:false})).toMatchObject({canApply:false});
    expect(mapShift({id:3,role_needed:'PHARMACIST',can_apply:true})).toMatchObject({canApply:true});
  });
  it('keeps mapped shifts and stable nested slot and assignment IDs',()=>{
    const row={id:2,role_needed:'PHARMACIST',pharmacy_detail:null,slots:[{id:5,date:'2026-10-12',start_time:'09:00:00',end_time:'17:00:00'}],slot_assignments:[{id:8,slot_id:5,slot_date:'2026-10-12'}]};
    expect(mapShift(row)).toMatchObject({id:2,roleNeeded:'PHARMACIST',pharmacyDetail:null,slots:[{id:5,startTime:'09:00:00'}],slotAssignments:[{id:8,slotId:5}],allowedEscalationLevels:[]});
  });
  it('keeps authoritative backend pagination links and counts',()=>{
    expect(toPaginatedList({count:70,next:'https://example.test/api/v1/items/?page=2',previous:null,results:[{record_id:3}]},camelCaseKeysDeep)).toEqual({count:70,next:'https://example.test/api/v1/items/?page=2',previous:null,results:[{recordId:3}]});
  });
  it('maps records in a native runtime that does not define File',()=>{
    vi.stubGlobal('File',undefined);
    expect(camelCaseKeysDeep({first_name:'Worker',row_ids:[{slot_id:4}]})).toEqual({firstName:'Worker',rowIds:[{slotId:4}]});
  });
  it('does not serialize Blob/FormData contents as ordinary JSON records',()=>{
    const blob=new Blob(['fixture']); const form=new FormData();form.append('file',blob,'fixture.txt');
    const output=camelCaseKeysDeep({file_data:blob,form_data:form});
    expect(output.fileData).toBe(blob);expect(output.formData).toBe(form);
  });
  it('uses the backend PharmacyAdmin pharmacy query rather than a scalar ignored by buildQuery',async()=>{
    const calls=responses([]);await getPharmacyAdmins({pharmacy:4});
    expect(calls[0].url).toBe(baseURL+'/pharmacy-admins/?pharmacy=4');
  });
  it('retains the pending-invitation membership ID guaranteed by the endpoint queryset',async()=>{
    const row={id:4,membership_id:7,pharmacy_id:9,pharmacy_name:'Fixture Pharmacy',admin_level:'MANAGER',job_title:'',membership_status:'PENDING'};
    responses([row]);expect(await getPendingPharmacyAdminInvitations()).toEqual([row]);
  });
  it('returns the direct invite DTO, not an Axios data wrapper',async()=>{
    responses({id:5,token:'fixture-token',pharmacy:4});
    const result=await createMembershipInviteLinkService({pharmacy:4});
    expect(result.token).toBe('fixture-token');expect(result).not.toHaveProperty('data');
  });
  it('sends a scalar partner user ID for direct chat',async()=>{
    const calls=responses({id:10,type:'DM',title:'Fixture'});
    await startDirectMessageByUser(9);
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({partner_user_id:9});
  });
  it('preserves chat message wire field names while mapping nested display identity',()=>{
    const row={id:10,conversation:7,sender:{id:3,user_details:{id:9,first_name:'Fixture',last_name:'Worker',email:null}},body:'Test',created_at:'2026-10-06T00:00:00Z'};
    expect(mapChatMessage(row)).toMatchObject({id:10,conversation:7,sender:{id:3,user_details:{id:9,firstName:'Fixture',lastName:'Worker',email:undefined}},body:'Test'});
  });
  it('preserves a chat message after its sender membership is removed',()=>{
    const row={id:10,conversation:7,sender:null,body:'Test',attachment_url:null,created_at:'2026-10-06T00:00:00Z'};
    expect(mapChatMessage(row)).toMatchObject(row);
  });
  it('retains the PIN pharmacy envelope actually returned by WorkerUpdatePinView',async()=>{
    const data={pharmacies:[{id:4,name:'Fixture Pharmacy',has_pin:true}]};responses(data);
    expect(await attendance.getPinPharmacies()).toEqual(data);
  });
  it('reads organization group member identity from the raw backend fields',async()=>{
    responses([{members:[{membership_id:6,pharmacy_id:4,pharmacy_name:'Fixture Pharmacy',member:{id:6,role:'PHARMACIST',employment_type:'LOCUM',user_details:{id:9,first_name:'Fixture',last_name:'Worker'}}}]}]);
    const result=await fetchOrganizationGroupMembers(3);
    expect(result[0]).toMatchObject({membershipId:6,userId:9,fullName:'Fixture Worker',employmentType:'LOCUM',email:null});
  });
  it('keeps Hub contact email absent in serialized presentation when absent on the wire',()=>{
    const post={id:2,body:'Fixture',author:{id:6,role:'PHARMACIST',employment_type:'LOCUM',user_details:{id:9,first_name:'Fixture',last_name:'Worker'}},attachments:[],comments:[],tagged_members:[],reactions:{},viewer_reaction:null};
    const output=JSON.parse(JSON.stringify(mapPost(post)));
    expect(output.author.userDetails).not.toHaveProperty('email');
  });
  it('preserves the finance decimal response wrapper and array prefill inputs',async()=>{
    const calls=responses({hours:'7.50'},{customer_id:0,source_assignment_ids:[7],lines:[]});
    expect(await financeApi.shiftHours({start:'09:00',end:'17:00'})).toEqual({hours:'7.50'});
    expect(await financeApi.internalPrefill([7])).toMatchObject({customer_id:0,source_assignment_ids:[7]});
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({assignment_ids:[7]});
  });
});

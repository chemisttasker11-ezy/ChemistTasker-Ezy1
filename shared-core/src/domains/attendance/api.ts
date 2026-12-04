import type {
    AttendanceWorkerStatus,
    LocationAttendanceStatus,
    LocationAttendanceChallengePayload,
    LocationAttendanceChallenge,
    LocationAttendanceClockPayload,
    LocationAttendanceClockResult,
    AttendanceClockResult,
    AttendanceClockOptions,
    AttendanceBreakResult,
    AttendancePinPharmacy,
    PendingAttendance,
    AttendanceTimeline,
    PendingKioskReview,
    DecideKioskReviewPayload,
    KioskReviewDecisionResponse,
    WorkerCoverTerms,
    AcceptWorkerCoverTermsPayload,
} from '../../contracts/attendanceRoster';
/** Domain-owned operations extracted from the established shared API. */
import { API_ENDPOINTS } from '../../constants/endpoints';
import { operationalRequest } from '../../transport/operational';
import type { ShiftEvidencePayload, WorkerShiftEvidence } from '../../contracts/offlineActions';

export function recordWorkerShiftEvidence(payload: ShiftEvidencePayload) {
    return operationalRequest<WorkerShiftEvidence>('/attendance/worker/shift-evidence/', {
        method: 'POST', body: payload,
    });
}

export function listWorkerShiftEvidence() {
    return operationalRequest<WorkerShiftEvidence[]>('/attendance/worker/shift-evidence/');
}
export const attendance = {
    getLocationStatus: (assignmentId?: number) => operationalRequest<LocationAttendanceStatus>(
        API_ENDPOINTS.attendance.workerLocationStatus,
        { query: assignmentId === undefined ? {} : { assignment_id: assignmentId } }),
    createLocationChallenge: (payload: LocationAttendanceChallengePayload) => operationalRequest<LocationAttendanceChallenge>(
        API_ENDPOINTS.attendance.workerLocationChallenge, { method: 'POST', body: payload }),
    clockByLocation: (payload: LocationAttendanceClockPayload) => operationalRequest<LocationAttendanceClockResult>(
        API_ENDPOINTS.attendance.workerLocationClock, { method: 'POST', body: payload }),
    getNoticeCode: (kind: 'pairing' | 'pin', authorizationId?: string) => operationalRequest<{
        code: string; client_kind?: 'NATIVE_OFFLINE' | 'WEB_ONLINE'; pharmacy_id: number; device_name?: string; expires_at?: string;
    }>(API_ENDPOINTS.attendance.kioskNoticeCode, { query: { kind, ...(authorizationId ? { authorization_id: authorizationId } : {}) } }),
    getWorkerStatus: () => operationalRequest<AttendanceWorkerStatus>(API_ENDPOINTS.attendance.workerStatus),
    clockIn: (qrToken: string, options?: boolean | AttendanceClockOptions) => {
        const opts = typeof options === 'boolean' ? { confirm_opposite: options } : (options || {});
        const body: Record<string, unknown> = { qr_token: qrToken };
        if (opts.confirm_opposite !== undefined) body.confirm_opposite = opts.confirm_opposite;
        if (opts.request_id !== undefined) body.request_id = opts.request_id;
        if (opts.expected_action !== undefined) body.expected_action = opts.expected_action;
        if (opts.observed_session_id !== undefined) body.observed_session_id = opts.observed_session_id;
        return operationalRequest<AttendanceClockResult>(API_ENDPOINTS.attendance.workerClockIn, { method: 'POST', body });
    },
    getWorkerCoverTerms: () => operationalRequest<WorkerCoverTerms[]>(API_ENDPOINTS.attendance.workerCoverTerms),
    acceptWorkerCoverTerms: (assignmentId: number | string, payload: AcceptWorkerCoverTermsPayload) =>
        operationalRequest<WorkerCoverTerms>(API_ENDPOINTS.attendance.workerCoverTermsAccept(assignmentId), {
            method: 'POST',
            body: {
                engagement_terms_accepted: payload.engagementTermsAccepted,
                independent_contractor_status_confirmed: payload.independentContractorStatusConfirmed,
                terms_version: payload.termsVersion,
            },
        }),
    breakStart: (breakKind?: 'PAID' | 'UNPAID') => operationalRequest<AttendanceBreakResult>(API_ENDPOINTS.attendance.workerBreakStart, { method: 'POST', body: breakKind ? { break_kind: breakKind } : {} }),
    breakEnd: () => operationalRequest<AttendanceBreakResult>(API_ENDPOINTS.attendance.workerBreakEnd, { method: 'POST', body: {} }),
    clockOut: (qrToken: string, options?: boolean | AttendanceClockOptions) => {
        const opts = typeof options === 'boolean' ? { confirm_opposite: options } : (options || {});
        const body: Record<string, unknown> = { qr_token: qrToken };
        if (opts.confirm_opposite !== undefined) body.confirm_opposite = opts.confirm_opposite;
        if (opts.request_id !== undefined) body.request_id = opts.request_id;
        if (opts.expected_action !== undefined) body.expected_action = opts.expected_action;
        if (opts.observed_session_id !== undefined) body.observed_session_id = opts.observed_session_id;
        if (opts.note !== undefined) body.note = opts.note;
        return operationalRequest<AttendanceClockResult>(API_ENDPOINTS.attendance.workerClockOut, { method: 'POST', body });
    },
    getPinPharmacies: () => operationalRequest<{
        pharmacies: AttendancePinPharmacy[];
    }>(API_ENDPOINTS.attendance.workerPinUpdate),
    updatePin: (pharmacyId: number | string, newPin: string) => operationalRequest(API_ENDPOINTS.attendance.workerPinUpdate, { method: 'POST', body: { pharmacy_id: pharmacyId, new_pin: newPin } }),
    getManagerPending: (pharmacyId: number | string) => operationalRequest<PendingAttendance[]>(API_ENDPOINTS.attendance.managerPending, { query: { pharmacy_id: pharmacyId } }),
    approve: (provisionalId: number | string, reason = '') => operationalRequest(API_ENDPOINTS.attendance.managerApprove, { method: 'POST', body: { provisional_id: provisionalId, reason } }),
    reject: (provisionalId: number | string, reason: string) => operationalRequest(API_ENDPOINTS.attendance.managerReject, { method: 'POST', body: { provisional_id: provisionalId, reason } }),
    correct: (eventId: number | string, correctedTimestamp: string, reason: string) => operationalRequest(API_ENDPOINTS.attendance.managerCorrect, { method: 'POST', body: { event_id: eventId, corrected_timestamp: correctedTimestamp, reason } }),
    getManagerTimeline: (sessionId: number | string) => operationalRequest<AttendanceTimeline>(API_ENDPOINTS.attendance.managerTimeline(sessionId)),
    // Expo's pairing prompt consumes these named operations. The Windows
    // Tauri/Rust kiosk retains its independent device protocol and transport.
    getKioskPairingOptions: (platform: 'mobile' | 'web' = 'mobile') => operationalRequest<{
        pharmacies: Array<{ id: number; name: string; timezone: string }>;
    }>('/attendance/kiosk/pairing/request/', { headers: { 'X-Client-Platform': platform } }),
    createKioskPairingCode: (pharmacyId: number, deviceName: string, platform: 'mobile' | 'web' = 'mobile', clientKind: 'NATIVE_OFFLINE' | 'WEB_ONLINE' = platform === 'web' ? 'WEB_ONLINE' : 'NATIVE_OFFLINE') => operationalRequest<{
        pairing_code: string;
        expires_in_seconds: number;
        client_kind?: 'NATIVE_OFFLINE' | 'WEB_ONLINE';
    }>('/attendance/kiosk/pairing/request/', {
        method: 'POST',
        headers: { 'X-Client-Platform': platform },
        body: { pharmacy_id: pharmacyId, device_name: deviceName, client_kind: clientKind },
    }),
    getManagerWorkerPins: (pharmacyId: number | string) => operationalRequest<{workers: Array<{membership_id: number; name: string; locked: boolean; needs_setup: boolean}>}>(API_ENDPOINTS.attendance.managerWorkerPins, { query: { pharmacy_id: pharmacyId } }),
    manageWorkerPin: (membershipId: number, action: 'unlock' | 'reset') => operationalRequest(API_ENDPOINTS.attendance.managerWorkerPins, { method: 'POST', body: { membership_id: membershipId, action } }),
    getManagerKioskDevices: (pharmacyId: number | string) => operationalRequest(API_ENDPOINTS.attendance.managerKioskDevices, { query: { pharmacy_id: pharmacyId } }),
    revokeManagerKioskDevice: (deviceId: number | string) => operationalRequest(API_ENDPOINTS.attendance.managerKioskDevices, { method: 'POST', body: { device_id: deviceId } }),
    getManagerPendingKioskReviews: (pharmacyId: number | string) =>
        operationalRequest<PendingKioskReview[]>(API_ENDPOINTS.attendance.managerKioskReviewPending, {
            query: { pharmacy_id: pharmacyId },
        }),
    decideKioskReview: (payload: DecideKioskReviewPayload) =>
        operationalRequest<KioskReviewDecisionResponse>(API_ENDPOINTS.attendance.managerKioskReviewDecide, {
            method: 'POST',
            body: payload,
        }),
};

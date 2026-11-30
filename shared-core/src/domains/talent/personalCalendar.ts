import { fetchApi } from '../../transport/application';
import { buildQuery } from '../../utils/serialization';

export interface CalendarBusyInterval { start_at: string; end_at: string }
export interface PersonalWorkOccurrence extends CalendarBusyInterval {
  key: string;
  kind: 'BOOKING' | 'ROSTER';
  timezone: string;
  busy_conflict: boolean;
}
export interface PersonalWorkSnapshot {
  account_id: number;
  start: string;
  end: string;
  complete: true;
  work: PersonalWorkOccurrence[];
}
export interface PersonalCalendarStatus {
  account_id: number;
  consent_id: string | null;
  export_enabled: boolean;
  import_enabled: boolean;
  revoked: boolean;
  sequence: number;
  synced_at: string | null;
  busy_count: number;
}
export interface PersonalCalendarConsent {
  account_id: number;
  consent_id: string;
  expected_consent_id: string | null;
  export_enabled: boolean;
  import_enabled: boolean;
}
export interface PersonalCalendarSnapshot {
  account_id: number;
  consent_id: string;
  sequence: number;
  window_start: string;
  window_end: string;
  busy: CalendarBusyInterval[];
}
function devicePath(deviceId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deviceId)) {
    throw new Error('Invalid calendar device identifier.');
  }
  return `/personal-calendar/${deviceId}/`;
}
/** Own-account only. Calendar names/titles/attendees are never transport fields. */
export const personalCalendar = {
  status: (accountId: number, deviceId: string) => fetchApi<PersonalCalendarStatus>(
    `${devicePath(deviceId)}${buildQuery({ account_id: accountId })}`),
  connect: (deviceId: string, body: PersonalCalendarConsent) => fetchApi<PersonalCalendarStatus>(devicePath(deviceId), {
    method: 'PUT', body: JSON.stringify(body),
  }),
  disconnect: (accountId: number, deviceId: string, consentId: string) => fetchApi<PersonalCalendarStatus>(devicePath(deviceId), {
    method: 'DELETE', body: JSON.stringify({ account_id: accountId, consent_id: consentId }),
  }),
  sync: (deviceId: string, body: PersonalCalendarSnapshot) => fetchApi<PersonalCalendarStatus>(`${devicePath(deviceId)}sync/`, {
    method: 'POST', body: JSON.stringify(body),
  }),
  work: (accountId: number, start: string, end: string) => fetchApi<PersonalWorkSnapshot>(
    `/personal-calendar/work/${buildQuery({ account_id: accountId, start, end })}`),
  busy: (accountId: number, start: string, end: string) => fetchApi<{ account_id: number; busy: CalendarBusyInterval[] }>(
    `/personal-calendar/busy/${buildQuery({ account_id: accountId, start, end })}`),
};

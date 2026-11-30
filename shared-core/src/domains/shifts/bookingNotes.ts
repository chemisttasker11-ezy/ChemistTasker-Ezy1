import { fetchApi } from '../../transport/application';

export interface BookingNoteBooking {
  assignment_id: number;
  worker_name: string;
  date: string;
  start_time: string;
  end_time: string;
  timezone: string;
  version: string;
}

export interface BookingNote extends Omit<BookingNoteBooking, 'version'> {
  id: string;
  body: string;
  created_at: string;
  author_label: string;
}

/** Private, current-authority projection; the wire names are deliberately preserved. */
export interface BookingNotesPanel {
  can_write: boolean;
  bookings: BookingNoteBooking[];
  notes: BookingNote[];
}

export interface BookingNoteWrite {
  assignment_id: number;
  expected_booking_version: string;
  request_id: string;
  body: string;
}

export const bookingNotes = {
  list: (shiftId: number) => fetchApi<BookingNotesPanel>(`/shifts/${shiftId}/booking-notes/`),
  add: (shiftId: number, body: BookingNoteWrite) => fetchApi<BookingNotesPanel>(`/shifts/${shiftId}/booking-notes/`, {
    method: 'POST', body: JSON.stringify(body),
  }),
};

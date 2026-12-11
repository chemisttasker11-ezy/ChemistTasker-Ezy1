/** Raw fields from team_calendar.serializers; date/time strings retain backend formatting. */
export interface WorkNoteAssigneeApi {
    id: number;
    membership_id: number;
    user_id: number | null;
    user_name: string;
    notified_at: string | null;
    created_at: string;
}
export interface WorkNoteChecklistItemApi {
    id: number;
    label: string;
    ordering: number;
    done: boolean;
    completed_by?: string[];
}
export interface WorkNoteApi {
    id: number;
    pharmacy: number;
    date: string;
    title: string;
    body: string;
    status: string;
    notify_on_shift_start: boolean;
    due_time?: string | null;
    can_sign_off?: boolean;
    planner_managed?: boolean;
    requires_on_duty_pharmacist?: boolean;
    signed_off_at?: string | null;
    signed_off_by_name?: string | null;
    is_general: boolean;
    recurrence?: string;
    assignees: WorkNoteAssigneeApi[];
    checklist_items?: WorkNoteChecklistItemApi[];
    created_by: number | null;
    created_by_name: string;
    created_at: string;
    updated_at: string;
}
export interface CalendarEventApi {
    id: number;
    pharmacy: number | null;
    organization: number | null;
    title: string;
    description: string;
    date: string;
    start_time: string | null;
    end_time: string | null;
    all_day: boolean;
    recurrence?: string;
    source: string;
    source_display: string;
    source_membership: number | null;
    is_read_only: boolean;
    created_by: number | null;
    created_by_name: string;
    created_at: string;
    updated_at: string;
}
export interface CalendarFeedApi {
    events: CalendarEventApi[];
    work_notes: WorkNoteApi[];
    date_from: string;
    date_to: string;
    pharmacy_id: number | null;
    organization_id: number | null;
}

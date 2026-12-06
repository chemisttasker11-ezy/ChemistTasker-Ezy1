import { useEffect, useId, useRef, type Dispatch, type SetStateAction } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";

type RecurrenceForm = {
  freq: string;
  interval: number;
  until: string;
};

export type CalendarEventForm = {
  title: string;
  date: string;
  allDay: boolean;
  startTime: string;
  endTime: string;
  description: string;
  recurrence: RecurrenceForm;
};

export type CalendarNoteForm = {
  title: string;
  body: string;
  date: string;
  notify: boolean;
  isGeneral: boolean;
  assigneeIds: number[];
  recurrence: RecurrenceForm;
};

type Setter<T> = Dispatch<SetStateAction<T>>;

type Props = {
  eventModalOpen: boolean;
  setEventModalOpen: Setter<boolean>;
  eventForm: CalendarEventForm;
  setEventForm: Setter<CalendarEventForm>;
  eventSaving: boolean;
  eventError: string | null;
  editingEventId: number | null;
  handleCreateOrUpdateEvent: () => void | Promise<void>;

  noteModalOpen: boolean;
  setNoteModalOpen: Setter<boolean>;
  noteForm: CalendarNoteForm;
  setNoteForm: Setter<CalendarNoteForm>;
  noteSaving: boolean;
  noteError: string | null;
  editingNoteId: number | null;
  handleCreateOrUpdateNote: () => void | Promise<void>;

  selectedPharmacyId: number | null;
  pharmacyMembers: any[];
  assigneeStatus: "loading" | "retryable" | "unavailable" | "ready";
  validAssigneeIds: number[];
  assigneeSelectionVerified: boolean;
  retryAssignees: () => Promise<void>;
  getMemberLabel: (member: any) => string;
};

export default function PharmacyCalendarDialogs({
  eventModalOpen,
  setEventModalOpen,
  eventForm,
  setEventForm,
  eventSaving,
  eventError,
  editingEventId,
  handleCreateOrUpdateEvent,
  noteModalOpen,
  setNoteModalOpen,
  noteForm,
  setNoteForm,
  noteSaving,
  noteError,
  editingNoteId,
  handleCreateOrUpdateNote,
  selectedPharmacyId,
  pharmacyMembers,
  assigneeStatus,
  validAssigneeIds,
  assigneeSelectionVerified,
  retryAssignees,
  getMemberLabel,
}: Props) {
  const assignmentId = useId();
  const recoveryRef = useRef<HTMLDivElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const showRecovery = !noteForm.isGeneral && assigneeStatus !== "ready";
  const emptyDirectory = assigneeStatus === "ready" && pharmacyMembers.length === 0;
  const obsoleteSelection = assigneeStatus === "ready" && noteForm.assigneeIds.length !== validAssigneeIds.length;
  const stableFocus = { outline: "2px solid var(--ct-accent-strong)", outlineOffset: 2 };
  useEffect(() => {
    if (!noteModalOpen || noteForm.isGeneral || document.activeElement !== recoveryRef.current) return;
    if (assigneeStatus === "retryable") retryRef.current?.focus();
    if (assigneeStatus === "ready" && !emptyDirectory) document.getElementById(assignmentId)?.focus();
  }, [assigneeStatus, assignmentId, emptyDirectory, noteForm.isGeneral, noteModalOpen, obsoleteSelection]);
  return (
    <>
      <Dialog open={eventModalOpen} onClose={() => setEventModalOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>Create Event</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} mt={1}>
            <TextField
              label="Title"
              value={eventForm.title}
              onChange={(e) => setEventForm((prev) => ({ ...prev, title: e.target.value }))}
              fullWidth
              required
            />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                label="Date"
                type="date"
                value={eventForm.date}
                onChange={(e) => setEventForm((prev) => ({ ...prev, date: e.target.value }))}
                InputLabelProps={{ shrink: true }}
                fullWidth
              />
              <FormControlLabel
                control={
                  <Switch
                    checked={eventForm.allDay}
                    onChange={(e) => setEventForm((prev) => ({ ...prev, allDay: e.target.checked }))}
                  />
                }
                label="All day"
              />
            </Stack>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                label="Start time"
                type="time"
                value={eventForm.startTime}
                onChange={(e) => setEventForm((prev) => ({ ...prev, startTime: e.target.value }))}
                disabled={eventForm.allDay}
                InputLabelProps={{ shrink: true }}
                fullWidth
              />
              <TextField
                label="End time"
                type="time"
                value={eventForm.endTime}
                onChange={(e) => setEventForm((prev) => ({ ...prev, endTime: e.target.value }))}
                disabled={eventForm.allDay}
                InputLabelProps={{ shrink: true }}
                fullWidth
              />
            </Stack>
            <TextField
              label="Description"
              value={eventForm.description}
              onChange={(e) => setEventForm((prev) => ({ ...prev, description: e.target.value }))}
              fullWidth
              multiline
              minRows={2}
            />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <FormControl fullWidth>
                <InputLabel id="event-recur-label">Repeats</InputLabel>
                <Select
                  labelId="event-recur-label"
                  label="Repeats"
                  value={eventForm.recurrence.freq}
                  onChange={(e) =>
                    setEventForm((prev) => ({
                      ...prev,
                      recurrence: { ...prev.recurrence, freq: e.target.value as string },
                    }))
                  }
                >
                  <MenuItem value="NONE">Does not repeat</MenuItem>
                  <MenuItem value="DAILY">Daily</MenuItem>
                  <MenuItem value="WEEKLY">Weekly</MenuItem>
                  <MenuItem value="MONTHLY">Monthly</MenuItem>
                </Select>
              </FormControl>
              {eventForm.recurrence.freq !== "NONE" && (
                <TextField
                  label="Interval"
                  type="number"
                  inputProps={{ min: 1 }}
                  value={eventForm.recurrence.interval}
                  onChange={(e) =>
                    setEventForm((prev) => ({
                      ...prev,
                      recurrence: {
                        ...prev.recurrence,
                        interval: Number(e.target.value) || 1,
                      },
                    }))
                  }
                />
              )}
            </Stack>
            {eventForm.recurrence.freq !== "NONE" && (
              <TextField
                label="Repeat until (optional)"
                type="date"
                value={eventForm.recurrence.until}
                onChange={(e) =>
                  setEventForm((prev) => ({
                    ...prev,
                    recurrence: { ...prev.recurrence, until: e.target.value },
                  }))
                }
                InputLabelProps={{ shrink: true }}
                fullWidth
              />
            )}
            {eventError && <Alert severity="error">{eventError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEventModalOpen(false)} disabled={eventSaving}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={handleCreateOrUpdateEvent}
            disabled={eventSaving || !selectedPharmacyId}
          >
            {eventSaving ? "Saving..." : editingEventId ? "Update Event" : "Create Event"}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={noteModalOpen} onClose={() => setNoteModalOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>Create Work Note</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} mt={1}>
            <TextField
              label="Title"
              value={noteForm.title}
              onChange={(e) => setNoteForm((prev) => ({ ...prev, title: e.target.value }))}
              fullWidth
              required
            />
            <TextField
              label="Date"
              type="date"
              value={noteForm.date}
              onChange={(e) => setNoteForm((prev) => ({ ...prev, date: e.target.value }))}
              InputLabelProps={{ shrink: true }}
              fullWidth
            />
            <TextField
              label="Details"
              value={noteForm.body}
              onChange={(e) => setNoteForm((prev) => ({ ...prev, body: e.target.value }))}
              fullWidth
              multiline
              minRows={3}
            />
            <FormControlLabel
              control={
                <Switch
                  checked={noteForm.notify}
                  onChange={(e) => setNoteForm((prev) => ({ ...prev, notify: e.target.checked }))}
                />
              }
              label="Notify assignees at shift start"
            />
            <FormControlLabel
              control={
                <Switch
                  checked={noteForm.isGeneral}
                  onChange={(e) =>
                    setNoteForm((prev) => ({
                      ...prev,
                      isGeneral: e.target.checked,
                      assigneeIds: [],
                    }))
                  }
                />
              }
              label="Applies to all staff (general note)"
            />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <FormControl fullWidth>
                <InputLabel id="note-recur-label">Repeats</InputLabel>
                <Select
                  labelId="note-recur-label"
                  label="Repeats"
                  value={noteForm.recurrence.freq}
                  onChange={(e) =>
                    setNoteForm((prev) => ({
                      ...prev,
                      recurrence: { ...prev.recurrence, freq: e.target.value as string },
                    }))
                  }
                >
                  <MenuItem value="NONE">Does not repeat</MenuItem>
                  <MenuItem value="DAILY">Daily</MenuItem>
                  <MenuItem value="WEEKLY">Weekly</MenuItem>
                  <MenuItem value="MONTHLY">Monthly</MenuItem>
                </Select>
              </FormControl>
              {noteForm.recurrence.freq !== "NONE" && (
                <TextField
                  label="Interval"
                  type="number"
                  inputProps={{ min: 1 }}
                  value={noteForm.recurrence.interval}
                  onChange={(e) =>
                    setNoteForm((prev) => ({
                      ...prev,
                      recurrence: {
                        ...prev.recurrence,
                        interval: Number(e.target.value) || 1,
                      },
                    }))
                  }
                />
              )}
            </Stack>
            {noteForm.recurrence.freq !== "NONE" && (
              <TextField
                label="Repeat until (optional)"
                type="date"
                value={noteForm.recurrence.until}
                onChange={(e) =>
                  setNoteForm((prev) => ({
                    ...prev,
                    recurrence: { ...prev.recurrence, until: e.target.value },
                  }))
                }
                InputLabelProps={{ shrink: true }}
                fullWidth
              />
            )}
            <FormControl fullWidth disabled={noteForm.isGeneral || assigneeStatus !== "ready" || emptyDirectory}>
              <InputLabel id="assignees-label">Assign to</InputLabel>
              <Select
                id={assignmentId}
                labelId="assignees-label"
                multiple
                value={validAssigneeIds}
                label="Assign to"
                onChange={(e) => {
                  const raw = e.target.value as (string | number)[];
                  const vals = raw.map((value) => Number(value));
                  setNoteForm((prev) => ({ ...prev, assigneeIds: vals }));
                }}
                renderValue={(selected) => {
                  const selectedIds = new Set(selected as number[]);
                  const names = pharmacyMembers
                    .filter((member) => selectedIds.has(member.id))
                    .map(getMemberLabel);
                  return names.join(", ");
                }}
              >
                {pharmacyMembers.map((member) => (
                  <MenuItem key={member.id} value={member.id}>
                    {getMemberLabel(member)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {!noteForm.isGeneral && (
              <Box
                ref={recoveryRef}
                tabIndex={-1}
                sx={{
                  "&:focus": stableFocus,
                  ...(!showRecovery && !emptyDirectory && !obsoleteSelection ? { "&:not(:focus)": { display: "none" } } : {}),
                }}
              >
                {assigneeStatus === "loading" && (
                  <Typography role="status" variant="body2" color="text.secondary">Loading staff…</Typography>
                )}
                {assigneeStatus === "retryable" && (
                  <Alert severity="warning" sx={{
                    "& .MuiAlert-message": { width: "100%", overflow: "visible" },
                    "& .MuiAlert-icon": { color: "var(--ct-status-amber-fg)", alignSelf: "start" },
                  }}>
                    <Typography variant="body2">Couldn’t load staff for this pharmacy. Your draft is still here.</Typography>
                    <Button
                      ref={retryRef}
                      type="button"
                      disableFocusRipple
                      color="inherit"
                      aria-label="Retry staff directory"
                      sx={{ mt: 0.5, ml: -1, minHeight: 44, "&.Mui-focusVisible, &:focus-visible": stableFocus }}
                      onClick={() => {
                        recoveryRef.current?.focus();
                        void retryAssignees();
                      }}
                    >
                      Retry staff directory
                    </Button>
                  </Alert>
                )}
                {assigneeStatus === "unavailable" && (
                  <Alert severity="info">Staff assignments aren’t available for this pharmacy.</Alert>
                )}
                {emptyDirectory && (
                  <Typography role="status" variant="caption" color="text.secondary">
                    No staff available to assign at this pharmacy.
                  </Typography>
                )}
                {obsoleteSelection && (
                  <Stack alignItems="flex-start">
                    <Typography role="status" variant="body2" color="text.secondary">
                      Some selected staff aren’t available. Remove them before saving.
                    </Typography>
                    <Button
                      type="button"
                      disableFocusRipple
                      sx={{ minHeight: 44, "&.Mui-focusVisible, &:focus-visible": stableFocus }}
                      onClick={() => {
                        recoveryRef.current?.focus();
                        setNoteForm(prev => ({ ...prev, assigneeIds: validAssigneeIds }));
                      }}
                    >
                      Remove unavailable staff
                    </Button>
                  </Stack>
                )}
              </Box>
            )}
            {noteError && <Alert severity="error">{noteError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNoteModalOpen(false)} disabled={noteSaving}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={handleCreateOrUpdateNote}
            disabled={noteSaving || !selectedPharmacyId || (!noteForm.isGeneral && !assigneeSelectionVerified)}
          >
            {noteSaving ? "Saving..." : editingNoteId ? "Update Work Note" : "Create Work Note"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

# M14 reminder slice (24 h and 2 h): for the owner to approve

29 November 2026. **Not built.** This slice starts only after the owner approves M1, because it reads M1's committed booking occurrences. It applies decision 51: 24 h and 2 h reminders go only to workers from outside the team, and own staff get roster publish and republish notices only.

Lines marked **my call** are defaults I chose. Confirm or change each one.

## What the worker gets
- A reminder 24 hours before each booked occurrence starts, and another 2 hours before.
- Reminders sit in the same Alerts inbox and follow the same app and email choices as other alerts. They form a new optional category, **Reminders**, which is on by default and can be switched off in Alert settings on web and Expo.
- Each reminder opens the booked occurrence. The pharmacy name and address appear only under the existing confirmed-booking rule.

## Who gets one
| Booking | Reminder? |
|---|---|
| Outside worker on a favourite, group, public or linked roster-cover booking, confirmed by card, Pills or free/trial | Yes |
| Own staff on the internal roster | No (roster publish/republish notices only) |
| Own staff booked through their pharmacy's public post (fee-waived path) | No |
| Offer accepted but waiting for payment, losing checkout, unpaid provisional, expired or declined offer | No |

The rule reads the relationship recorded on the booking when it was confirmed (`ShiftSlotAssignment.engagement_kind`, where staff employment means own staff). It does not use the worker's current memberships or the post's current visibility.

## How it works
1. **Source.** The source is M1's committed `ShiftSlotAssignment` rows: worker, booked date, booked local start, and the saved booking time zone from `organizations.timezone.get_booking_timezone(pharmacy, engagement_terms_snapshot)`. The start is converted once to a UTC instant. Recurring and overnight work use the real occurrence identity (`shifts.occurrences.booking_occurrence_id`, slot:date).
2. **Scheduler (my call).** A new Celery beat task runs every 5 minutes and looks for occurrences whose 24 h or 2 h due time has passed. It does not queue one future task per booking. A queued job cannot go stale this way: every run re-reads the current booking, worker, start time and status just before it sends. A cancelled or replaced booking is never found again, so it gets no reminder.
3. **No duplicates.** Each reminder goes through M14 `emit_alert` with key `reminder:{assignment_id}:{schedule_version}:{24h|2h}`. M14's per-recipient record of that key blocks a second send, whatever happens with beat overlap, retries or repeated confirmation callbacks. `schedule_version` is the booking's accepted-terms version, which only changes after a confirmed M1 amendment. **My call:** this needs no new scheduling table, because the alert record is the durable state.
4. **Late and missed reminders (my call).**
   - If a booking is confirmed after a due time has passed, that reminder is skipped. The 2 h reminder still goes out if it is still ahead.
   - If the scheduler was down, the 24 h reminder still goes out late, but only until the 2 h due time. The 2 h reminder still goes out, but only until the shift starts.
   - Nothing is sent after work has started.
5. **Accepted changes.** A pending proposal changes nothing. Once both sides accept a new start time, the new version gets its own reminders and the old version's unsent reminders are never found again. A change that only edits notes keeps the same version and timing. A pharmacy-profile edit (such as its time zone) does not move a reminder for a booking already confirmed.
6. **Cancel, suspension, replacement.** A booking that is withdrawn or cancelled after commit no longer matches, so it gets no reminder. A replacement booking has its own assignment and its own reminders.

## Cutover from the old reminder
Today, beat entry `shift-reminders-hourly` runs `client_profile.tasks.send_shift_reminders` (in `backend/shifts/tasks.py`) every hour at :15. It emails **every** assignment, own staff included, about 12 to 13 hours before start. It sends through `users.task_dispatch` without `suppress_auto_notification`, so each email also creates a generic app notification.
- **My call:** remove the beat entry as part of the same change that adds the new task, so no shift is covered by both schedules. For one release, keep the old task name registered as a no-op so any message already queued does not fail as unregistered. Delete it in the following release.
- Roster publish and republish notices stay as they are (M14).
- Deployment order: migrate (none expected), deploy workers with the new task registered, then switch beat. If async processing is down for a while, the catch-up rule in step 4 applies.

## Files expected
`backend/notifications/alerts.py` (two catalogue kinds, category `reminders`), `backend/notifications/services.py` (add `reminders` to the optional categories), a new reminder task in the shifts domain (it owns eligibility and recipients and calls `emit_alert`), `backend/core/settings.py` (beat swap), `backend/shifts/tasks.py` (no-op stub), shared-core alert preference labels, Vite `AlertsPage` settings and Expo `app/alert-settings.tsx` (one more category row), and tests.

## Acceptance before integration
- 24 h and 2 h each delivered once, including when beat overlaps or a task retries.
- No early or late drift across a DST change or an overnight shift.
- Short-notice confirmation follows step 4. Both preference channels apply.
- Cancellation, suspension and replacement stop stale reminders. An accepted time change re-times reminders. A notes-only change does not.
- A repeated confirmation callback adds no reminder.
- Recipients are private and routing is scoped. An old alert opened after a cancellation or pharmacy switch falls back safely.
- Test cases cover one own-staff roster worker, one own-staff public booking, and one booking from each outside tier.
- agy web and Expo visuals of the Reminders setting and a reminder alert.

## Open for the owner
1. Should Reminders be on by default for outside workers? (My call: yes.)
2. Should reminders also go to the pharmacy manager? (My call: no. Decision 51 names the worker only.)
3. Is it all right to retire the old 12-hour reminder completely, including the copy own staff get today? (My call: yes, per decision 51.)

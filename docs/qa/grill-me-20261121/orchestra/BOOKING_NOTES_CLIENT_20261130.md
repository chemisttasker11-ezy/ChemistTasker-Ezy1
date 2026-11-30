# Confirmed booking notes: Vite and Expo clients

## Scope and integration

This client slice continues the existing booking workflow from `9ca281e9`. The root agent owns the corresponding backend service, model, migration and notification producer in the separate `booking-notes` lane. This slice adds no backend mutations, pricing rules, booking-state transitions or deployment changes.

Both clients expose informational notes beside agreed terms on the confirmed and historical assigned/worker boards. Active manager cards expose the controls only when their existing projection contains confirmed assignments or booking changes; an accepted offer awaiting payment is insufficient. Worker mounts explicitly force read-only controls. Actual API authority remains server-owned.

The controls state that notes do not change accepted hours, pay or site and direct agreed changes to the existing booking-change workflow. Notes retain their worker/date/time/timezone and author context and render as plain text.

## Shared wire contract

The shared `bookingNotes` value is registered explicitly in the shifts domain, stable API exports and exact export ownership contract. It preserves the private endpoint's snake-case names:

- `bookingNotes.list(shiftId)` performs `GET /shifts/{id}/booking-notes/`.
- `bookingNotes.add(shiftId, body)` performs `POST` to the same path.
- `BookingNotesPanel` contains `can_write`, current `bookings[]` and immutable `notes[]`.
- `BookingNoteWrite` contains only `assignment_id`, `expected_booking_version`, `request_id` and `body`.

New submissions require a nonblank note of at most 2000 characters, explicit booking selection and an exact version match after a fresh authorized read. The UUID is generated only after that check. Inputs and double submissions are blocked while an operation is running.

An uncertain write retains the original UUID, text, assignment and booking version in the parent controller. Retrying first reads current authority, then submits that original request unchanged even when the booking has changed or disappeared. The backend resolves a recorded exact replay before checking the current booking version. A stale unrecorded request receives a rejection and requires explicit refresh/review before any new submission; the client never infers a commit by matching note text.

`can_write` means current management authority, including when `bookings[]` is empty. This preserves exact receipt recovery without enabling new notes for a removed assignment. Read-only or denied authority clears pending write state.

## Privacy and navigation

Account identity, session generation, post identity, read-only mode, current focus, component lifetime and operation generation fence all retained handlers and asynchronous results. Returning to the page rereads the private panel. Denied reads clear private notes, drafts and pending receipts. Backgrounded panels hide their private content while retaining same-scope uncertain requests for authorized recovery.

Only the open dialog mounts the unsaved-change guard. Closed cards make no private reads and register no navigation blockers; uncertain receipts remain in the parent hook when the dialog closes.

`booking_note_added` admits only `/dashboard/alerts` on Vite and maps that exact path to `/notifications` on Expo. Both use the existing persisted-receipt/current-account gates. Unknown `booking_note_*` kinds and alternate URLs are rejected. The generic native shift resolver rejects the booking-note prefix, and the existing `offer_requirements_*` rejection is retained. Merge the post-lifecycle lane's three inbox families additively.

## Verification

All commands ran with `NODE_PATH` unset to avoid global runtime dependency contamination.

| Gate | Result |
| --- | --- |
| Shared TypeScript build | Passed |
| Shared booking-note HTTP tests and exact export ownership | 28 passed |
| Actual Vite/Expo controls, real shared HTTP/auth transport, actual worker-card mounts and Vite receipt navigation | 54 passed |
| Native persisted inbox/push navigation and actual active/assigned parent boards | 88 passed |
| Full Vite application TypeScript (`tsconfig.app.json`) | Passed |
| Full Expo application TypeScript | Passed |
| Whitespace/diff validation | Passed |

The actual control cohort covers committed-then-amended/deleted exact replay, stale unrecorded 409, double taps, local body validation, current manager revocation, worker read-only behavior, same-id account replacement, session changes, delayed responses, focus denial and multiple closed-card guard isolation. Parent tests prove that awaiting-confirmation offers do not mount the manager notes control and that confirmed/history worker cards mount the read-only reader beside agreed terms.

The new cross-client control cohort is registered in `shared_core_consolidation_ci.yml`; shared tests are automatically included by Vitest. Existing parent and notification gates retain their assertions and include the new mounts/receipt family.

Evidence logs are under the workspace's `ci-recovery-evidence` directory:

- `booking-notes-shared.log`
- `booking-notes-clients-web-final.log`
- `booking-notes-clients-native.log`
- `booking-notes-web-types.log`
- `booking-notes-native-types.log`

The handover agent independently reviewed both complete hooks and both controls without editing them and found no concrete blocker in the requested retry, authority, focus, read-only or navigation-guard scope. Backend integration and hosted release acceptance remain with the root agent.

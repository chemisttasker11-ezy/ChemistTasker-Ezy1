# Booking-specific informational owner notes — 30 November 2026

Owner answer 199 / GM15-39 requests owner notes about a shift while chat remains available. Existing date/pharmacy calendar notes and mutually accepted amendment notes remain separate workflows.

## Implemented behavior

Current pharmacy roster managers can select a particular confirmed posted booking and add an informational note of up to 2,000 characters. The note records its worker, exact assignment/date, accepted wall times, frozen booking timezone, author and immutable booking-context version. It does not alter accepted hours, rate, work site, payroll, attendance or invoices. Later corrections use a new note; the API exposes no edit/delete action.

The selected assignment must belong to the exact post, be confirmed and published, and still belong to an active worker. Pending offers, internal roster drafts and released bookings cannot receive a new note. Reads are private/no-store and scoped to the current authorized manager or the original booked worker. The worker retains their own recorded history after team membership ends. Other workers and foreign managers cannot read or write the note.

Commands use a request UUID and the reviewed booking version. Canonical Shift → profiles → offers → users → slot → assignment locks serialize writes with current booking authority. Exact replay is resolved under current manager authority before checking a later booking version: a lost response after an amendment or deletion cannot create a second note. A changed body or another post using the same actor/request identity is refused. New stale submissions fail without writes.

`booking_note_added` is an optional offer-category receipt in the existing durable notification catalogue. App/email/push delivery and inbox reads require the exact recorded worker and the current same assignment/version. A released, unpublished, changed or removed booking suppresses an obsolete queued receipt while recorded note history remains available to the original parties. Only the finite authenticated alerts destination is allowed. Notification storage failure rolls back the note; missing production bindings fail closed.

## Source-specific verification

Base `9ca281e9040c016e24ec99b6b50783c01aaaee1f`, final code/test delta SHA256 `c2726c294523801b6be89ff68c475bdf845d0dc0b1457e8522cb006991b0b436`:

- `booking-notes-pg-02.log`: **118 real PostgreSQL tests passed**, zero skips, source unchanged, 35.653 seconds. The cohort includes 21 note tests, real row-lock waits, canonical agreements and requirements, exact serializer/startup contracts, and mandatory date/holiday/pricing guards.
- The first **72-test** PostgreSQL cohort passed unchanged. The final cohort adds a real manager proposal → worker acceptance → current note context sequence, pending-post scope refusal and an actor UUID racing across two different posts.
- Actual concurrent tests cover same UUID replay, changed body, manager revocation, booking-context changes, released booking, inactive worker and cross-post request identity. Existing payment/terms snapshots are not changed by note creation.
- Migration drift, offline holiday reconciliation and strict module/cycle checks passed. Exact architecture inventory remains zero direct and 36 combined cyclic edges.
- Independent read of model, service, API and current queued-receipt resolver found no concrete issue. Vite/Expo controls and their actual-handler evidence are delivered by the separate client slice and require combined acceptance after integration.

Migration `client_profile.0109_booking_information_notes` depends on 0107. The final integration must join this path with the independent 0108 post-lifecycle migration using an empty merge migration. No released migration is rewritten and no production migration is run.

The note preserves information; it is not agreement to new work or a financial correction. Package C, external providers/devices, and unresolved commercial decisions remain outside this feature.

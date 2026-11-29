# M1 completion — proposed change list (29 November 2026)
**State: scope submitted for owner review; not merge-ready.** Starting head of PR #271: `8f529acb285888b8f91483dd67dbbb82b191b907`; comparison integration head `7dd48c6b75bf96a37f8c7efbea01db5a365ba32c`. This branch continues the packaged M1, not a replacement for it.

## Change list / approval 1
- Pharmacy manager and worker: applying, offering and accepting do not reserve outside posted work. Confirm exact accepted occurrences; reduced dates require worker consent; first committed verified payment or trial confirmation wins; later overlapping paid attempts are refunded idempotently. Own staff on their own public post undergo public eligibility checks but use staff rates and no platform fee or trial usage. Internal roster and guarded own-team claims retain their own workflows.
- Complete broad PostgreSQL triage of billing, shifts, workforce, talent and client_profile; compare exact baseline and candidate test names. Fix defects in owning domain services; update obsolete exclusive-hold tests only with the approved rule and a positive/negative replacement. Preserve unrelated contract coverage.
- Fix the detected shifts/talent import cycle without changing the existing offer-by-reference URL, authentication, anonymity, or response shape. Keep booking authority in shifts and talent listing visibility in talent.
- Validate fee per worker booking, trial quota, competing payment/refund idempotency, assignment overlap, roster locks, AHPRA scope, deadline, accepted terms, reduced-date consent and amendment behavior.
- Vite Active Shifts and worker offer journey; Next checkout return where it owns the route; Expo offer review, confirmed shifts and native payment handoff. Shared-core operations only. Do not introduce new UI without the required frontend rules and parity checks.
- Notifications: one booking-confirmed event per booking and recipient; expiry, competing offers, and optional interest-only applicant notice via M14; test real combined producers and receiver without duplicate legacy sends.
- API/migrations: no new schema change expected for triage; explain any contract change, preserve released migrations and deployed task names, record API replay, URLs, OpenAPI and Celery identity.
- Acceptance: final head must have zero M1-caused broad PostgreSQL failures; focused booking policy and race suite, full applicable CI, shared-core, all three clients, migration drift, architecture and API audits. No merge/deploy.

## My calls: confirm or change
- Add an optional generic application-not-selected notice, only when the relevant work is filled; never disclose the winner or pharmacy identity to an unbooked applicant.
- Follow the latest 29 Nov approval of 10 total trial shift-days in two calendar months, not the earlier weekly/monthly limits; preserve the already implemented activation definition until separately confirmed.
- Preserve current safe refusal of hours/break amendments on recurring or payroll-locked work pending a specific owner-approved redesign. Preserve the scoped anonymous Talent offer journey.

## Exact starting-head evidence (in progress, not final gate)
- Prior local candidate: 1039 broad PG tests, 36 failures and 5 errors before two AHPRA test fixes; full baseline comparison log not packaged. Earlier 74/74 focused PG result is not exact combined-head evidence.
- CI shared-core strict ownership fails for three M2 direct mobile API calls (runs 46224021679, jobs 141224983908 and 141224983952); separate M2 lane, not M1.
- CI import graph scanner fails with direct cycle shifts/talent (run 46224021679, job 141224984005). M1 introduced the talent booking edge.
- No final-head test claims. The container has git, Node and Python but cannot resolve github.com; no gh, Docker or psql found. Use the GitHub connector and hosted workflows, per the Library senior handbook. The owner must run the missing local gates if hosted coverage is incomplete.
- Owner/local: Docker Desktop, agy visual review, native Expo and real iPhone, Windows kiosk if affected, live Stripe test mode, production-like backup rehearsal where applicable, staging and production remain owner-controlled. Never deploy or merge.

## Independent completion checkpoint — 29 November 2026

**Mode:** Light Senior Review during development; targeted tests and failure-led fixes. Full Senior Package only at final acceptance, not after each code batch. Owner directs independent completion; do not wait for another agent. Keep PR draft, no merge or deploy.

### Committed implementation
- `3a05c702`: consumer-owned Talent booking port wired through composition; removed Talent/Shifts direct cycle, retained authorization and anonymity, guard whole-shift booking when all occurrences assigned. Additive serializer contract pins and regression tests.
- `a68bdad5`: move signal wiring to composition to avoid reverse Notifications/Shifts edge; preference-aware, generic application-not-selected notice when relevant scope is filled; actual paid webhook + catalogue receiver regression coverage for partial scope, opt-out, duplicate replay and competing offer.
- `637f70ad`: legacy unbound checkout expiry after savepoint rollback, locked period and historical semantics preserved; public-audience revalidation under lock in claim path; direct public manual assignment refused and staff credential policy tests updated with controls.
- `97012edc`: dedicated hosted PostgreSQL 16 triage workflow, comparing the identical five-domain suite on `7dd48c6b` and exact M1 head, plus focused booking suite. Disposable CI databases; no secrets or live services.
- `39023eaa`: explicit empty selection is not a wildcard; compare frozen occurrence IDs against the current expanded selection before charging/confirming, refuse deleted selections, handle legacy null slot dates, keep roster acceptance's separate legacy notices. Regression tests added.
- This checkpoint regenerates the runtime cycle inventory from the exact CI scanner output for `39023eaa`; no baseline/allowlist edits, no new cyclic pairs. Direct cycles: 0; combined cyclic edges: 37 (previous 37).

### Observed gates, not final acceptance
- [PR #272](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/272) on `grill/m01-booking-completion`, stacked on #271. [CI on code head 39023eaa](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46225029848): direct and combined import-cycle guards passed; generated inventory check failed before this regeneration; changed-line shared-core boundary passed; full-tree transport ownership still fails on three inherited M2 mobile calls. The latter is a separate M2 obligation, not waived. Roster, backend, PostgreSQL and client gates incomplete; no pass inferred from skipped jobs.
- [Dedicated PG run](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46225029856) on code head was pending at inspection. Earlier run [46224897618](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46224897618) was superseded while the candidate broad job was running; not evidence of final success. Inspect exact current-head workflow and individual job logs. Baseline and candidate must both finish before certifying zero M1-caused failures.
- No new migrations or API route changes in these batches. API replay, URL/OpenAPI and Celery identity, visual review and full acceptance remain open. Hosted source editing is available; this session cannot clone the repository locally or run Docker/psql. Real native, agy and Stripe test-mode verification remain local gates.

### Next work (continue M1, no milestone switch yet)
1. Use PG baseline/candidate failure names and tracebacks; classify and fix real defects before changing any legacy expectation. Keep focused gates running. In `test_shift_actions_contract.py`, replace invalid empty engagement-term mocks with valid occurrence snapshots for scoped booking tests; distinguish unpaid competing posted accepts from confirmed worker overlap. Preserve internal/roster legacy hold behavior; modern free/trial and public own-staff confirmations require a manager. Keep real PostgreSQL race controls.
2. Verify public own-staff pricing through actual offer, accept, manager confirmation with verified credentials, no platform fee or trial usage, and no direct assign. Preserve internal claim behavior and staff-only rate visibility. Verify group warning and public credential boundaries separately.
3. Cover notification privacy and delivery failure isolation against real M14 receivers, legacy roster fallback, optional interest-only notice, one confirmed event per recipient, and no duplicate send. Maintain historical contract assertions where still applicable.
4. Trace explicit-slot and whole-post expiry/availability before acceptance, and amendment revised-pay review (decision 1). Move added business logic out of views/serializers into owning services without bypassing old contracts. Do not relax guards to make tests green.
5. Verify Vite/Next-owned/Expo parity, all M1 scope and owner questions; then exact-head gates and full Senior Package at final acceptance. Update this handover and the PR with actual results. Start M14 reminders (24h/2h outside-team posted bookings only) only after M1 is independently verified and ready; record remaining approval gates. No merge without owner.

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

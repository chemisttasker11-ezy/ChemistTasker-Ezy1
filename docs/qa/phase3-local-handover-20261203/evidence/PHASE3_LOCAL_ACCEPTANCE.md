# Phase 3 local web and backend acceptance

> Historical checkpoint. The cumulative [publication handover](../README.md) records later results and current dispositions.

The current Phase 3 candidate, live QA receipt and dispositions for all 379 answers are in the latest handover. This page retains the original checkpoint evidence. [Current local acceptance](PHASE3_CURRENT_LOCAL_ACCEPTANCE.md) · [Alert-preference continuation](PHASE3_GM22_20_CONTINUATION.md) · [Original clean closeout](PHASE3_CLOSEOUT.md)

Candidate `ed8569318a13a6cfb4b3eea82cadc06c6bb40ea1`, branch `local/phase3-m14-occurrence-link`. Owner direction covers Vite, Next and backend. Native, the five unresolved policy decisions and designated staging sit outside this checkpoint. All data used for execution is synthetic.

## Original answer reconciliation

The supplied 379 rows and the versioned answer file match line by line. The three audit files cover 130, 130 and 119 unique ordinals with the corresponding original IDs. Look for the direct source disposition under each audit’s follow-up section. Rows that still cite a historical lead require current source and runtime review. The six 1 December policies and the owner’s M1 clarification supersede conflicting earlier wording.

- [Answers 001–130](acceptance-answers-001-130.md)
- [Answers 131–260](acceptance-answers-131-260.md)
- [Answers 261–379](acceptance-answers-261-379.md)
- [Owner decisions, walkthrough and previous evidence](PHASE3_WEB_BACKEND_HANDOVER.md)

## Differences observed and disposition

| Answer or gate | Change in this candidate | Acceptance still required |
| --- | --- | --- |
| Account erasure, confirmed D59 and GM26-Q39 disclosure | Celery Beat now invokes the existing due account-deletion processor every five minutes and retries profile-file erasure every 15 minutes. The lifecycle still controls due dates, access revocation and financial/support retention. | Exercise the scheduled path in a disposable environment and verify the local scheduler contract and account lifecycle tests. |
| GM15-47, ordinal 202 | The cancellation bands and version now travel in the same terms the worker reviews and accepts. Card, Pills and free manager actions share a Vite booking card which displays the worker’s frozen bands for the current offer selection. The fee endpoints use the same bands as the disclosure. | Verify explicit manager acknowledgement is bound to the reviewed version across card, Pills and free paths. Cover the unchanged historical snapshot path and product agreement presentation. |
| Authenticated availability route breadth | The test now waits for the availability heading and location control. Google Maps retries repeatedly prevented its previous network-idle check from completing. The three role cases passed during development. | Full final-SHA Playwright gate. |
| GM-21-W01, ordinal 004 | Current ordinary-goods policy blocks medicine category transactions. The approved verified-pharmacy S2 pathway still requires state-specific review, gated implementation and explicit release approval. | S2 remains closed under the recorded launch constraint. |
| OpenAPI | The full schema emits. The 301 unique errors and 631 unique warnings match the predecessor totals. Diagnostic comparison after stripping line numbers and variable serializer-exception details found 926 normalized entries in each log, with zero differences. | Full schema quality is still open on the existing diagnostics. |


## Local execution evidence

| Gate | Results and evidence |
| --- | --- |
| Named backend SQLite contracts | 238 executed, 229 passed and 9 skipped. Includes the verified due-erasure schedule, archived identity and the exact worker cancellation-terms integration. Test log |
| Vite Playwright fixtures | 240 passed, 14 skipped. The availability fix passed in the full fixture run. Vite test and build log |
| Shared Core | 1,118 passed after allowing 30 seconds for individual tests on the Windows workstation. The default timeout expired in two existing TypeScript compiler tests during simultaneous QA runs. [Shared Core log](ed856931-shared-local-capacity.log) |
| Next, Vite and kiosk builds/types | Next build and type check, Vite production fixture build and type check, Shared Core build and kiosk typecheck passed. The 129 Next Node checks passed. Builds · Next checks |
| Architecture and repository security | Four static audits and all five repository-security steps passed. Static audit · [Security](ed856931-security-workflow.log) |
| Django and OpenAPI | System check and migration drift passed. Full OpenAPI generates with the same normalized diagnostics as its predecessor. Checks · [Schema diagnostic log](ed856931-openapi.log) |
| Broad backend discovery diagnostic on the predecessor | Unfiltered SQLite discovery at `26f057ec8a871f904cb1f9cfcd1af28802ec2955` ran 4,733 cases with 70 failures, 74 errors and 528 skips. It includes PostgreSQL-specific tests and additional date, backend and runner dependencies outside the named SQLite cohorts. Each failure still needs its own disposition before treating this as a clean comprehensive verdict. Discovery log |
| PostgreSQL contract tests | 186 passed. The cohort includes exact worker terms, automatic-erasure lifecycle, cancellation, payments, competition, reminders, provider request contracts and PostgreSQL recovery guards. It uses the existing disposable test schema on PostgreSQL 16.15. [PostgreSQL log](ed856931-postgres-contracts.log) |
| Broader privacy/calendar contracts | 335 executed, with 327 passed, 7 skipped and the intentional PostgreSQL-only raw-trigger assertion failing on SQLite. Its PostgreSQL rerun is reported separately. SQLite coverage log |
| Raw history mutation protection | The previously misrouted test passed on PostgreSQL. [Trigger test](ed856931-postgres-support-immutability.log) |
| Populated restore | Backed up to PostgreSQL custom format, restored into an empty database, ran current application verification and compared all 277 tables. Explicit fixtures cover cancellation replacement, referee request, encrypted financial identity, support history and personal-calendar consent and busy intervals. The prior handover has the historical populated upgrade and baseline rollback. [Restore log](ed856931-real-postgres-restore.log) |
| Seeded Next and Vite browser | All 10 passed with the repository's Windows host Python fixture mode. I stopped the verified disposable server process tree after test execution stalled during teardown. The test runner then reported 10 passed and exit 0. [Seeded browser log](ed856931-seeded-browser.log) |
| Docker authenticated browser | All 3 passed using the locally built disposable backend image. Covers session isolation and authenticated invoice behavior. Authenticated log |
| Signed-in M1 booking | Delegated manager and outside locum signed in separately. The offer terms API returned all five versioned bands. The manager's booking card displayed the worker's frozen policy, and the confirmation named both original dates while the shorter proposal was pending. The manager confirmed the original dates using the trial path. The worker acceptance in this walkthrough was an authenticated browser API action. [Walkthrough](ed856931-signed-in-booking.log) · [Manager before booking](images/ed856931-booking/m1-pending-desktop.png) · [Phone confirmation](images/ed856931-booking/m1-confirm-phone.png) |
| Phone booking interaction | At 390px the primary action was in view and passed a browser hit-test. Selecting it opened the real booking confirmation, and the manager confirmed both original dates from the phone-width dialog. The primary action measured 40px high. Browser evidence · Updated phone capture |
| agy visual review | Initial screenshots produced one blocker because the phone action capture missed the button. The fresh 390px capture and actual pointer test resolved it. Agy passed the follow-up, recording the 40px button height and other polish as non-blocking. [Initial review](ed856931-agy-g2/final.txt) · [Follow-up](ed856931-agy-phone-g2/final.txt) |

## Readiness

This section records the `ed856931` checkpoint. The later clean `bdf83951` candidate passed web/backend GM15-47, Windows appearance and authenticated Docker. The continuation lists remaining sign-off conditions with current evidence. [Current sign-off](PHASE3_SIGNOFF_CONTINUATION.md)

Local web and backend acceptance remains open. The named contract and functional gates above pass for their recorded scope. The remaining approval gap for GM15-47 is an explicit manager acknowledgement tied to the exact policy version on card, Pills and fee-free confirmation. The manager currently sees the worker's frozen cancellation table before those actions. The acceptance evidence still does not include a separately recorded explicit manager confirmation of that version. This affects shared booking endpoints used by more than one client.

The original answer inventory is complete. Each audit file separates direct current-source observations from historical pointers. Rows still carrying only a historical pointer need further current-source and runtime review. Whole-schema diagnostics remain at the predecessor level. Full Windows appearance comparison with regenerated approved references and formal performance sign-off remain open. Designated staging, native and the five parked policies remain separate. No push, merge or staging operation occurred. The disposable PostgreSQL, Vite, backend and Docker acceptance servers have stopped.

# Phase 3 resumed closeout

> Historical checkpoint. The cumulative [publication handover](../README.md) records later results and current dispositions.

Local candidate `4641e058f29170cbac69237730a87f61a8d80238` on `local/phase3-m14-occurrence-link`. The parent is `7072f043d94393290c3a8c3d600f442fa5e1933b`. The four changed tracked files are Django settings, notification delivery, its Celery task and its delivery regression tests. The `frontend_web`, `frontend_mobile`, `shared-core` and gate script trees have matching Git tree IDs across these commits. Input identity

## Full Isolated QA

| Gate | Result and provenance |
| --- | --- |
| Shared Core, Vite, Next and Expo-side | `7072f043` recorded 1,118 Shared Core, 623 Vite, 75 Next and 1,403 Expo-side passes. Their source trees are identical on `4641e058`. The builds, lint and boundary checks also passed in that invocation. [Full invocation](7072f043-full-isolated-docker.log) |
| Windows appearance | Exact `7072f043` recorded 24 passes, 0 failures, 0 skips and 0 retries against the approved references. The candidate web tree is identical. Appearance report |
| Windows performance | Exact `7072f043` recorded eight paired passes with six samples per variant at 390px and 1440px. Maximum candidate median readiness was 1,886 ms, LCP 1,330 ms and CLS 0.0243. API request medians matched and Active Shifts increased by 626 gzip bytes. The candidate web tree is identical. Paired performance |
| Tauri and Rust | `cargo test --locked` recorded 5 passes, 0 failures and 0 ignored on exact `7072f043`. The Tauri source is identical on `4641e058`. [Rust](7072f043-full-isolated-rust-resume.log) |
| Django checks and SQLite | Exact `4641e058` passed the Django system check, migration drift check and all 12 isolated SQLite cohorts. They ran 1,893 cases with 1,676 passes, 0 failures and 217 skips. The prior exact run recorded 1,672 passes with the same skips. The four new notification retry regressions account for the difference. [Exact backend phase](4641e058-full-isolated-backend.log) |
| Broad PostgreSQL | Exact `4641e058` applied migrations and completed all 2,454 Django cases with 0 failures, 0 errors and 0 skips on disposable disk-backed storage and private loopback. Django printed `OK` after 4,777.628 seconds, followed by `PHASE_PASS=postgres`. The wrapper then exited 127 when Bash read a trailing fragment after I edited the wrapper during the run. The raw receipt retains both outcomes. The previous `7072f043` run had 7 failures and 442 errors after fixture guards rejected its bridge hostname and the database mount filled. [Exact PostgreSQL result](4641e058-full-isolated-postgres.log) · [PostgreSQL server log](4641e058-full-isolated-postgres.log.database.log) · [First result](7072f043-full-isolated-postgres-resume.log) |
| OpenAPI | Exact `4641e058` output is byte-identical to `025853b1` and `bdf83951`, at SHA-256 `03902e2fb8323f2d3d8da043f191d78f7c54ec3c1e5651118369a1110f534193`. Validation reports 301 unique errors and 631 unique warnings, with no regression against the accepted diagnostics baseline. [Exact diagnostics](4641e058-openapi.log) |
| Architecture | The architecture, Shared Core, API v1 cutover and strict Shared Core boundary checks passed on `4641e058`. The strict baseline is `33d32617158f32a70077b20515c13c83b8244cea`. [Exact audits](4641e058-architecture.log) |

The acceptance receipts come from separate stage invocations. The PostgreSQL pass is the Django result from the corrected run. The initial adapter failure and the later wrapper exit remain visible. Docker cleanup independently confirmed zero remaining task containers and zero task networks. Docker Desktop was left running. [Cleanup](4641e058-cleanup.log)

The accepted signed-in booking evidence includes card, Pills and fee-free, the exact version checks and vetoes, and the pending reduction M1 coverage. The signed-in Docker browser also recorded all 3 passes on `7072f043`. The independent agy review of the booking dialogs recorded zero blockers. The populated restore compared 277 tables and verified the five expanded fixture families covering cancellation replacement, referee requests, encrypted financial identity, append-only support history and personal-calendar consent and busy intervals. The checked migrations, fixture definitions and recovery commands match that restore checkpoint. [GM15-47, agy review and restore](PHASE3_CLOSEOUT.md) · Signed-in browser · [Recovery input comparison](4641e058-restore-inputs.log)

## GM22-26 push recovery

The exact request-level recovery allows two retries after 30 seconds and 120 seconds for provider rate limiting or a definitive Expo 5xx request rejection without accepted tickets. It queues the existing notification ID and original device IDs after database commit. Each retry rechecks the current recipient and notification authorization, active devices and opt-out, and expires the notice at ten minutes. The in-app row remains the durable record. Ambiguous responses and accepted push tickets go through the existing delivery behavior. The focused exact run recorded 44 passes, 0 failures and 0 skips. Provider receipt reconciliation, mixed-version worker deployment and installed-device checks remain open. [Expo provider response contract](https://docs.expo.dev/push-notifications/sending-notifications/) · Reproduction · [Local focused cohort](4641e058-push-retry-focused.log)

The Windows diagnostics cohort passed the new retry cases and 102 of 109 total. Six PostgreSQL-only cases skipped. The existing Windows OCR test could not reopen an active temporary image handle. The case and OCR implementation are unchanged. The Linux backend phases use the normal CI filesystem semantics. Windows diagnostic

## Answer register and release holds

All 379 original answer IDs are represented. The `7072f043` reconciliation updated 51 dispositions relative to the earlier combined ledger. The `4641e058` register updates 84 dispositions. It has 136 rows marked source located with acceptance open and 31 rows marked earlier source review with acceptance open. Every row in both groups has current source pointers. Other rows set out specific rendered, hardware and provider conditions. Current 379-answer ledger

| Follow-up cohort | Pass | Fail | Skip |
| --- | ---: | ---: | ---: |
| [Earlier named criteria](7072f043-answer-criterion-followup.log) | 121 | 0 | 1 |
| [Cancellation and ratings](7072f043-answer-cancellation-ratings.log) | 69 | 0 | 9 |
| [Explorer onboarding and Talent](7072f043-answer-explorer-followup.log) | 46 | 0 | 1 |
| [Worker cancellation, notes and admin](4641e058-answer-cancellation-approval.log) | 55 | 0 | 4 |
| [Authentication](4641e058-answer-authentication.log) | 58 | 0 | 0 |
| [Marketplace](4641e058-answer-marketplace.log) | 85 | 0 | 10 |
| [Marketplace publication](4641e058-answer-marketplace-publication.log) | 10 | 0 | 1 |
| [Booking](4641e058-answer-booking.log) | 114 | 0 | 6 |
| [Chat and Hub](4641e058-answer-chat-hub.log) | 40 | 0 | 0 |
| [Onboarding](4641e058-answer-onboarding.log) | 64 | 0 | 0 |
| [Talent and availability](4641e058-answer-talent-availability.log) | 67 | 0 | 4 |
| [Staff authority](4641e058-answer-staff-authority.log) | 80 | 0 | 0 |
| [Billing and worker finance](4641e058-answer-billing-finance.log) | 112 | 0 | 2 |
| [Shift escalation](4641e058-answer-shift-escalation.log) | 87 | 0 | 0 |
| [Attendance history](4641e058-answer-attendance-history.log) | 52 | 0 | 1 |
| [Booking agreements and checkout withdrawal](4641e058-answer-booking-agreements.log) | 17 | 0 | 0 |
| [Current preference API](4641e058-answer-event-preference.log) | 1 | 0 | 0 |

- **Expo GM15-47.** The previously verified published source `ae7c51753e19c6a54a7ac633fa17ea669a24bc44` passed 63 selected component and eight native config tests, and includes the named posting pattern, quote-selector and recovery fixes. That local copy still sends the legacy card, Pills and fee-free request shape. The exact frozen policy acknowledgement for new bookings is needed in all three Expo actions, followed by installed Android and iOS acceptance on an agreed combined revision. [Published-source verification](PHASE3_SIGNOFF_CONTINUATION.md)
- **GM22-20.** Alert delivery still uses category-level app and email preferences, alongside separate push categories and quiet hours. The authenticated run returned 400 for a kind-only preference and 200 for the existing category control. The approved per-notice selection needs end-to-end event-level preferences and a compatible client contract. [Exact test](4641e058-answer-event-preference.log)
- **Other acceptance.** The ledger records specific remaining sign-in, rendered, provider and hardware checks. The full list of five deferred owner policies remains in the handover. [Handover](PHASE3_WEB_BACKEND_HANDOVER.md)

## Reproduction commands

From the evidence directory with Git Bash on Windows, the backend invocations use the named phase from the candidate's `scripts/run-staging-qa.sh`.

```bash
bash ./closeout-full-isolated-resume.sh postgres 4641e058f29170cbac69237730a87f61a8d80238 ../phase3-web-33d32617 ./4641e058-full-isolated-postgres.log
bash ./closeout-full-isolated-resume.sh backend 4641e058f29170cbac69237730a87f61a8d80238 ../phase3-web-33d32617 ./4641e058-full-isolated-backend.log
```

The focused Python logs start with the exact test labels, flags and candidate SHA. The Windows runner executes the production Vite build, paired Chromium performance command and 24-case Playwright appearance comparison against the existing approved references. Windows runner

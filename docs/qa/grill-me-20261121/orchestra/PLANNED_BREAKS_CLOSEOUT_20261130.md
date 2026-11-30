# GM-08-Q09 — scheduled paid and unpaid breaks

## Owner requirement and completed behavior

The owner answer in `codex-handover/research/answers-all-379.txt`, row 135 / GM-08-Q09, requests optional roster breaks, a chosen time, a displayed duration and paid flag: paid 10 minutes and unpaid 30 minutes. Section K of `codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md` repeats these two optional break types. This slice completes that requirement through the existing roster, attendance and timesheet paths.

Managers can add a paid 10-minute or unpaid 30-minute break, choose its pharmacy-local start, remove a planned break, and save the schedule in Vite and Expo. The canonical server rejects invalid types/durations, malformed times, overlapping plans, and plans outside the dated shift. Overnight schedules resolve to the correct local occurrence; nonexistent daylight-saving times are rejected. Assignment projections use the saved booking timezone when present.

The plan follows roster copy, week templates, staff/vacant/stacked projections, worker published-roster views and publication audit. Published slots and retained cover history keep their existing write guards. Editing without changing the plan preserves an older unscheduled unpaid duration; the Vite plan-only editor cannot silently save an unchanged legacy plan as empty. Creating an invalid plan rolls back its shift container.

The only incidental copy repair preserves a FIXED shift's existing `fixed_rate` when copying its week. The old copy path copied the rate type without its required value, preventing this existing operation from completing.

## Evidence and paid-time rules

The scheduled plan and recorded attendance remain separate:

| Input | Meaning | Calculation |
| --- | --- | --- |
| Scheduled PAID break | Optional roster expectation, 10 minutes at the chosen local time | Never a deduction or automatic credit |
| Scheduled UNPAID break | Optional roster expectation, 30 minutes at the chosen local time | Supplies the existing unpaid planned-duration comparison; never an additional actual deduction |
| Recorded PAID `BREAK_START` | Explicit worker choice, retained with immutable attendance evidence | Its recorded elapsed duration is included in worked/reviewed time once |
| Recorded UNPAID `BREAK_START` | Explicit worker choice | Its recorded elapsed duration remains excluded from worked time |
| Older untyped `BREAK_START` | Existing evidence with no paid/unpaid claim | Retains the previous unpaid calculation |

There is no classification based on overlap with a roster plan. Recorded duration remains based on the actual break events; this change does not manufacture an end event, automatically end a break, or cap recorded timestamps to the planned duration.

The existing `planned_break_minutes` scalar continues to mean unpaid planned minutes. New projections also expose planned paid, unpaid and total minutes, the local schedule, dated start/end, timezone, slot identity and `ROSTER_PLAN` provenance. Timesheets separately show actual work, recorded paid/unpaid breaks, and legacy untyped minutes. Locked payroll CSV rows read these values from their frozen manifest, including planned schedule provenance; they do not recalculate from current roster or pharmacy data.

For example, the regression fixture has 471 elapsed minutes, a recorded 10-minute paid break and a recorded 30-minute unpaid break. Actual work is 431 minutes and worked/reviewed time is 441 minutes. Adding a planned 30-minute unpaid break does not deduct another 30 minutes. A paid plan never converts the older untyped 30-minute break into paid time.

Independent review found that an existing manager timestamp correction can make separately recorded breaks overlap. The projection now splits effective intervals into disjoint segments, credits a paid union once, and creates an `OVERLAPPING_BREAK_EVIDENCE` blocker. Mixed paid/unpaid or untyped evidence is held as non-paid for the contested interval pending review. Each contributing event ID and recorded type remains in segment metadata; original events and corrections remain unchanged. Overlap-only prefix rounding prevents the new interval boundaries from creating an extra rounded minute, while valid legacy sessions retain their previous calculation. Actual correction-to-build-to-approval tests prove the blocker prevents approval.

## Existing booking and offline contracts

Accepted rates and posted terms are not repriced by a roster plan. If a posted booking originated as a planned roster slot, a later mutually accepted timing/break amendment retires the old schedule into `retired_roster_break_plans` in the assignment snapshot and applies the exact newly agreed unpaid duration. A proposal alone preserves the existing plan and duration. Notes-only changes keep the plan. Booking identities, accepted rates and the existing frozen-history guards remain intact.

Workers choose paid or unpaid when starting an actual break on web/mobile; the online kiosk's existing tea/lunch choice now records its explicit type. The desktop kiosk presents the same explicit choices. `AttendanceEvent.break_kind` is append-only evidence with blank as the legacy default.

Signed offline protocol v1 adds an optional `break_kind` only when explicitly present. Legacy payloads omit the key completely and retain their original canonical bytes and hashes. New payloads sign the finite type; the server rejects tampering, unknown types and a type attached to any event other than `BREAK_START`. Manager review displays the signed choice and replay retains it. Desktop request retries compare the original signed choice to prevent reusing an identity for a different type.

## Additive migrations

- `client_profile/0106_shiftslot_planned_breaks.py` depends on `0105_shift_opportunity_closure` and adds the optional JSON plan with an empty-list default.
- `attendance/0010_attendanceevent_break_kind.py` depends on `0009_attendanceevent_clock_out_note` and adds the blank-default recorded type.
- No attendance backfill or rewrite of existing plans, sessions, hashes, accepted terms or payroll manifests is performed.

## Validation evidence

The final backend run used real disposable PostgreSQL 16, lane `employment`, against the unchanged source tree at base `911b4130c4be328c55929f8ff3a351991e209410`. That base includes the parent's completion-review form fix, already integrated separately on the main lane. This feature does not require applying that parent fix twice.

The runner's final source delta SHA-256 was `ee74f782b99e2bfdeb5a2b8bb476083e090428cd90b053e21a8ff4fa8cf58566`. It reported `SOURCE_END ... unchanged=True; exit=0`. Implementation source was not changed after that run. This report and the exact serializer extension gate were added afterward. The parent's already-integrated request-timing contract prerequisite was reused locally as `edba077909c845ed8a58ce2803ece3f566099fde`; it is also excluded from the feature commit. The follow-up PostgreSQL contract cohort passed 28 tests with unchanged source.

| Check | Result | Local evidence under `/workspace/scratch/08e399605b90/evidence/` |
| --- | --- | --- |
| Final PostgreSQL regression cohort | 331 passed in 87.909 seconds, zero skipped | `planned-breaks-final-pg.log` |
| Focused feature and signed-evidence contracts | 24 passed, zero skipped; included in the final 331 | `planned-breaks-focused-final.log` |
| Exact serializer, runtime, shift-domain, attendance scope and worker-timing contracts | 28 passed, zero skipped; exact read-only plan extensions pinned while all historical hashes remain unchanged | `planned-breaks-contracts.log` |
| Native handler and related regressions | 57 passed, zero skipped, including 7 new actual-handler/transport tests | `planned-breaks-native-regressions.log` |
| Web attendance, review, recovery and roster actions | 78 passed, zero skipped | `planned-breaks-web-regressions.log` |
| Shared signed kiosk protocol | 5 passed | `planned-breaks-protocol.log` |
| Shared-core build | Passed | `planned-breaks-shared-build.log` |
| Full Vite application typecheck (`tsconfig.app.json`) | Passed | `planned-breaks-web-types.log` |
| Full Expo application typecheck | Passed | `planned-breaks-mobile-types.log` |
| Django `makemigrations --check --dry-run` | No changes detected | `planned-breaks-migrations.log` |
| Offline public-holiday reconciliation | Passed; existing pending official declarations remain explicit | `planned-breaks-holiday.log` |
| Independent review | Money blocker found, fixed, regression tested; no remaining concrete blockers in the reviewed scope | Parent/workforce review messages, 2026-11-30 |

The final PostgreSQL labels were:

```text
workforce.tests.test_planned_breaks
attendance.test_break_kind
workforce.tests.test_roster_slot_http_contract
workforce.tests.test_roster_slot_concurrency
workforce.tests.test_roster_shift_republish
workforce.tests.test_roster_revision
workforce.tests.test_timesheets
workforce.tests.test_timesheet_state_machine
workforce.tests.test_payroll_export
workforce.tests.test_assignment_protection
workforce.tests.test_assignment_freeze
workforce.tests.test_assignment_freeze_postgres
workforce.tests.test_rostered_recovery
attendance.test_clock_out_notes
attendance.test_pin_eligibility
attendance.test_kiosk_review
attendance.test_offline_evidence_postgres
shifts.test_agreements
billing.test_posted_booking_policy
shifts.test_pr201_b14
shifts.test_pr201_holidays
shifts.test_pr201_award_floor
shifts.test_pr201_employee_work_base
shifts.test_pricing_contract
```

New cases cover the actual roster HTTP handlers, copies/templates, publication freeze/audit, paid-only and explicit-clear semantics, malformed/overlapping/overnight/DST plans, preserved accepted staff terms, exact posted amendment acceptance, no planned/actual double deduction, old untyped sessions, explicit unpaid evidence inside a paid plan, cross-midnight recorded paid time, corrected overlapping evidence and approval denial, saved booking timezone, frozen CSV provenance, worker/kiosk type transport, signed-v1 compatibility/tampering/idempotency, and manager replay.

## Remaining platform evidence

The local environment has no Rust toolchain: `cargo` is unavailable in `PATH`, `/root/.cargo/bin/cargo` and `/usr/local/cargo/bin/cargo`. The Rust desktop signature/command changes were reviewed and the TypeScript bridge plus server signed-payload paths were tested, but Rust compilation must be confirmed by the hosted Shared Core kiosk Rust gate, which runs `cargo test` on Ubuntu with Linux Tauri dependencies. The separate Windows appearance job checks Chromium screenshots. No local Rust compile, installed-device acceptance, production migration or provider action is claimed by this report. The user's live kiosk session remains under their control.

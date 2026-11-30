> Historical checkpoint: [Continuation checkpoint 05](CONTINUATION_CHECKPOINT_05_20261130.md) records the completed implementation integration and final acceptance requirements. The source-specific evidence below remains intact.

# Continuation checkpoint 04 — 30 November 2026

This continues the recovered Package A+B work on draft PR #280, stacked on the fixed Package A base `5caa191befb3c66bf08d99a98f4a941d1c735bb2`. The last verified remote head at this checkpoint is `5202032c571aa193499dc800393bce617e1d2dca`, identical in source tree to local `6ddd0e0f4ae8609a07e808352d4c45099f32649e`. Publication 05 records all 50 recovered continuation mappings through that head. The branch is not force-pushed.

## Completed implementation since checkpoint 03

All four implementation areas identified by checkpoint 03 now have source and focused acceptance evidence: global exceptional unavailable dates; planned and actual paid/unpaid breaks; current-source award-update notices; credential, Pills, platform payment/refund/subscription and invoice payment notices. Notification delivery uses the existing durable catalogue with current recipient checks. Break evidence preserves signed legacy payloads and does not credit planned breaks as actual work.

Local commits after the verified remote also contain organization invoice navigation and context-bound timesheet correction requests. Requests bind the exact frozen shift/session/event context and retain a reasoned manager response. They do not themselves alter pay or attendance evidence. The immutable feature sources and their evidence are described in their individual closeout files.

## Source-specific acceptance

| Source | Evidence | Observed result |
| --- | --- | --- |
| `6ddd0e0f` (remote `5202032c`) | `notifications-money-dates-integrated-02-pg.log` | 328 PostgreSQL tests passed, zero failures/skips, unchanged source. |
| `bfbcacc4` | `breaks-dates-final-integration-pg.log` | 73 PostgreSQL tests passed, zero failures/skips, unchanged source. |
| `bfbcacc4` | `closeout-shared-test.log` | 766 shared-core tests in 105 files passed. Shared build, explicit Vite application, Expo and Next type checks passed. |
| Original correction feature `b864cbc2`, integrated as `023ed9b4` | `timesheet-context-final-pg-02.log` | 135 PostgreSQL tests passed, zero skips, unchanged source; shared 27, native 54 and web 26 tests passed; both application type checks and migration drift check passed. |

These are overlapping cohorts, not a single cumulative acceptance run. Logs remain in the continuation workspace. A failed earlier diagnostic command that named a nonexistent test module is not counted as successful acceptance.

## Hosted checks on remote 5202032c

The previous export-ownership, serializer and Windows appearance failures are resolved. Shared-core, Vite/Expo/Next type checks, kiosk Rust, architecture and boundary jobs passed. The manual functional/appearance workflow passed. The combined workflow remains red:

- One backend exact-result fixture omitted the new `pharmacy_id` used for current credential-recipient authority.
- One mixed invoice-route PostgreSQL race did not reach its worker-lock barrier; one invoice-reminder race observed an email send during a payment update. Both require investigation against the actual current services.
- The Vite Explorer harness did not implement the newly used persistent `useRef` hook. A native marketplace source assertion expected the old guard without the new current-session and allowed-action checks. Targeted harness corrections preserve the original behavior assertions.

No success is inferred for jobs skipped after an earlier failure. Full isolated, recovery and native acceptance remain pending the final implementation integration.

## Finite remaining owner-answer work

`OWNER_TRACE_DELTA_20261130.md` reconciles the historical 379-answer trace without rewriting it. Row 142 (exact correction context) and row 171 (organization invoice menu) are integrated. The remaining implementation lanes are:

- Rows 027/029/104: optional, versioned per-offer manager requirements, explicit worker review and current evidence before confirmation.
- Rows 073/075/100: retained unconfirmed-post withdrawal/reopening and manager notices when a worker withdraws an application.
- Row 199: booking-specific informational owner notes, separate from accepted terms changes.
- Row 206: payroll-only contracted-versus-rostered-hours warning at roster publication.
- Row 207: immutable paid/unpaid/unknown leave classification from dated employment terms.

These are retained A+B requirements, not a new project scope. Once integrated, run cumulative acceptance on a fixed source, repair concrete failures, publish exact source and update the final handover and PR description.

## Boundaries and unresolved decisions

Package C M8/M13/M16/M17 remains HOLD. No main merge, deployment, production migration or real-provider transaction has occurred. Physical-device, live-provider and operational production recovery evidence remain separate from hosted synthetic acceptance.

Commercial contradictions remain explicit: FT/PT upfront fees versus accepted-work charging; subscriber/per-worker-day charging; proprietor/contact requirements; and launch leave balances versus an unconfirmed payroll-only deferral. Leave classification does not implement accrual, balances or new payable amounts and is not a legal compliance certification. Existing historical policy questions remain listed in the owner trace delta.

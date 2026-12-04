# Reviewed work publication and continuation handover

Prepared 1 December 2026 for draft PR **281**, branch
`grill/orchestra-package-c-candidate`, base Package B
`f3496d2f0acd4ef89edf6661ce0cbeff53a5a982`.

## Delivery and authorization

The owner authorized continuing the six approved decisions, correcting genuine
failures, and publishing reviewed work while acceptance gates run. The latest
instruction permits a detailed handover if a gate blocks completion. This does
not authorize a main merge, deployment, production migration, app-store release,
or real charge/refund. The PR stays draft, open and unmerged.

The integrated engineering checkpoint is local commit
`803c5614c937ec3f5a63f7f9eef2370ecf9311f5`, tree
`fd5a4d52d58e10ec17c3842c2f71a3dcf9e8612b`. Its original branches and complete
local ancestry are preserved. A final publication checkout adds this handover
and the bounded client-fixture/lint correction described below. Publication uses
the reviewed final files on the existing public parent `637a4c6c`, with an
expected-head, non-force branch update. The GitHub commit message records the
exact reviewed local commit and tree; independent fetch/tree comparison is the
publication receipt.

Automatic approval review previously rejected the opaque recovery-history
archive and raw execution logs. Those bytes remain local with integrity
manifests. The public tree contains readable review findings and result
manifests. Four historical status-banner edits are also retained only in the
local engineering branch, keeping the public update bounded. The already
published `OWNER_APPROVED_POLICIES_20261201.md` and
`OWNER_APPROVAL_TRACE_20261201.json` remain the current policy authority.

## Implemented decisions

| Decision | Current behavior | Principal evidence |
| --- | --- | --- |
| Current proprietor verification | Public pharmacist advertising checks the current nominated proprietor, approved mobile-verification state and applicable registration; posting, escalation, reopening and alternate routes share the boundary. Private setup, drafts and internal staff work remain available. Revocation and nomination races are covered. | `docs/qa/OWNER_IDENTITY_AUDIENCE_20261201.md` |
| Optional regional audience | Organization-controlled REGION is off by default and sits between owner group and organization. It uses existing membership, assigned pharmacy and regional relationships, cumulative audiences and current authority. Web and Expo expose the setting and selected region. | Same identity/audience report |
| AUD50 locum pharmacist floor | New relevant locum pharmacist terms enforce the fixed commercial hourly minimum while retaining higher statutory/Award rules, payment-mode details and frozen historical terms. It is not imposed on other roles or permanent vacancies. | `PHASE2_LOCUM_RATES_SUBSCRIPTION_20261201.md` |
| Per-worker booked-day fees | One/two/additional unique dates use AUD30/50/+20 standard or AUD15/25/+10 subscriber pricing. Prior confirmed dates, separate offers, pending-checkout contention and zero-increment confirmations have explicit handling. Paid periods/grace, trial, internal work and legacy Pill behavior remain scoped. | Same pricing report; `RECOVERY_PRICING_IDENTITY_REVIEW_20261201.md` |
| Permanent recruitment | AUD80 standard/AUD40 subscriber is charged upfront per advertised vacancy. A verified successful publication starts one 30-day window. Exact vacancy claims prevent a later hire fee or duplicate capacity. Internal staff-only recruitment is free. Recovery and an authorized original-payment refund instruction cover unresolved system publication failure; an unsuccessful advertised search is not automatically refundable. Web/Expo preserve exact purchase/retry identity and terms. | `RECOVERY_RECRUITMENT_REVIEW_20261201.md`; approved policy record |
| Standalone leave | Owner/designated-administrator authority supports certified opening/import, exact ordinary-time accrual, shared personal/carer balance, dated-hour evidence, chronological commitments, signed advances, taken settlement, corrections, source cutovers and bounded accrual runs. Missing scope/openings remain explicit. Protected leave is preserved with funding-review visibility. Web/Expo administration and account-scoped durable command recovery are present. Payroll is optional. | `STANDALONE_LEAVE_CORRECTIONS_DATED_HOURS_20261201.md`; preceding leave reports |

Permanent recruitment now uses prospective permanent terms for external
applicants instead of incorrectly labeling them casual employees. Existing
pre-expiry candidates can read their pending offer, current requirements and
original recruitment journey after advertising expires. New applicants do not
gain access, and that exception does not bypass current proprietor authority.
Slotless internal and purchased vacancies use their own capacity rules without
weakening dated-shift occurrence checks. Exact replay rechecks current authority
and original selection identity.

## Recovery and gate repairs included

- All original unpublished implementation commits and the interrupted
  recruitment delta were preserved before integration. Later leave, dependency,
  iOS and GPS lane commits were matched to their recovered equivalents.
- The current Expo-scoped `glob`/`minimatch` and `cross-spawn` advisories were
  corrected without adding audit exceptions. Clean installation, behavioral
  controls and actual Android production bundle generation were verified in the
  dependency lane.
- GPS reads an existing foreground location grant before requesting permission,
  avoiding the observed foreground-epoch interruption. This remains optional
  attendance functionality with its existing rollout boundary.
- The pinned iOS driver handles the observed inactive Safari/system-prompt
  snapshot failure. Original native business journeys and mandatory PDF-share
  checks remain in the gate.
- Full Isolated QA mounts the canonical native fixture templates read-only;
  its previous ten missing-file errors did not justify removing those tests.
- New policy, concurrency, client recovery and final leave-correction cases are
  registered in the established CI workflows. Shared auth lifecycle and strict
  component fixtures bind the newly introduced canonical dependencies.

## Verified evidence and its limits

Counts overlap and must not be added into a project total. Exact tested source
and raw-output hashes are retained in the linked reports/manifests.

| Evidence | Recorded result | Limit |
| --- | --- | --- |
| Final shared-core run | 1,115 tests in 127 files passed | Local execution; fresh hosted head still required |
| Complete billing discovery | 508 tests, zero failures/errors, 45 SQLite skips | PostgreSQL companions are separate |
| Complete shifts/organizations discovery | 1,090 tests, zero failures/errors, 135 SQLite skips | Source-specific reviewed checkpoint |
| Integrated recruitment/payment/requirements PostgreSQL cohort | 148 passed, zero skips | Synthetic provider boundary; not a real Stripe journey |
| Independent recruitment replay PostgreSQL review | Eight passed, including simultaneous internal confirmation | Overlaps other recruitment coverage |
| Final leave PostgreSQL cohort | 139 passed, zero skips; PostgreSQL 16.14, fsync enabled | Synthetic scoped employee facts |
| Final leave shared/client controls | 120 shared tests and 60 actual compiled web/Expo controls passed | Component execution is not installed-device acceptance |
| Dependency controls | 48 passed, zero skips; recorded live advisory audit clear | Audit describes the recorded dependency state |
| Native fixture backend repair | 12 passed on fresh PostgreSQL | Actual native journeys require hosted execution |
| Type/architecture/migration checks | Vite, Next and Expo typechecks; shared boundary; acyclic billing ownership; source-derived runtime inventory; migration drift checks passed in their recorded cohorts | The final full package must reconcile exact source and all jobs |
| Final bounded client correction | 112 affected web tests passed, zero skips; targeted mobile lint has zero errors and two unchanged warnings | Original source `7e4794f7`; no new full mobile/native acceptance claim |

One final client pass exposed a missing explicit `RegionalEscalationPolicy`
dependency in the organization billing test harness and an unescaped apostrophe
in the leave screen; the narrow correction retains the original assertions and
unrelated lint warnings.

### Broad local acceptance failures now available

Two broader runs completed while the source publication was being prepared.
These are failed acceptance evidence, not pending or passing cohorts. Their
counts overlap the focused evidence above and must not be combined with it.

| Local run | Terminal result | Current disposition |
| --- | --- | --- |
| Backend contract discovery | 2,470 tests in 647.524 seconds; 79 failures, 39 errors, 213 skips | Failed; discovery initially listed 2,632 tests, so reconcile selection as well as individual results |
| Workforce discovery | 563 tests in 80.785 seconds; five failures, six errors, 97 skips | Failed; eleven cases require resolution without weakening current policy guards |
| Public editorial remainder | 31 tests in 3.729 seconds; passed | Bounded local evidence only |
| Backend PostgreSQL remainder | 1,180 tests discovered; no terminal summary at the final local inspection | Incomplete; an observed failure marker remains unresolved |

The workforce failures have three concrete groups: four roster-cover publication
errors report missing current proprietor verification; two leave/timesheet
errors report absent certified ordinary hours and opening balances; five
assignment-freeze contracts receive `explicit_booking_confirmation_required`
(HTTP 400) where they expect HTTP 200. Review each positive fixture and expected
business outcome, preserving negative controls, before deciding whether the
repair belongs in setup or application behavior. In particular, do not bypass
proprietor, leave-funding or booking-confirmation boundaries to make them pass.

Contract discovery includes 34 SQLite-versus-PostgreSQL assertions, eleven
explicit PostgreSQL-required setup errors and three SQLite migration-editor
errors. These establish runner mismatch for those cases. They do not explain
the entire failed run. Other unresolved groups include six external-settlement
fixtures missing `employment_type`, eleven socket timeouts, five cancellation
errors, public-shift/AHPRA access expectations, invoice delivery and commit
callbacks, websocket revocation, query count 9 versus 17, serializer field/hash
contracts, and the schedule contract for the added standalone-leave accrual
task. Correct runner selection and investigate the remaining assertions; do not
label the whole run environment-only or update snapshots without reviewing the
intended contract.

Raw traces remain local. Terminal result provenance is retained here so the
next engineer can check the original bytes without uploading runtime logs:

| Local evidence filename | SHA-256 |
| --- | --- |
| `backend-remainder-contract-first.log` | `b00f30828fea3988ddf706248f2240385f49125f96ae2badaec1b5bb9bd8b2e3` |
| `workforce-discovery-a5a2dda9.log` | `bbe15753687ceb9e51cbaab7c8078736cac5b0cfd0d1b32c32e4d208c41090f4` |
| `backend-remainder-public-editorial-first.log` | `94eed8c46e2e16272907d6badbb1fac7ffb90623c1f3df81629acf55bc1bdcae` |

These files are retained under the local recovery workspace
`/workspace/scratch/329b5223d4bc`; the names are provenance references, not public
downloads. The still-running PostgreSQL output is deliberately not assigned a
terminal-result hash. Migration output reaches `workforce.0019` with `OK`, but
does not record the enclosing process exit status.

## Previously published CI and next acceptance

The public parent `637a4c6c` completed with **ten successful workflow groups and
three failed groups**:

| Group | Run | Observed result |
| --- | --- | --- |
| Shared Core Consolidation | `46577949118` | Mobile dependency audit failed; the other domain/build jobs passed |
| Native Full QA | `46577949334` | Both apps compiled. Android failed the later GPS foreground journey; iOS failed the original installed journey before PDF-share/GPS/QR |
| Full Isolated QA | `46577949070` | Ten native-template missing-file errors in its 2,247-test PostgreSQL cohort |

Those repairs are included here. These earlier failures are not relabeled as
passes. The next owner of acceptance should use the newly published PR head,
enumerate all 13 fresh workflows, inspect job-level results and artifacts, and
confirm the tested tree when GitHub uses a synthetic merge checkout. Correct
genuine failures and rerun the affected gates. Preserve all original native
business/PDF-share assertions and inspect Android and iOS independently.

## Migration and activation boundaries

The additive migration set includes `client_profile.0115`, `billing.0015` and
`.0016`, and `workforce.0016` through `.0019`. Synthetic migration and concurrency
evidence does not authorize applying these to production or substituting for a
backed-up, isolated upgrade rehearsal where required.

`BILLING_POSTING_PURCHASE_ENABLED`, `BILLING_LIVE_POSTING_PURCHASE_ENABLED` and
`BILLING_LIVE_POSTING_REFUND_ENABLED` remain false by default. Enabling a tested
rollout and authorizing live financial operations are separate operational
decisions. Regional escalation remains off by default. Leave setup requires
real certified employment scope, ordinary hours and opening balances; those are
onboarding facts, not a reason to defer the implemented standalone capability.

## Remaining acceptance obligations

1. Resolve the failed broad contract/workforce checks above, finish the pending
   PostgreSQL remainder, and complete the fresh exact-head hosted matrix.
   Reconcile every failed, skipped or interrupted job. The PR remains draft
   while that evidence is open.
2. Verify the unchanged original Android/iOS business journeys, actual iOS PDF
   share sheet and later GPS/QR outcomes on the new source. Emulator/simulator
   results do not prove physical-device GPS conditions or optical QR scanning.
3. Execute the real provider test-mode purchase/refund journey when authorized
   test credentials and provider access are available. Synthetic provider tests
   establish local contracts only; no live collection has been performed.
4. Complete the required browser visual/persona matrix and authorized staging,
   backup/restore/rollback and hardware checks under the Senior Package Testing
   handbook. Do not merge merely to trigger deployment.

All implementation, failed evidence and local original history remain
recoverable. No discarded branch, force push, approval bypass, main merge,
deployment or real financial transaction is part of this publication.

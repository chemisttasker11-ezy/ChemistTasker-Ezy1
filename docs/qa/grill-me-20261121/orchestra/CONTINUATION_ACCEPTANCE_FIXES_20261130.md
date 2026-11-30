# Cumulative acceptance corrections — 30 November 2026

This continues checkpoint 05 and the existing draft PR #280. All retained A+B feature
implementation was published at `4196e8a8604e7a63b9771740faf03af5c4b2bcea`
(local `e0746014dcedfec26147487376601972f851dca8`, tree
`29a4439ab76b884af0f3035832893da402283191`). Its cumulative checks exposed the
specific integration issues below. These corrections preserve the acceptance
assertions and release boundaries; the next published head still requires its own
applicable hosted acceptance. Final head/results belong in PR #280 after they exist.

## Strict client loaders and seeded identity assertions

The full isolated native union reached 1,032 tests: 1,025 passed and seven failed in
two strict source loaders. Six applicant-pagination cases did not register the new
real shared API imports; one Vite board case did not register the newly mounted
booking-requirements control. The correction loads the real shared modules and real
control/hook/presentation. Unknown imports still fail. Added positive integration
checks prove that the closed requirements dialog issues no private request or router
blocker, and opening it requests the canonical current-account resource.

Source `b8dcdb8080d6e0739e3d20a7c536419bda477dea` passed the complete authoritative
103-file native union: **1,032 passed, zero failures/skips**, unchanged source. This
is the same complete union that failed in
[Full Isolated QA on 4196](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46383164047/job/141726882125).

The first enabled hosted seeded browser run executed both retained cases: one
passed and one failed at the obsolete visible literal `ID verified`. The current
shared component exposes an accessible verified Photo ID badge. The corrected case
requires that exact accessible verified state and independently asserts the actual
API badge `{code: 'ID', state: 'verified'}` before and after reveal. Login, HttpOnly
cookie, current role/skills, private identity, reveal and experience assertions are
retained. No product verification rule or synthetic evidence was changed.
`BROWSER_SKIP_AUDIT_20261130.md` records the precise first result. Hosted execution
must still report **two passed, zero skipped** on the corrected source.

## Ordinary posts use reviewed withdrawal

Two older fixtures expected hard DELETE to return 204 for newly created ordinary
posts. Those rows had no roster container, roster period or assignment. The current
retained lifecycle requires review and preserves their history.

The revised tests require the exact `POST_WITHDRAWAL_REQUIRES_REVIEW` refusal, then
perform the real review GET and versioned withdrawal POST. They assert retained
post/slot data, revision and actor audit. A region roster manager must complete the
replacement action; a communications-only region member must still be refused.
The dedicated roster route still requires successful deletion. Six historical
payment/webhook tests are unchanged. An additional real pending `ShiftPayment`
proves withdrawal refusal preserves the payment, offer and post without a transition.
No production authority, roster classification or payment policy changed.

Source `c4b60331e5b1adc3e21127028bec24cab2646e29` passed the seven-module cohort of
payment guards, post lifecycle and races, roster capability/HTTP/publication tests:
**95 PostgreSQL tests passed, zero skips**, unchanged source. Its initial added
negative control used only an aggregate payment flag; that diagnostic was corrected
to a persisted payment record without changing the original DELETE assertion.

## Recovery preserves original columns across additive migrations

[Recovery job 141726876425](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46383164146/job/141726876425)
on 4196 passed both exact restore comparisons, then failed the baseline-to-upgraded
whole-row checksum. The saved artifact is ID `15359542958`, SHA256
`317e77e34f6de9d50af6eba8894b1d0ad8e9ab574c4d1c3db0356d8ba77c1d97`.
Its actual baseline was `1f00f6b4c8e9f9d85f94110741211998b38c7465`.

The onboarding table gained six columns and the user table one. Whole-row JSON
includes those new columns even when their values are empty or NULL. Every captured
original column definition was unchanged. The correction retains the complete
inventory and adds a separate projection of **every original column in its original
order**, with safely quoted identifiers. Upgrade comparison requires the complete
original table set, captured column definitions/order, valid count/hash entries,
encrypted identity and all original application-row fingerprints. Only the same
three generated Django metadata tables retain their existing row-change exception.
Both full baseline and candidate restore comparisons remain exact, including their
single previously documented complete PostgreSQL cast-deparse equivalence.

At source delta `79d189e95cbd63b07d4cf6c4dde278bddbb8bc39524bcd43f2363437a2215797`
(committed as `8475f2a4cca5adf31b2dcc7e661c62553c8c3e99`):

- The actual downloaded pre-upgrade dump was restored with PostgreSQL client 16 into
  disposable local PostgreSQL 16; the candidate migrations were applied.
- Original-column fingerprints matched for all **196 pre-existing application
  tables**, including the two populated synthetic application tables. The only
  whole-row checksum differences were the two tables with additive columns.
- The actual inventory/upgrade comparator passed. Deliberate changes to an existing
  cell and an existing column type were both rejected. Both negative controls were
  rolled back and the full inventory returned to exact equality.
- **Twelve comparison controls passed**, including removal/rename/type/nullability/
  default/order changes, malformed or missing projections, row count/content and
  identity changes. The new CLI also passed both previously captured exact restore
  pairs. Independent source and evidence review found no blocker.

The scratch raw-SQL diagnostic initially used its host session timezone; explicit
UTC made it match Django's session serialization. No repository hash normalization,
new table exclusion or schema exception was added. This is synthetic recovery
evidence, not operational recovery approval for production data.

## Concurrent test workers restore notification transports

The complete 4196 Shared Core PostgreSQL cohort ran 1,383 tests and failed one
invoice-reminder assertion: its independent mandatory payment receipt remained
pending. The reminder itself was correctly cancelled after payment during PDF
preparation. This was order-dependent test contamination.

Two correction-context workers each patched the same process-global notification
transports. Forced entry/exit order A-enter, B-enter, A-exit, B-exit demonstrated
that the final worker restored the first worker's mock, leaving it installed for
later tests. The same concrete pattern existed in the leave-classification
concurrency helper's `async_task` patch. The correction gives each fixture a single
parent-owned patch lifetime covering all joined workers and patches the actual
alert-delivery lookup.

Source `3e7b2ad67c93d6ffba2e2415a16b579ec92402df` changes only those two PostgreSQL
test helpers. All business, concurrency, reminder cancellation and actual receipt
email assertions are unchanged. Deterministic actual-helper proofs reproduce both
leaks on the original source and verify exact restoration of every affected symbol
on the fix. Independent review found no blocker. No production notification or
Celery configuration change was justified. The original ordered local cohort also
reproduced the exact hosted receipt failure: **1,383 tests, one failure, zero skips**.
The complete identical 108-label cohort on the immutable fix then passed **all 1,383
tests, zero failures/skips**, with unchanged source. The independent receipt was
actually sent while the paid invoice's reminder remained cancelled. The subsequent
published `cf70bb3a` Shared Core PostgreSQL run passed the expanded **1,397-test**
cohort, zero skips, after the three module registrations below.

## Register the remaining PostgreSQL-only workforce cases

Skip reconciliation found nine existing separate-connection tests discovered by the
ordinary SQLite package run but omitted from both explicit cumulative PostgreSQL
commands. The correction adds `workforce.tests.test_leave_roster_concurrency`,
`workforce.tests.test_roster_escalation_lock` and
`workforce.tests.test_rostered_corrections` to Shared Core and Full Isolated QA,
retaining every original label and its order. Whole-module registration also runs
five existing ordinary correction contracts on PostgreSQL.

Source `5c41559b92add0174af71d2c3461933882453cea` passed all **14 methods** from the
three registered modules on real PostgreSQL, zero skips/failures and unchanged clean
source. The separate initial proof executed all nine formerly skipped lock cases,
also with zero skips/failures. Both command-list changes and both evidence logs were
independently reviewed. No test body or assertion changed.

## Candidate presentation and review use the same interest

At published `cf70bb3a0c85c9defe5731d9307daf176c12b76c`,
[seeded job 141743386530](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46388093629/job/141743386530)
passed the corrected Photo ID and privacy checks, then exposed an actual client
inconsistency. A slotted counteroffer had a private whole-shift interest (`slot=null`).
The review handler and backend found that interest, but each client's presentation
used its own exact-slot-only matcher and displayed `Review offer` instead of the
required `Reveal offer`. The public-board case passed; the full seeded result was
**one passed, one failed, zero skipped**.

Source `23d422475647337846a7a6134c78673bc8e5f355`, integrated locally as
`5c0917f1f1abb5bff6d45c183dfd1da977e2a08b`, removes the conflicting private matcher in
both Vite and Expo. Presentation and actions now share the existing canonical
helper: match the same worker, prefer the exact slot, then accept the whole-shift
interest. A slotless request accepts only the whole-shift interest. Foreign slots,
foreign workers and missing identities cannot supply a candidate profile. This
matches both backend branches without changing API, schema or disclosure policy.

The reviewed five-file delta
`09ba86a2c8dcc3db4d4fa91ad820dd31eed74ed61a04034a59c55e158a335d87`
retains all original seeded assertions and adds six regressions in the existing
registered applicant test file. All six fail on the original source. The focused
actual-module cohort passed **18 tests**, and the complete registered 103-file native
union passed **1,038 tests**, both with zero skips/failures. Shared-core build and the
explicit complete Vite/Expo application typechecks passed.

The complete unchanged local seeded browser journey also passed **two cases, zero
failures/skips**, on the frozen source. It exercised real login, return destination,
cookie/session, private candidate state, the actual reveal POST returning HTTP 200,
current role/profile assertions and the public-board filters. The matching official
Playwright browser runtime was installed in scratch without source, guard, fixture
or assertion changes; the earlier unavailable system launcher is no longer a local
execution blocker. Both independent source reviews passed. The next published
candidate still requires its own complete hosted seeded and native acceptance.

## Release boundaries

Package A remains fixed at `5caa191befb3c66bf08d99a98f4a941d1c735bb2`. Package C
M8/M13/M16/M17 remains HOLD. Both `full-qa` and `release-acceptance` stay enabled.
The branch is draft and unmerged. Owner business decisions, live-provider checks,
physical installed-device coverage and operational production recovery remain the
separate obligations identified in checkpoint 05.

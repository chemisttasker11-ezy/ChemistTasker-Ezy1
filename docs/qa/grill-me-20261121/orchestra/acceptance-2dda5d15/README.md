# Package C — engineering recovery and acceptance

Prepared 1 December 2026 (Brisbane).

**Disposition: engineering acceptance remains open.** Twelve of the thirteen
head-source workflows have passed; native acceptance has failed on iOS. Full
Isolated QA, Android native acceptance and the complete shared
backend sequence have passed on this exact source. This record does not grant
engineering or release acceptance.

## Exact product source and publication

| Item | Verified identity |
| --- | --- |
| Product candidate | `2dda5d155c578cf191db422968598e6308ef23d8` |
| Product tree | `038830417a93d107b3c5e063c14e0e1a8b9fe032` |
| Branch / PR | `grill/orchestra-package-c-candidate` / [PR #281](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281) |
| Preserved Package B | `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982` |
| Preserved Package A | `5caa191befb3c66bf08d99a98f4a941d1c735bb2` |
| Actual PR merge used by some jobs | `e1f3f638fe2389326a579c0f45a390e1ac5b83cd` |

The published candidate is a descendant of the original C source and both
reviewed A+B heads. Its seventeen changed paths from original C include only
four production files; the remainder are regression controls, acceptance
workflow/launcher changes, a standalone test fixture, generated metadata and
source-bound explanations. [The publication receipt](PUBLICATION_RECEIPT.json)
records the cumulative paths, latest publication blobs, non-forced publication,
independent Git fetch, tree equality and ancestry checks. The intermediate
candidate's receipt preserves its earlier publication separately.

Some jobs explicitly checked out the candidate. Shared Core and the static/
hygiene jobs checked out the synthetic PR merge above, whose tree independently
matches the product tree exactly; its ordered parents are B then C. Reports
preserve that distinction. An evidence-only commit is not the product candidate
and is not represented as the commit tested by these jobs.

## Fresh workflow results

| Workflow | Result | Source evidence |
| --- | --- | --- |
| Fixed Candidate Recovery Acceptance | Passed | [46512037898](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037898) |
| Frontend E2E Manual Verification | Passed | [46512037927](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037927) |
| Architecture Mainline Native Full QA | Failed — iOS calendar denial observation; Android passed | [46512038373](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038373) |
| Public Repository Security | Passed | [46512037910](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037910) |
| Backend Finalization Contracts | Passed | [46512037886](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037886) |
| Shared Core Consolidation | Passed | [46512039580](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512039580) |
| Frontend Static and Mobile Lint | Passed | [46512038107](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038107) |
| Backend Runtime Audit | Passed | [46512038041](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038041) |
| Full Isolated QA | Passed | [46512037832](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037832) |
| CodeQL | Passed | [46512038417](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038417) |
| E2E Runner Smoke | Passed | [46512039502](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512039502) |
| AHPRA Provider Runtime | Passed | [46512039718](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512039718) |
| Serializer Decomposition Contracts | Passed | [46512037950](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037950) |

The [real-scanner companion](scanner-review/README.md) is additional evidence:
its separate immutable wrapper checks out this exact product source and passes
one actual non-skipped daemon test. It is not silently counted as a fourteenth
head-source workflow. Test executions overlap across jobs and settings, so no
sum is presented as a unique project-wide coverage total.

## What the recovery corrects

| Issue | Bounded correction and acceptance boundary |
| --- | --- |
| Historical referee answer versus exact retry | A historical answer without an exact submitted-request receipt retains the legacy duplicate response. First submission, identical retry and changed-payload rejection retain their distinct outcomes. Authorization, recipient, lifecycle and locking protections remain. |
| Android renderer observation lost from the final log buffer | A serial-scoped continuous collector retains observations through the installed journey. The strict verifier and collector-liveness check remain mandatory; the original failure diagnostics and exit status are preserved. |
| iOS keyboard focus observation | Existing native onFocus/onBlur state gives the two opted-in login inputs explicit focus IDs. All three iOS sign-ins assert actual field focus, entered email and password focus through the existing keyboard Next action. The enrollment assertion and its observation timeout remain mandatory. |
| Newly exposed standalone kiosk fixture failure | The fixture creates the actual canonical alert, preference and device-token schema needed by the production notification path. It preserves real authorization, notification and recipient behavior and spies only outgoing transports. No production kiosk or notification behavior changes. |
| Generated runtime-ledger mismatch | Two source-line scalars are regenerated. No graph edge or cycle allowance changes; the fresh architecture job passes. |
| Missing automatic cancellation-race registration | The two existing subscription-cancellation PostgreSQL tests are added to both maintained PG launchers. The fresh shared PG command selects and passes all 2,126 cases, including both methods, with zero skips. |
| OfflineBanner top inset | The visible banner applies the device top inset while retaining its content padding. Four actual component controls pass. Installed banner appearance remains a separately recorded visual observation. |

See [the source correction record](../PACKAGE_C_ACCEPTANCE_RECOVERY_20261201.md)
and [the iOS focus diagnosis](../IOS_CREDENTIAL_FOCUS_RECOVERY_20261201.md).
The intermediate source's real failures and cancellation remain in its
[separate terminal record](../acceptance-12237315/README.md); those results are
not relabelled as current-source passes.

## Decisive fresh evidence

### Native

Android job `142177654441` passed on literal candidate checkout. Its log contains
all three required markers:

```text
NATIVE_PACKAGE_C_DISPUTE_DECLINE_SCOPE_NO_FINANCE=PASS
NATIVE_INVOICE_REVISIONS_PDF_CAPTURED_DELIVERY=PASS
ANDROID_PREALLOCATION_MITIGATION=PASS
```

Artifact `15426885266` independently matches ZIP SHA256
`5b646d20c666eff429936b3f24c7013a293a9911c55c80886a6ed6229ef339e0`.
The collector retained four true and zero false observations with empty stderr
and an empty final ring-buffer tail. This directly demonstrates retention
through the long journey. All mandatory commands completed. One already-selected
Pharmacist branch explains the shorter current conditional execution; mandatory
account-isolation and final-persona assertions still completed.

**iOS installed acceptance failed; real system share was not reached.** Job
`142177653987` completed the first actual sign-in with the repaired native focus
observations, mandatory device-authentication enrollment appearance/dismissal,
the common installed journey and the Package C dispute/history/private-evidence
checks. It then failed the mandatory 30-second scroll to an enabled
`personal-calendar-allow-access` control after requesting calendar permission
denial. The screenshot and hierarchy show that control absent and Save and
synchronize enabled: the intended denied permission state was not observed.
This is a real failed gate, not a scroll-timeout waiver.

Artifact `15427433713` matches ZIP SHA256
`12b65b3aa22d86f3b979e3e1a33be9a02fbf388bf8d3bca3f65c3c989a2eabb4`.
The remaining two account sign-ins, final Package C backend/unchanged-finance
verification, invoice journey and actual system-share command did not execute.
The [native review](native-review/REVIEW.md) preserves completed and unexecuted
observations separately. A correction and fresh exact-candidate acceptance are
still required; the current source's failure will remain in this record.

### Backend and concurrency

The fresh Shared Core PostgreSQL job passed its separate nine producer tests and
2,126-case concurrency cohort with zero failures/errors/skips. The PostgreSQL
serializer matrix passed 1,840 cases and the finalization matrix 77, each with
zero skips. The SQLite branches retain their actual conditional skip counts and
are reconciled against executed companion cases.

**The complete shared backend sequence passed.** All 37 runner cohorts completed
successfully. All fourteen attendance/kiosk commands ran with zero skips, including
the repaired pairing module's ten tests. All four previously blocked downstream
steps also completed:

| Downstream cohort | Reported tests | Conditional skips | Passed executions |
| --- | ---: | ---: | ---: |
| Workforce and finance | 547 | 69 | 478 |
| Isolated finance API | 57 | 8 | 49 |
| Withdrawn-post sharing and producers | 9 | 0 | 9 |
| Signal and startup | 5 | 0 | 5 |

The kernel/domain cohort reported 964 tests with 61 conditional skips; the
promoted-domain cohort reported 1,731 with 166. Every conditional skip has an
observed fresh PostgreSQL, alternate-settings, installed SDK/browser or real
scanner companion, with zero unmatched cases. See [backend review](backend-review/README.md)
for literal commands, exact identities, settings and the difference between
selection discovery and observed hosted execution. No local pass substitutes for
these hosted results, and overlapping cohorts are not summed as unique coverage.

### Full QA, recovery and browsers

**Full Isolated QA passed.** Its actual terminal log reports 2,055 PostgreSQL
tests with zero failures/errors/skips, five Rust tests with zero ignored/failed,
`QA_SUITE=PASS` and completed service cleanup. Earlier completed cohorts are
shared-core 888, Vite 598, Next 62 and mobile 1,207; the twelve SQLite/settings
cohorts report 1,549 tests, with 1,373 passed and 176 conditional skips. The
source-bound review reconciles those skips against the actual fresh companion
executions; none is silently reclassified as an execution in the skipped job.

The fresh disposable recovery rehearsal passed candidate restore, configured
baseline restore and preservation through migration. It compared actual
254-table candidate and 199-table baseline inventories, preserved 196 pre-existing
application-table fingerprints and retained the existing narrow equivalent-
constraint rule. The inventories and populated cancellation, referee, retained
financial-identity, foundation, calendar and invoice-revision fixtures were
reviewed. This is an isolated database rehearsal, not a deployed staging exercise.

Fresh browser results include 24 Windows appearance cases; 221 Vite cases with
30 conditional skips all covered by actual same-source companion execution;
22 Next login cases with one Vite-only companion; one live navigation case;
three authenticated cases; two seeded Next/Vite cases; and one login smoke.
Cohorts remain separate. The additional F07 real-stack handoff case is grep-
excluded and is not claimed as newly executed on this candidate.

The [full/recovery/browser review](full-review/README.md) and
[appearance review](browser-review/README.md) retain exact sources, artifact
digests, controls, skip mappings and observed limits.

### Architecture, clients, security and real scanner

The fresh architecture/boundary, shared-core, Vite, Next, mobile and kiosk jobs
passed. The mobile cohort includes all ten actual Login/TextField controls and
all four OfflineBanner controls. Details and per-command counts are in the
[client review](client-review/README.md).

Fresh CodeQL contains the same 107 Python and three JavaScript findings as the
retained original-C reports, with no new or changed normalized result and
identical blobs for all 25 referenced source files. Existing recorded
dispositions are preserved; this is not a zero-findings or exhaustive-security
claim. Runtime auditing reports zero known vulnerabilities across 135 installed
dependencies, while frontend lint reports zero errors and 78 warnings.
[Security/runtime review](security-review/REVIEW.md) records the source and scope.

The real ClamAV companion accepted the clean fixture, rejected encrypted-PDF and
EICAR fixtures, verified bundled definition signatures and removed its owned
container. Its pinned 15 November definitions establish reproducible protocol
behavior, not definition freshness or deployed private storage. The installed
Scrapling SDK and real browser also passed their synthetic-DOM container tests.
Neither result establishes an actual configured external-provider integration.

## Full release disposition remains open

The [eighteen-milestone reconciliation](REMAINING_ACCEPTANCE.md) preserves the
379-answer inventory without claiming every clause has been newly re-audited or
accepted. It distinguishes preserved implementation from actual remaining work:

- **Two approved launch directions still need implementation:** leave
  balance/accrual/enforcement and FT/PT upfront posting purchase. Their existing
  proposals identify concrete owner inputs; a policy sign-off alone will not
  create either engine.
- **Owner policy inputs remain explicit:** proprietor gates, regional audiences,
  minimum locum rates, subscriber pricing, upfront purchase terms and leave
  authority, plus the separately recorded cancellation/restriction/retention and
  unfinished-screen decisions. No rates, entitlement values or money disposition
  are invented by this recovery.
- **Configured acceptance remains:** designated staging deployment/rollback,
  real provider test-mode lifecycles, actual delivery and storage/scanner
  configuration, physical Android/iPhone/Windows kiosk and complete role/state
  journeys across clients.
- **Observed UI limits remain:** inherited dark-desktop header/logo contrast
  finding BROWSER-DARK-001 is open; proposed artwork is unapproved. No inspected
  Android or iOS capture displays the OfflineBanner. The retained iOS welcome
  screen also has poor status-bar contrast (NATIVE-IOS-STATUS-001); the inspected
  light-background dispute and calendar screens have readable status content.

The bounded C native flow covers its actual dispute, referee decline, account
isolation/restoration and unchanged-finance assertions before the invoice flow.
Its calendar permission/enumeration checks do not save consent or create/sync
events. Full calendar, questionnaire, cancellation and offline behavior must
retain their own evidence boundaries.

PR #281 remains draft and unmerged. No main merge, deployment, force push,
production financial operation or new business policy is authorized by this
record.

## Evidence publication

The earlier documentation checkpoint is
[`159e8ac6211194f943a0138af1f43836c4e8fbc9`](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/159e8ac6211194f943a0138af1f43836c4e8fbc9),
a separate child of the product source. Final completed records are published
on the same evidence branch without advancing the product candidate.

This repository packet contains sanitized findings, command/result summaries,
source identities, screenshot/archive hashes and existing Actions artifact
links. Automatic approval review rejected proposed screenshot and raw Docker/
daemon-log publication because of possible internal/test/infrastructure data
disclosure. Those copies are excluded from the published evidence commits; the
original Actions artifacts retain the reviewed detail.

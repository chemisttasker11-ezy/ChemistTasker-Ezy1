# Package C checkpoint 04 — captured implementation and interrupted continuation

Date: 30 November 2026 (Australia/Brisbane). This is an engineering checkpoint, not Package C completion or release approval.

## Source and authority

- New draft [PR #281](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281), branch `grill/orchestra-package-c-candidate`.
- Frozen local application source: `a3418018d6f7184fe1481a7210a7687d0f251667`.
- Published application source: [`8ca0b771ddeb5020bf67ede64d5565fe767d2a0a`](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/8ca0b771ddeb5020bf67ede64d5565fe767d2a0a).
- Identical application tree: `32aee7434652ee60ce53d609f64712be55430497`. Every newly created source tree was compared with its captured local tree.
- [Publication 03 map](PACKAGE_C_PUBLICATION_03_20261130.json) records 58 newly captured local commits and 80 cumulative local-to-published mappings, including ordered parents. The enclosing documentation commit is separate from the tested application source.
- Previous published C `d0ceaf523bf1597989865fbdeb14e75b82e841d4` remains an ancestor (67 ahead, zero behind). Integrated B `cf70bb3a0c85c9defe5731d9307daf176c12b76c` also remains an ancestor (80 ahead, zero behind). No published ancestry is rewritten.
- Latest reviewed B `e7eb89ebb5aaca140472bd6ac6256ff7463be7c3` is separate and has not been integrated into this captured source.

The owner's current instruction authorizes isolated Package C implementation and a new draft PR despite historical HOLD statements. It does not authorize A/B writes, main merge, production deployment/data operations, real charges/refunds, or final release approval. Historical checkpoint01–03 files and failed evidence are retained.

## Implemented in this captured candidate

**M8:** canonical cancellation cases, explicit mutual consent, manager decisions for worker cancellation requests, no worker monetary penalty, no-show response/support/appeal routes, case evidence authorization, financial remedy/invoice integration, replacement referral consent, public-origin reliability, and real Vite/Expo case journeys. A pending worker request leaves confirmed work in place. The support reply path does not release work, impose an incident or move money. Private proof requires current support authority and independent-reviewer eligibility. Account obligations and paid membership removal use the same canonical cancellation authority. **Started-work replacement windows and their later refund-coherence corrections are not yet included.**

**M13:** Explorer invitation consent/sharing controls, server-side denial of legacy Explorer administration in covered operational domains, public/shared audience protection, daily view counting, pending-interest/offer closure and account cancellation obligations, scoped referee transport, and the native referee client. **The newer referee backend and web form branches still need integration and application composition; this checkpoint does not establish end-to-end referee acceptance.** The full financial-erasure closure and the latest Explorer home/public-filter/admin-inventory slices are separate local commits.

**M16:** explicit device-calendar consent, own-work export, private busy-interval import, stable identity/duplicate prevention, account/device isolation, cancellation/logout/revocation recovery, and calendar/migration/component controls are present. Browser visual, simulator, real Android and iPhone acceptance remain separate evidence requirements.

**M17:** domain/support action history, reviewed OTP/CSRF administration routes, provider configuration/inventory checks, and CI registration have advanced. Final reasoned authority-grant history, erasure race follow-up, integration of the latest privacy/recovery work, and release acceptance remain open.

## Exact-source local evidence

| Cohort | Original local source | Result | Retained log |
|---|---|---|---|
| Integrated PostgreSQL cancellation/lifecycle/calendar/support/composition | a3418018 | 213 passed, zero skipped, 106.711 s, unchanged source | c-composition-corrected-integrated-pg.log |
| Actual component/transport controls | 4519c99c | 378 passed, zero skipped, unchanged source | c-4519c99c-components.log |
| Complete shared-core suite/build | 910db67e | 852 passed in 115 files; build passed; unchanged source | c-910db67e-shared.log |
| Vite TypeScript and production build | 910db67e | Passed, unchanged source | c-910db67e-web-build.log |
| Expo TypeScript | 910db67e | Passed, unchanged source | c-910db67e-mobile-types.log |
| Strict changed-line architecture, module/runtime graph, ledger and shared ownership | a3418018 | Passed; zero direct cyclic edges, 36 inventoried combined edges; no gate reduction | c-a3418018-architecture.log |

These cohorts overlap and are not summed. They are not all claimed as execution on a341. Full SHAs, publication mappings, source-specific earlier failures and environment limits are in [the acceptance inventory](PACKAGE_C_ACCEPTANCE_A341_20261130.json). Raw logs were retained in the workspace evidence directory; the runtime became unavailable before a new log/bundle upload.

The 213-test integrated PostgreSQL cohort covers `core.test_package_c_composition`, `core.test_backend_ownership_boundaries`, cancellation admin/worker approval/account intent/core/postgres/referral modules, `billing.test_cancellation_finance`, account lifecycle/calendar logout, personal calendar/migrations, Explorer runtime authority, and support domain history/admin routes. Reproduce in the repository's isolated PostgreSQL configuration with synthetic data and capture source SHA and working-tree delta before and after. The original local runners were `runtime/run_pg.py` and `runtime/run_c_client_checks.py`; their availability must be recovered, not assumed.

## CI and upstream evidence

The previous C head d0ceaf has four failed workflows: Shared Core Consolidation 46385805494, Serializer Decomposition 46385805372, Frontend E2E Manual 46385805376, and E2E Runner Smoke 46385805369. Public Repository Security 46385805479, Frontend Static/Mobile Lint 46385805458 and Backend Finalization 46385805401 succeeded. Native Full QA 46385805422, Full Isolated QA 46385805425 and Fixed Recovery 46385805405 were **skipped**. Workflow conclusions do not diagnose every failing job. Empty combined status is not acceptance. These results remain historical; new-head hosted results must be read after publication.

B e7eb89ebb is nine commits ahead of cf70, zero behind, with 17 changed files and no migrations. Bounded independent review found no additional blocker in its candidate-interest alignment, strengthened historical/attendance fixtures, PostgreSQL guards and read-only isolated mounts. Its additive CI module must be combined with C registrations when integration resumes.

At the remote check around 20:51 AEST, [B Android job 141772641809](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46396762165/job/141772641809) was failed; iOS was still running. The log review found login, persona switching and restart success followed by failure to show “Shift Centre” after `frontendmobile://admin/shifts`. The cause is not diagnosed. B M1 exact e7 source passed separate 169/69/312/1682 overlapping cohorts. Shared PostgreSQL passed separate 9/1405 cohorts on synthetic merge16daa74a68ce4bf681b37166354f01537f78be08, independently compared as zero source differences from e7. These are B results, not C acceptance. A+B remains unaccepted.

## Workspace interruption and outstanding work

The execution environment explicitly became unavailable; filesystem operations failed with exec-server transport disconnection. Source capture already held in the orchestration session allowed this faithful remote checkpoint. No later local execution or applied native patch is claimed.

[The recovery record](PACKAGE_C_WORKSPACE_RECOVERY_20261130.md) lists every separate committed lane, dirty snapshot, unrun regression, unresolved engineering item, and ordering for safe continuation. Latest clean local lane commits are not automatically part of this published tree. The urgent backend had 124 passing PostgreSQL tests at a frozen dirty delta and independent review; two additional tests were added afterward and remain unrun. The urgent web cohort passed 111 controls before the new shared refresh-recovery gap was reproduced. Its nine new expected failures still require an implementation. Root's native patch attempt failed before reading the target file.

## Final acceptance remains open

Use the full Light Senior Review and Full Senior Package Testing handbooks previously retrieved from project resources; this checkpoint is not a replacement. Final testing requires one frozen, reconciled candidate after A+B acceptance, all 18 milestones and 379 explicit owner-answer dispositions, every applicable persona, Vite/Next/Expo/kiosk, all ten UI states, accessibility/larger text/responsive journeys, actual screenshots, architecture/security/privacy, all financial/workforce flows, PostgreSQL migrations/concurrency/retry/offline/account isolation, real-provider evidence, simulator versus physical-device evidence, and staging deploy/recovery/rollback. Provider, physical-device and owner-only actions stay explicitly open. No product production-ready claim, main merge or production operation is made.

# Package C checkpoint 07 — 30 November 2026

## Current source and status

This checkpoint follows published C `e4c05826fbd1c3cb68f79b7a0da4b07bdce66897`. The two independently reviewed fixture corrections end at `b0e3cc117bc33543c02123ed269d17de46dd9560`, tree `73d4f2707a38c70b1c27eaa31c564e0eafc82cb7`. The enclosing checkpoint adds documentation only. Draft PR #281 remains the isolated cumulative C candidate.

**Package C engineering implementation and final cumulative acceptance remain incomplete.** Hosted tests for this correction source are pending publication. No local test ran after the execution environment became unavailable.

[Exact correction and hosted evidence inventory](PACKAGE_C_CHECKPOINT_07_EVIDENCE_20261130.json) records commit parents/trees, reviews, workflow/job IDs and source identities. [Checkpoint06](PACKAGE_C_CHECKPOINT_06_20261130.md) and its failed-run evidence remain unchanged.

## Reviewed corrections

- `d6c802f40879c9d446922fea418c0810f0666200` corrects the synthetic legacy Explorer fixture. It first creates a permitted manager and administrator assignment, then changes only that test account to Explorer. The production prohibition against new Explorer administrator grants and every existing home/scope assertion remain intact. M08 authored it; root independently reviewed the actual diff.
- `b0e3cc117bc33543c02123ed269d17de46dd9560` supplies two explicit fixture module bindings. The legal tests load the actual shared InformationVisibility component and assert its mounted disclosure text. Membership-removal tests load the real canonical cancellation link helper and check scoped Vite/Expo navigation while asserting no removal request or completion callback. All prior assertions and strict unknown-import rejection remain. Root authored it; upstream_review independently reviewed the actual source.

The source delta is exactly three test files. No application code, migration, screenshot reference, permission rule or CI gate changes in this batch.

## Completed hosted results for the preceding C head

All ten observed PR workflows for `e4c05826fbd1c3cb68f79b7a0da4b07bdce66897` completed: **four succeeded, three failed and three were skipped**. The table preserves overlapping cohorts separately.

Shared Core Consolidation actually checked out synthetic merge `468eda02cbcd8d6c141a43285df9c101eb89cbb1`. Its immutable comparison with e4 has one merge commit ahead, zero changed files and e4 as merge base. Other recorded workflows checked out e4 directly. Logs are not relabelled as a different checkout.

| Gate | Observed result |
| --- | --- |
| Cumulative PostgreSQL | Job141833445785 passed: **1,741 tests in692.204seconds**, no reported skips. Separate notification producer cohort:9tests in1.007seconds, passed. Ubuntu26.04.1, Python3.12.16, Django5.2.17, PostgreSQL16.16. The new locked counteroffer/current-audience regressions are selected in this cohort. |
| Shared-core | Job141833446403 passed:852tests in115files, typecheck and build. Separate scanner checks are not added to this total. |
| Architecture and boundaries | Jobs141833446371 and141833446277 passed. Strict runtime inventory reports0direct cyclic edges and36combined; no boundary bypass or gate relaxation. |
| Next | Job141833827298 passed its actual typecheck and production build. |
| Backend finalization | PostgreSQL job141833445594:77tests in16.315seconds, zero skips, passed. SQLite job141833445109:77tests in3.816seconds, nine skips, succeeded; separate3/9/9 isolated attendance cohorts also passed. |
| Backend account/auth | Job141833446238:611tests in27.594seconds, one error and26skips. The sole terminal error is the legacy Explorer fixture corrected by d6c802. |
| Serializer SQLite | Job141833446493:1660tests in145.056seconds, one error and141skips; same legacy fixture. |
| Serializer PostgreSQL | Job141833446035:1660tests in425.552seconds, one error, no reported skips; same legacy fixture. |
| Vite | Job141833827245 passed the previously failing49-test route cohort, then failed two of49legal tests because the fixture lacked the shared InformationVisibility binding. b0e3cc corrects the binding and strengthens the mounted-component assertion. |
| Mobile | Job141833827290 passed470tests in its earlier cohort. A later219-test cohort had215passes/four failures, all from the missing Vite canonical-link fixture binding. b0e3cc corrects it and adds Vite/Expo scoped-navigation controls. |
| Browser smoke | E2E Runner Smoke succeeded; actual login and authenticated component/session/browser logs were inspected. The separate manual workflow's wiring, Vite Playwright, Vite-to-Next and capture jobs succeeded. |
| Windows appearance | Comparison still fails. Original diagnostic and artifact uploads succeeded. No failed pixels have been inspected or reference changes approved. |
| Security and static lint | Public Repository Security and Frontend Static and Mobile Lint workflows succeeded. |
| Kiosk | Five Linux Rust tests passed. Windows kiosk hardware acceptance remains separate. |
| Full isolated/native/recovery acceptance | All three workflows skipped; no acceptance credit. |

These totals are not summed. A successful PostgreSQL cohort does not make the overall candidate green. Source changes require a new hosted run before acceptance.

## Original visual evidence and bounded reader

Original run46414445560/job141833444838 retains artifact15376661179,114,502,970bytes, SHA256 `e7182fdfc9785b2c5246d64613af98167fb2f833ef7a203e94f70515a1ea304d`.

A separate read-only branch, `grill/package-c-appearance-readback`, preserves original reader a939bffc and its failed run46417926773/job141845281843. The actual hosted parser self-test passed, including seven invalid-stream controls. Preparation then failed closed with CHUNK_ORDER before any image emission. Reviewed child99b9d46c adds bounded expected/observed ordering context while retaining the identical acceptance predicate. Its result is pending at this checkpoint. The reader does not edit product source, references or image bytes; a capture is not visual approval.

## Integration, remaining work and authority

C still includes original B `e7eb89ebb5aaca140472bd6ac6256ff7463be7c3`. Latest observed B `7872e84ac36740ce80b866b480738a661ff708b1` has two native-only forward commits and remains draft/unaccepted. Their actual source and upstream platform contracts are under independent review; original commits will be preserved at reconciliation. No A/B branch is modified. Historical B continuation wording retaining a Package C HOLD is superseded by the owner's explicit authorization for isolated C development; it does not authorize premature A+B acceptance or production operations.

The independently reviewed M17 grant-history chain through `577452e97e7df83b1a352da6317d17f52e2727a8` is separate and unexecuted. It adds reasoned permanent history for OrganizationMembership/PharmacyAdmin authority changes and canonical revocation, with28HTTP controls and9PostgreSQL interleavings authored. A separate API-to-API last-administrator concurrency correction and a precise registry-contract update remain in progress. This checkpoint does not include or claim execution of that chain, global administrator-invariant completion, or broader foundation history.

The [recovery register](PACKAGE_C_WORKSPACE_RECOVERY_20261130.md) still identifies unavailable local clean commits and dirty tested deltas. Accepted-break and remaining-work/referral corrections, shared uncertain-request recovery, native remaining-window controls, newer referee/public/Explorer work, financial erasure controls and readiness/recovery descendants are not silently recreated or integrated.

The379-answer reconciliation remains coverage, not acceptance. Full Senior Package Testing has not begun. Final accepted A+B integration, remaining M8/M13/M16 functionality, all18milestones, actual visual inspection, real provider/device checks, staging/backup/restoration/rollback and consolidated owner-policy decisions remain open.

No main merge, production deployment/migration/data mutation, live charge/refund or final release approval occurred.

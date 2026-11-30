# Package C checkpoint 05 — upstream reconciliation and restored CI definition

Date:30 November2026 (Australia/Brisbane). This updates current integration status after [checkpoint04](PACKAGE_C_CHECKPOINT_04_20261130.md). Package C implementation and final release acceptance remain incomplete.

## Frozen remote source

- Reconciled source commit: `6763275cbdbff7af150bf72f75110eec83b81d7c`.
- Source tree: `5dec3ac75fd1bcd7592e33506c2fcba6f5d00ec2`.
- Ordered parents: C workflow repair `24e912fb37cb9a8b64cc13c9540f50cdd29c8a2f`, then original B `e7eb89ebb5aaca140472bd6ac6256ff7463be7c3`.
- C repair parent: published checkpoint04 `a35f99e50429afe202627a5be3ffe83bd69023bd`.
- Original tested source `a3418018d6f7184fe1481a7210a7687d0f251667` still maps to source8ca0b771 and tree32aee743 in [publication03](PACKAGE_C_PUBLICATION_03_20261130.json); those local results are historical source-specific evidence, not new execution on676.
- The enclosing checkpoint05 documentation commit is separate from this source commit. No local original SHA is invented for these remotely created repair/integration commits.

**B e7 is now included in isolated C.** This supersedes checkpoint04's correct-at-publication statement that e7 was separate. B acceptance is still open; its Android deep-link failure remains recorded. A/B branch refs were not written.

## Defect and narrow correction

[Run46404465828](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46404465828) failed immediately on C a35 before jobs/check runs were created. Actual source review identified duplicate `working-directory` keys in the newly registered web lifecycle/cancellation and native cancellation/referee steps. The preceding web/native calendar steps lacked their own directory.

Commit24e912fb moves one existing key from each duplicate to its preceding calendar step. The two exact text replacements were independently compared with the complete remote file. All97 run definitions (79 named properties plus18 inline run steps), triggers, job dependencies, permissions, commands and gates are unchanged. Each of the four affected steps now has exactly one correct directory. This source inspection is not represented as a local YAML parser run; hosted workflow/job creation still must verify GitHub's actual acceptance.

## Upstream source reconciliation

The C PR was conflicting with its advancing B base. The reviewed cf70→e7 delta contains nine original commits,17 files and no migrations. Root and an independent reviewer examined the actual source and test changes.

The three-way read compared C a35 with common basecf70 for every existing changed file. All14 modified files other than CI/runner were byte-identical to the base in C. The new upstream publication09 document was absent. Those15 uncontested outputs were copied as **the exact existing B blob IDs**, preserving original file modes and all B publication history.

Only two additive resolutions were needed:

1. Keep the corrected C workflow and all C test registrations. Add B's `attendance.test_rostered_corrections` exactly once to PostgreSQL concurrency:141→142 labels, no duplicates, all original labels in their existing order.
2. Keep C's staging QA script and all its registrations. Add B's quoted read-only `"$ROOT_DIR/docs:/docs:ro"` mount and the same PostgreSQL module. Preserve the script's100755 executable mode.

A remote comparison from24→676 confirms exactly the expected17 files. All15 uncontested output blobs match e7. The current B e7 is now an ancestor of676 (83 ahead,zero behind), with its original SHA retained as the second parent. No B commit was reconstructed, squashed, rebased or overwritten.

The production upstream changes align Vite/Expo candidate interest matching with the existing server policy: same worker, exact slot first, whole-shift fallback, and no foreign-slot/missing-identity profile. Genuine component regressions preserve anonymous/reveal behavior. Other source changes repair historical migration/isolated fixtures and keep PostgreSQL transaction tests on the engine that supplies their required locks. Their test bodies and real PostgreSQL coverage remain intact. The read-only runner mount restores canonical architecture fixture availability; no gate or allowlist was relaxed.

## Verification and limits

[Integration evidence](PACKAGE_C_INTEGRATION_E7_20261130.json) records the source/parent trees, current/base/upstream blob identities, modes, preserved test labels and exact-source limitations. Source and configuration were independently reviewed remotely; the execution environment remains unavailable, so no new local test run is claimed.

The previous local cohorts—213 PostgreSQL at a341,378 components at4519 and852 shared tests/build at910, plus their exact-source checks—remain documented in checkpoint04. They are not summed or relabelled as676. Existing B exact/equivalent-source hosted results remain B evidence. The final head needs fresh hosted checks, including actual checkout-SHA verification. This checkpoint does not mark those runs green or convert skipped jobs into acceptance.

## Remaining implementation and release gates

The [workspace recovery record](PACKAGE_C_WORKSPACE_RECOVERY_20261130.md) still governs the unintegrated clean lane commits, urgent backend dirty snapshot, two unrun tests, shared unknown-request recovery's nine expected failures, unapplied native patch, referee composition, reasoned authority history and contact/profile erasure candidates. Its instruction to integrate B e7 is now fulfilled by676; recover and compare the original worktrees before any further local change.

The owner-authorized engineering scope continues. Full Senior Package Testing remains reserved for one final reconciled frozen candidate after implementation and A+B acceptance: all18 milestones,379 answer dispositions, personas, UI states, architecture/security/privacy, financial/workforce flows, migrations/concurrency/recovery, real browser/visual/native/kiosk evidence, providers and staging/rollback. No main merge, production operation, real charge/refund or final release approval has occurred.

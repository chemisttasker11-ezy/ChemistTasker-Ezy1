# ChemistTasker Phase 3 recovery checkpoint 032

Backup only. This branch deliberately contains no application tree or workflow definitions. Do not open a PR from it. No acceptance, remote CI, merge, or deployment is intended from a checkpoint.

See frozen-sources.txt for exact parent and common-ancestor SHAs. See resolved-paths.txt for explicitly resolved or edited paths, changed-paths.tsv for tracked differences from frozen remote (A/M/D/U), open-conflicts.txt for remaining conflicts, and decisions-and-tests.md for the state and next actions. expo-pr286-paths.tsv records blob-level attribution, not behaviour acceptance.

## Restore on an independent checkout

1. Fetch the frozen parent commits and this backup branch. Export this backup commit's files to a separate directory, not into the product checkout.
2. Create a clean, detached scratch checkout of the exact remote parent. Run a regular no-commit, no-fast-forward merge of the local handoff. A conflict exit is expected. Confirm both actual parents and the common ancestor match frozen-sources.txt.
3. Put each existing path in resolved-paths.txt back to its remote-parent version in both index and worktree. For each listed path absent from the remote parent, remove any auto-merged index/worktree entry before applying the patch. This also represents intentional removal of local-only files that cannot appear as deletions in a patch against the remote parent. The patch adds new files when needed.
4. Apply resolutions.patch with git apply --index from repository root. Confirm git diff --name-only --diff-filter=U matches open-conflicts.txt. Confirm git ls-files --stage -z | sha256sum matches index.sha256 (hash column only). The index hash covers auto-merged source and all unresolved stages as well. A differing hash is not the exact checkpoint: check the Git merge implementation and stop rather than discarding work.
5. Confirm the local handoff archive still has zero stage differences against the exact handoff parent under docs/qa/phase3-local-handover-20261203. Leave both source branches unchanged.

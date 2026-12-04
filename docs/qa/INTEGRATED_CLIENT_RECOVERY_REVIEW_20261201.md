# Integrated client recovery review — 1 December 2026

## Source and correction

The independent review worktree started at
`3af5aa409f68367e61de707c93ed82a498a6dc85`. All product sources were kept at
that checkpoint. The only committed correction is the auth-test fixture change
`2c77ba106b973b069129a40e774500306eb543b8`.

The first complete Shared Core run executed 127 files and 1,101 tests. It passed
1,088 tests and failed 13 auth lifecycle cases before their assertions because
the real mobile auth session now imports `features/workforce/leavePending` but
the existing VM harness did not provide that dependency.

The correction registers the exact `stopLeavePendingSession` dependency in the
strict loader. Unknown dependencies still throw. Existing session, refresh,
account-switch, QR, and logout cases remain. The synchronous invalidation and
logout cases now also assert that leave recovery is stopped. No application
function, timeout, failure handler, gate, or assertion was removed.

The affected auth file then passed all **17 tests**. The complete suite was
rerun on exact commit `2c77ba106b973b069129a40e774500306eb543b8` and passed
**127 files / 1,101 tests / zero skipped**, in **50.92 seconds**.

## Executed client checks

| Check | Result |
| --- | --- |
| Shared Core `npm run typecheck` | Passed on `3af5aa40`. |
| Shared Core `npm run build` | Passed on `3af5aa40`. |
| Shared Core `npm run test:ci -- --maxWorkers=2` | Passed on `2c77ba10`: 1,101 tests. The worker limit changes concurrency only. |
| Vite complete `tsc -p tsconfig.app.json --noEmit` | Passed on the unchanged `3af5aa40` application source. |
| Expo complete `tsc --noEmit` | Passed on the unchanged `3af5aa40` application source. |
| Next complete `npm run typecheck` | Passed on the unchanged `3af5aa40` application source. |

Each package uses its own dependency directory with links to already installed
packages. Internal `file:` packages resolve to this worktree's newly built
Shared Core and its own `frontend_web/shared` source. Original dependency
stores were not modified. Global `NODE_PATH` was unset for these commands.

The first web typechecks found missing `@chemisttasker/shared-ui` because the
copied dependency links did not include that local package. Restoring the
declared `file:` link in both web packages resolved the errors; no TypeScript
or application source was changed. The Shared Core runner emits a warning for
an absent source map in the existing TypeScript installation; all tests still
execute and the actual exit code is zero.

## Executed architecture checks

Strict changed-line auditing used the full Package C PR base
`f3496d2f0acd4ef89edf6661ce0cbeff53a5a982`, not the preceding commit.

| Existing gate | Result |
| --- | --- |
| Client transport scanner controls | 8 passed, zero skipped. |
| Strict complete client transport inventory | Passed: 1,453 runtime client files; zero unreviewed and zero legacy-migrate findings. |
| Boundary CLI and Expo architecture controls | 6 passed, zero skipped. |
| Strict full-PR shared-domain boundary audit | Passed. |
| Generated skill icon registry consistency | Passed. |
| Django import graph scanner controls | 14 passed. |
| Attendance/workforce dependency ownership controls | 5 passed. |
| Import cycles and unchanged baseline allowances | Passed: 132 module edges, 68 delayed edges, zero direct mutual pairs. |
| Architecture boundaries | Passed. |
| Shared package convergence, export ownership, and strict types | Passed. |
| API cutover control and maintained-caller audit | Passed; one control test. |

The retained runtime ledger is stale relative to the recovered backend source.
Regenerating it with the existing script produced the same **zero direct** and
**36 combined cyclic edges**, with no added or removed cyclic edge. The direct
components and combined components were also unchanged. Source locations and
delayed edge inventory changed from 66 to 68. No allowlist or threshold changed.

The generated copy was deliberately not included in this lane's commits: the
integration owner is still integrating backend follow-ups and owns the final
source-derived ledger regeneration. Therefore the committed old ledger is not
claimed to pass its consistency check. Regenerate and run `--check` on the final
integrated source before publication.

## Evidence and scope

Session evidence includes `architecture-3af5-results.json`,
`shared-build-3af5-results.json`, `web-typechecks-3af5-results.json`,
`shared-tests-integrated-after.json`, and their corresponding raw logs. The
before/after auth failure and the initial dependency-binding errors are
retained separately from passing results.

This work does not claim a final-root-source run after later backend or leave
changes, a production web build, installed native acceptance, browser visual
acceptance, a main merge, or deployment. Recheck the affected gates after those
remaining changes are integrated.

# Full isolated QA — Next runtime installation order

## Observed failure

The published C checkpoint `91fea9d9eab524b9e360810f9ce98f9b291e9e1c`
failed Full Isolated QA run `46442382774`, job `141930609715`.
The mixed web cohort reported **594 collected, 593 passed, one failed, zero
skipped**. The failed module was
`frontend_web/src/features/cancellations/routes.test.mjs`: it could not import
`next/experimental/testing/server` through the Next application's package root.
Its five route assertions did not execute. This module failure is not five
failed route assertions.

`scripts/run-staging-qa.sh` installed the Vite dependencies and ran this combined
Vite/Next cohort before its existing `landing_next` installation. The test
correctly uses Next's actual redirect and destination compiler. The same test
passed in Shared Core Consolidation, whose job already installs both clients
before executing the cohort.

## Correction and validation

Source correction: `0cc01ff447eae807e357cbca8062faa6d68ad307`, based on cumulative
local source `9cb93aea6`.

The existing locked Next `npm ci` and fresh shared-core tarball installation now
run before the mixed web cohort. Their flags are unchanged, and the later
duplicate installation is removed. Shared-core preparation, every test and
assertion, the Vite build, and the later Next typecheck/build remain intact.

Both `bash -n scripts/run-staging-qa.sh` and an independent `bash -n` parse of its
embedded Node-container shell passed. `git diff --check` passed.

The affected existing mixed-client command completed **99 tests, 99 passed,
zero failed, zero skipped, 22.835 seconds**:

```sh
node --test \
  scripts/account-lifecycle.test.mjs \
  src/features/cancellations/cancellations.test.mjs \
  src/features/cancellations/routes.test.mjs \
  landing_next/shared/referees/referees.test.mjs \
  landing_next/shared/publicNewcomerBoard.test.mjs \
  landing_next/shared/explorerLearning.test.mjs
```

Execution used Node `22.23.5`, with `NODE_PATH` unset, and the actual locked Next
`16.4.6` runtime. The Vite and Next lockfiles were independently compared byte for
byte with the reusable installed-runtime checkpoint. Temporary dependency links
were removed after testing. All five actual route-helper tests executed; no
assertion, snapshot, or test was removed or substituted.

The retained failure excerpt and complete focused output are in
`evidence/full-qa-next-runtime-20261130/`, with byte counts and SHA-256 digests in
`manifest.json`. The before and after cohorts have different scopes and must not
be represented as a like-for-like full-suite comparison. This focused local
result does not claim completion of the full isolated Docker workflow. That gate
must rerun on the next published candidate.

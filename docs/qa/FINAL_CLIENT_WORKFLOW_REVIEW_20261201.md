# Final local client workflow review — 2026-12-01

## Outcome and scope

The four client jobs completed their locally executed command sequences successfully: **50 executed steps passed**. Five `npm ci` steps were explicitly recorded as not run because existing lock-matched installations were reused. These results do not claim hosted CI or clean-install acceptance.

| Job | Tested commit | Executed steps | Passing test executions | Failures | Skips | `npm ci` not run |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| shared-core | `a5a2dda9` | 6 | 1,115 Vitest + 8 scanner | 0 | 0 | 1 |
| web-vite | `7f74a958` | 18 | 611 | 0 | 0 | 2 |
| web-next | `0ea3f900` | 9 | 62 | 0 | 0 | 1 |
| mobile | `77403f34` | 17 | 1,449 | 0 | 0 | 1 |

Shared-core passed 127 Vitest files, typecheck, build, and package creation. Vite passed its complete typecheck, UI audits, contract commands, and production build. Next passed typecheck, all five test cohorts, and its existing Turbopack production build, including 40 generated static pages. Mobile passed lint, typecheck, all 12 test cohorts, installed-patch verification, and the advisory gate. Its final advisory command reported zero dependency entries and zero upstream advisories.

The exact commands, working directories, exit codes, test counts, local log hashes, and original manifest hashes are in [FINAL_CLIENT_WORKFLOW_COMMANDS_20261201.json](FINAL_CLIENT_WORKFLOW_COMMANDS_20261201.json). Node's `ℹ` and TAP `#` summary formats were both counted; no test commands or expectations were changed for reporting. Totals are test executions; overlapping workflow cohorts are not deduplicated.

## Source and artifact binding

Shared-core ran at `a5a2dda92a23b216759a2ba466eae1f14c0dfde6`. Vite ran at `7f74a958e2dc045c514ca14ede4760468f287389`. Next ran at `0ea3f900acfb35dfa3ecf78722fcc7acc99fb924`. The final complete mobile run used `77403f3410d314bde8ad60b4ae593d4b4d323e48`.

Integrated candidate `54dc10aa54ceb28166a841e14af99f98fc04ba05` has identical client/shared/script/workflow trees to the final mobile checkpoint; subsequent changes are confined to backend and documentation. The final mobile corrections change test harnesses only; the Vite/Next source and their referenced production modules remain unchanged.

| Path | Git tree |
| --- | --- |
| `shared-core` | `498c24d12f57ca2c6abc2ca45e0d5039fa34e31e` |
| `frontend_web` | `097a67ff4c777e67b14b6012b7ae897a8cfa3ab2` |
| `frontend_mobile` | `4cc92ddec8d397d1ea388d576dddb7b26d987ab8` |
| `scripts` | `f919d72c3dedd7fcd8b1ccbf2bece6c3586de8bc` |
| `.github/workflows` | `ad2945e26ac3c3fe2d368cba82d462f489b88084` |

The same freshly built package was checksum-verified and installed with the repository's existing installer for each application:

- Artifact: `chemisttasker-shared-core-1.1.1.tgz`.
- SHA-256: `72eb0c40088a5ba1ba71cf467c441f80249c5d5a9d45bd9e985e1aeb53fea7f2`.

## Reviewed corrections and dependency environment

Four small reviewed commits resolved integration gaps: the JSX apostrophe entity (`ef429ac0`), the web regional-policy child binding (`7f74a958`), mobile pricing/child bindings (`3afd0d17`), and the durable replay pricing binding (`c5911dd5`). The pricing harnesses execute the real shared helper with valid existing positive fixtures. Assertions, strict unknown-import checks, and replay/scope controls were retained.

The reused mobile and Next dependency directories initially contained external package symlinks. Those prevented the security inventory from seeing nested packages and prevented Turbopack from resolving packages inside its workspace boundary. Existing verified installations were copied into the checkout, including the parent Vite dependencies required by shared UI; original stores were preserved. The current shared-core tarball and current shared UI binding were restored after each copy. No package manifests, lockfiles, scanner behavior, compiler flags, or Next configuration changed.

Direct non-file dependency versions match the current locks: **62 Vite, 31 Next, and 75 mobile; zero mismatches**. This check covers direct package versions and does not claim a clean installation. Full root/source lockfile hashes matched before each dependency copy and stayed unchanged afterward. The companion manifest records the lockfile and materialization proof hashes.

All initial failures remain in separate local archives, including the mobile 47/48 installed-inventory result, 535/538 contract result, and 210/226 replay result. The final full mobile run passed all 1,449 tests. Raw log contents are excluded from these evidence files.

## Limits and remaining acceptance

Local execution used **Node v24.22.3 and npm 11.19.1**, with `NODE_PATH` unset. The hosted workflow requests Node 22. Hosted runtime acceptance and the five clean `npm ci` steps remain outstanding.

Mobile lint retains **80 warnings and zero errors**. Vite retains its existing large-chunk diagnostic, and shared-core Vitest emitted a non-failing TypeScript source-map diagnostic. All recorded command exits are zero.

Browser end-to-end, Windows/macOS, and native device hosted gates remain pending. The pinned Chromium download returned 403; no network-block bypass or substitute browser was used. This report does not convert local command verification into device or hosted acceptance.

Companion command manifest SHA-256: `e18e1f419870cc01b56b66a3b6672ca51640d9fb7390dd58236f333696bafd8f`.

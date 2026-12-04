# Hosted frontend and Full Isolated QA review — 1 December 2026

This review concerns published source `16dfed7d3b98104a84003f7517a8aa2661dd2a98` (tree `c1583222fe8383d8a2d1d7d97bbf6e57f49f2541`). Its original failed runs remain failed. Local corrections, source review and hosted execution are recorded separately; no result transfers automatically to a later candidate.

## Full Isolated QA

[Run 46594301750, job 142459487223](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46594301750/job/142459487223) passed the strict shared-core audit against the actual PR base, then failed the full staging script during its aggregate mobile Node test command: **1,401 tests, 1,382 passed, 19 failed, zero skipped**. The downstream backend acceptance did not complete in this run.

| Failure group | Count | Reviewed correction already in the recovered candidate |
| --- | ---: | --- |
| Durable counter-offer replay harness omitted the real commercial-rate export and actual locum employment context; callbacks did not reach their expected saved intent | 16 | `c5911dd5eb33d01df56411473d9f32d505f29b9b` |
| Mounted M5 pay-step harness rejected the new real shared-core pricing import | 2 | `3afd0d176a2e8ed949a6589c575cdc7c8bf1401d` |
| Organization referral harness rejected the exact `RegionalEscalationPolicy` child import | 1 | `3afd0d176a2e8ed949a6589c575cdc7c8bf1401d` |

The final local complete mobile workflow subsequently passed **1,449 tests** (the 1,401 aggregate plus 48 dependency/security controls), with strict imports and existing business assertions retained. Exact source identities, commands, dependency materialization, Node-version limits and log hashes are recorded in `FINAL_CLIENT_WORKFLOW_REVIEW_20261201.md` and its command manifest. A fresh hosted Full Isolated QA run remains required on the final candidate; its backend result cannot be inferred from these local client results.

## Frontend browser run

[Run 46594302144](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46594302144) installed its locked browser successfully. Its actual job results were:

| Job | Original outcome and interpretation |
| --- | --- |
| `142459490341`, Vite Playwright | **235 passed, 5 failed, 30 skipped**. Four posting quote flows encountered an unregistered eligibility fixture; the leave-history assertion omitted the rendered receipt identity `#21`. |
| `142459489992`, Windows appearance | **12 passed, 12 failed, zero skipped/flaky**. All phone cases passed; all desktop failures were the new leave navigation row and the displaced lower sidebar. |
| `142459490312`, Vite-to-Next live | Passed its actual public-login smoke and browser cross-origin integration steps on this published source. |
| `142459490229`, wiring diff evidence | Passed. This is wiring evidence, not a browser journey. |
| `142459490461`, proposed Shift Centre capture | Passed as proposal capture only. It does not approve snapshots or satisfy the separate appearance comparison. |

Posting correction `17f021a7cfa4063856d073f38f02b1ad32d5ed1d` and its five-case real-parser/fixture proof are recorded in `POSTING_PURCHASE_BROWSER_FIXTURE_REVIEW_20261201.md`. The separate leave-history correction retains the exact rendered identity, kind and amount rather than weakening the assertion. Both corrected browser journeys still need hosted execution.

## Exact desktop appearance diagnosis

The workflow's appearance comparison is a blocking step with no `continue-on-error`; its JSON file being called a diagnostic does not make the comparison optional. Independent reference preparation passed first, including all six dark desktop captures from fixed source `82bdd4c1c2bda55204a7a10141bd16cd02e284b3` (tree `cdb7a238b45b48078ec74cd9e8a6eb1e811fc9d4`, parent `823eef17c923f11494e24af638bfaf00ff2a4988`). The original candidate comparison then failed.

Actual/expected images and retained DOM show the already-approved **Leave balances** destination. Source `f06d7aee91461ad097ebe6b2f7edf9a41a3ec28a` added this row to the five existing persona navigation builders. Public source `16dfed7d` contains the same navigation blob. No styling change is needed to explain these failures.

The existing comparison threshold remains `0.2`, with only the pre-existing native date-placeholder glyph treatment for invoices and shift filters. Under those unchanged rules, every failure-producing pixel lies within the left sidebar, and none lies in the main content, upper shell or fixed Logout footer:

| Desktop view, 1440 × 960 | Light pixels | Dark pixels | Original differing-pixel bounds, inclusive |
| --- | ---: | ---: | --- |
| Chat | 3,150 | 3,558 | x 22–253, y 544–896 |
| Invoices | 3,458 | 3,705 | x 22–253, y 544–896 |
| Invoice review | 1,262 | 1,465 | x 22–253, y 644–896 |
| Pharmacy overview | 1,996 | 2,210 | x 22–253, y 644–896 |
| Pharmacy settings | 1,996 | 2,210 | x 22–253, y 644–896 |
| Shift filters | 3,658 | 4,006 | x 22–253, y 544–893 |

Representative owner light and pharmacist light/dark expected and actual images were visually inspected; root independently inspected owner light and pharmacist dark pairs. All twelve original pairs were checked with the same complete-image pixel comparison. This is evidence about the retained original run, not a claim that a future reference set has been captured or visually reviewed.

## Bounded independent reference rebuild

`SENIOR_PACKAGE_TESTING.md` step 5 requires separate proposals, intentional-change review and rerunning the original gate. `APPROVED_SOURCE_APPEARANCE_20261030.md` requires an immutable independent source; the existing M08/Package C cancellation-navigation reviews distinguish engineering visual disposition from owner release sign-off. Those instructions and the already-approved standalone leave navigation permit this bounded engineering update without another owner decision. They do not authorize release, deployment or automatic acceptance of an unrelated view.

The additive workflow step and `scripts/reviewed-leave-navigation-reference.mjs` implement the following controls:

1. Reuse the already installed, separately checked-out fixed `82bdd4c1` source after its existing six-dark reference proof. Verify its exact commit, tree and parent, and refuse the candidate directory.
2. Read only the fixed navigation file from published `16dfed7d`. Require preimage blob `836162fc798498f7e3c07fe019a49a3e9b8f8c3e`, postimage `cc01a16d58da32adab98926861b6126f6c7a31df`, and exactly five added lines. Every other tracked source difference and unknown untracked input is refused. No current candidate navigation file supplies the overlay.
3. Create a separate capture spec from the checksum-pinned original spec, preserving its readiness, fixed clock, locale, viewport and date-control logic. Explicitly point the canonical build/preview runner at the independent app root. Capture exactly twelve desktop proposals with zero retries; require the new navigation row to be visible. The source-bound capture never reads original hosted actual PNGs.
4. Refuse any wrong source directory/config/spec, incomplete inventory, wrong browser, skip, failure, flaky result or retry in the capture report. Require both explicit `--update-snapshots=all` and resolved report mode `updateSnapshots:'all'`. The locked Playwright 1.63 CLI presets a bare update flag to `changed`, so this command states the intended mode explicitly. Validate every PNG before writing any candidate reference.
5. Compare each generated proposal against its existing approved reference using the unchanged threshold and existing date-glyph rectangles. Inspect the complete difference, allowing only the reviewed lower-sidebar region for that persona. Any main-content, header, upper-navigation, footer or date-input-border difference fails preparation. This bounded check applies only to reference preparation; it is **not an exclusion or tolerance in the live candidate comparison**.
6. Retain previous/proposed/diff images and source/report/hash receipts as hosted artifacts. Apply only the twelve desktop proposals after all controls pass and prove the twelve phone hashes remain unchanged. Then run the original blocking **24-case candidate comparator unchanged**.

The original candidate appearance spec remains SHA-256 `aeadc4fd9afcab0169282e40b74f4d5831479f1bd94e28d5b0b7a900121716a5`; its existing comparison helper remains `b22914fc35ffff12af7db61dee935b0a8e89bf0771cff43f56699aa7bda01a9f`. The new script checks both Git-normalized LF identities, allowing only Windows checkout CRLF→LF conversion. Added whitespace, lone CR and semantic changes still fail. The independent reference source remains pinned separately with `core.autocrlf=false`. No golden PNG, original assertion, viewport, native date geometry, pixel threshold, retry or live comparison mask is changed in this source commit.

## Local validation and remaining execution

| Check | Observed result |
| --- | --- |
| `node --test scripts/reviewed-leave-navigation-reference.test.mjs` | 27 passed, zero failed/skipped; includes exact source identity with bounded Windows line-ending normalization, report completeness/resolved capture mode and deliberate raster changes to main content/header/footer/date borders. Synthetic control images are not browser screenshots. |
| `node --test frontend_web/e2e/support/appearanceComparison.test.mjs` | 2 passed; unchanged native date-glyph and outside-region negative controls. |
| Actual `prepare` against an isolated `82bdd4c1` checkout | Passed; only navigation changed, exactly five added lines, expected postimage blob. |
| CLI negative controls | Candidate self-capture, repeated prepare, extra tracked source, unknown untracked source, changed navigation blob and missing browser report all rejected. All 24 existing candidate PNG hashes remained unchanged. |
| Generated spec syntax and locked Playwright discovery | Passed; exactly 12 desktop cases discovered. Actual CLI JSON resolves `--update-snapshots=all` to mode `all`; no browser executed and no proposal images were created. Discovery is not browser execution. |
| Original hosted-artifact comparison through the new guard | All 12 original pairs reproduced the counts/bounds above; no references written. |
| JavaScript syntax, workflow YAML/order/blocking-step checks and `git diff --check` | Passed. |

Local runtime is Node `v24.22.3`, while hosted jobs use Node 22. The pinned local Chromium download remains unavailable. **No new Windows proposal capture, visual review of those future images, or final 24-case browser pass is claimed.** The new source-bound capture and unchanged final comparator are wired for the next authorized hosted run and must succeed there. Full Isolated QA, native/platform/device and final candidate acceptance remain governed by their own gates.

The published GitHub job timestamps bound the existing Windows run at **06:57:11–07:08:07 UTC, 10 minutes 56 seconds**, leaving 19 minutes 4 seconds within its unchanged 30-minute limit. The existing independent-main capture, including installation, took 2 minutes 48 seconds; the six-dark reference step, also including its installations, took 1 minute 29 seconds; the failed 24-case comparison took 3 minutes 10 seconds. The new twelve-case capture reuses the already installed independent app and browser. Its duration is not yet measured, but the observed budget does not justify increasing the timeout. The next hosted run must establish its actual duration.

## Local evidence digests

Raw logs and downloaded artifacts remain outside the source commit under `/workspace/scratch/329b5223d4bc`.

| Artifact | SHA-256 |
| --- | --- |
| `hosted-16dfed7d-job-142459487223.log` | `13b385fada726f1e4d498544cf8005368eaf3ad14f7bf664949f7ea30745e0b3` |
| `hosted-16dfed7d-job-142459490341.log` | `f3975a8ffa676ec3e31abd0640bd529fdc3836c2b6662db98642180c48737a8e` |
| `hosted-16dfed7d-artifacts/vite-playwright.zip`, artifact `15461905017` | `4f389fe219ddc2a5aa2dffa747f056e20fada0d87bf08e6d23615e5ae264229b` |
| `hosted-16dfed7d-artifacts/vite-appearance.zip`, artifact `15461441741` | `36e8bcb2b39ab1843f5279564b21cfe7dea6eb73e15dabae6e7a67d67df14d64` |
| Original appearance diagnostic JSON | `1d706c021d541f62820aef3f8751a1e703fa2b59664c0936e3c7b5e1a88c7f55` |
| `hosted-16dfed7d-appearance-job-budget.json` | `a2bfa4c601e63c4694a72966efc31e02ceab140beb6baf987c107683aa244b75` |
| `leave-navigation-reference-controls-final-explicit-mode.log` | `b882c949ab3d41a5c3ff8a9f74f1d5be9dc6777eca7ad68450fa1131b5225bc5` |
| `leave-navigation-reference-controls-crlf.log` — final 27-control source | `1931f81743c52ddab8962d409f8584c2c91a6cce69b50757933e75113aa1d780` |
| `appearance-existing-comparison-controls.log` | `934cdbe217c78cfcb3e6cc7586dcf9e1c82f0a579473e250276841f8f4acd1df` |
| `leave-navigation-source-prepare.log` | `307770f1cd31edc7aab111e7324e328606b81ec6658b242622e757405b7ca6ab` |
| `leave-navigation-source-negative-controls.log` | `73696a59eb6f64b837d4d489ab442b1388ccfeedd4e33f3638375ef0f94c70f5` |
| `leave-navigation-proposal-discovery.log` | `10270ad5508deaeb6dcbdac1f193637890bcc1e7f21b94acc26fe27090013e9b` |
| `leave-navigation-original-artifact-check.log` | `eb32d9b3dfe498e16951338c61917f18e5936c2aa8f8f7c7253b88d7160be76e` |

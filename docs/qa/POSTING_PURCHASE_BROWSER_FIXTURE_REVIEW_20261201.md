# Posting purchase browser fixture review — 1 December 2026

## Observed hosted failure

Published source `16dfed7d3b98104a84003f7517a8aa2661dd2a98`, Frontend E2E Manual Verification run `46594302144`, job `142459490341`, completed with **235 passed, 5 failed, 30 skipped**. Four failures were fresh posting quote journeys in `frontend-posting-purchases.spec.mjs`: owner uncertain-create recovery, admin and organization surface binding, and authoritative resolution of an expired uncertain request. Their unchanged `$123.45 AUD` expectation could not become visible.

The retained traces show the actual browser sent `POST /api/v1/billing/posting-purchases/eligibility/` for pharmacy `101`, `FULL_TIME`, `PHARMACIST`, `FULL_PART_TIME` visibility, one vacancy, and hourly bounds `50`–`60`. The fixture did not register that route, so the shared fallback returned HTTP 200 with `{"ok":true,"id":999}`. The real shared purchase parser correctly rejected this malformed eligibility result before requesting a quote. The captured DOM displayed the verification and availability errors. This was a missing browser fixture boundary; accepting that fallback in production would be incorrect.

## Narrow correction

Base: local reviewed merge `712f48ff2eb50684b13cf986fce43253b30b5d4f`.

Only the posting browser spec changes. Its fixture now answers the exact eligibility POST with the canonical scoped response: `pharmacy_id:101`, `enabled:true`, `purchase_required:true`, `reason:'external_advertising'`. It asserts the intended pharmacy, employment, worker role, audience, vacancy count and entered hourly bounds. The subsequent quote assertion requires the complete posting payload to equal the one reviewed by eligibility.

The 11 existing browser test bodies and their page helpers are byte-identical to the base. The exact retained server quote of 12,345 cents AUD, consent gating, uncertainty persistence, current permission checks, explicit disabled-capability behavior, authoritative resolution, and no automatic payment assertions remain unchanged. No production client, shared parser, backend, package, lockfile, workflow, retry, timeout or screenshot reference changes are included.

Root independently reviewed the complete fixture diff against `PostingPurchaseEligibilityView` and the strict shared parser before integration.

## Local verification and limits

Local runtime: Node `v24.22.3`; installed locked Playwright `1.63.0`. The hosted workflow uses Node 22.

| Check | Result |
| --- | --- |
| `node --check frontend_web/e2e/frontend-posting-purchases.spec.mjs` | Passed |
| `git diff --check` | Passed |
| `node node_modules/@playwright/test/cli.js test --config=playwright.config.mjs frontend-posting-purchases.spec.mjs --list` from `frontend_web/e2e` | All 11 existing tests discovered |
| `node --test /workspace/scratch/329b5223d4bc/verify_posting_browser_fixture.cjs` | 5 passed, 0 failed, 0 skipped |

The local runtime proof loads the actual changed browser fixture and the actual shared `createPostingPurchaseApi` implementation. For owner, admin and organization it exercises eligibility, saved draft and quote, independently asserts amount `12345` and currency `aud`, verifies payload binding, and checks that no create, legacy post or resume occurred. Separate controls reject the exact generic hosted fallback, a wrong pharmacy, a mismatched fixture scope, and a posting changed after eligibility. It also verifies that all existing browser test bodies and page helpers remain byte-identical. This is API/fixture execution; it is **not** a browser execution result.

The local pinned Chromium download is unavailable in this environment. The complete posting browser cohort and the full hosted frontend workflow must run again on the final approved source. No alternate browser version or changed baseline is used to claim acceptance.

## Retained local evidence

Raw logs, traces and ZIP contents stay outside the source evidence commit. Files are retained under `/workspace/scratch/329b5223d4bc`; SHA-256 values bind this review to the original artifacts and local verification.

| Local artifact | SHA-256 |
| --- | --- |
| `hosted-16dfed7d-artifacts/vite-playwright.zip` — artifact `15461905017` | `4f389fe219ddc2a5aa2dffa747f056e20fada0d87bf08e6d23615e5ae264229b` |
| `posting-browser-fixture-proof.log` | `faaa6d21176617cfc282349bd3ee48047b6269534754a178c6c2f938ffd3e52b` |
| `posting-browser-discovery.log` | `3d9aefbce716bcda83403083fc2d098b5664dc0f95785d1764a692522162d5df` |
| `verify_posting_browser_fixture.cjs` | `c4014d934bd232f96acc103ab3cae547d0a961c4f698af5888ddeb712f849ab1` |

# Leave history browser assertion review — 1 December 2026

## Actual hosted failure

Published source: `16dfed7d3b98104a84003f7517a8aa2661dd2a98`.
[Frontend E2E run `46594302144`, job `142459490341`](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46594302144/job/142459490341)
reported **235 passed, five failed, and 30 skipped**. This review addresses only
the leave-history failure; the four posting-purchase failures have a separate
review. The hosted run remains failed.

`frontend_web/e2e/frontend-leave-balances.spec.mjs` failed in the worker's
recorded-zero/uninitialized-balance and read-only-history case. After clicking
**Show balance history**, the exact locator `OPENING · 0 hours` timed out after
eight seconds.

The retained screenshot and DOM both show the visible paragraph
`#21 · OPENING · 0 hours`, followed by
`Source: CERTIFIED_OPENING · synthetic-opening`. The trace records the expected
zero and uninitialized API fixture, the history click and the obsolete exact
locator. This is an expected-label mismatch, not evidence of absent history or
an invented zero for the uninitialized account.

## Narrow correction and independent review

The isolated correction is based on
`712f48ff2eb50684b13cf986fce43253b30b5d4f`. Reviewed standalone-leave administration
commit `f06d7aee` already added the ledger entry ID to the production history
label in `frontend_web/src/features/workforce/LeaveBalanceSummary.tsx`. Identified
entries support the existing auditable correction and reversal history.

The single E2E assertion now expects the full exact label
`#21 · OPENING · 0 hours`. Entry 21 is already explicit in the unchanged fixture.
Exact matching remains enabled. Production code, fixtures, timeouts, retries,
test counts and skips are unchanged. The source assertion, zero/uninitialized
distinction, read-only history, desktop/phone capture and width checks remain.
All insufficient-balance, stale-token, permission-revocation and invalid-pharmacy
controls in the same file remain unchanged.

The root reviewer independently inspected the exact diff, failed screenshot and
DOM and found no blocker. The correction checks the intended ledger identity
instead of removing it from the product or broadening the locator.

## Bounded local verification

From the isolated repository root:

```sh
env -u NODE_PATH node --test frontend_mobile/scripts/leave-balance-presentation.test.cjs
node --check frontend_web/e2e/frontend-leave-balances.spec.mjs
git diff --check
```

The existing compiled web/Expo presentation cohort passed **26 tests, zero
failures, zero skips**, in 5.166 seconds. It executes the actual production
components and retains exact-quantity, unknown-balance, current-scope and
approval/refusal controls. Syntax and whitespace checks passed.

This is not an installed-browser rerun. The pinned Chromium download is blocked
locally with HTTP 403; no alternate browser or relaxed browser gate was used.
Fresh final-source hosted execution must still finish the full leave spec,
including the phone-layout step that this failed case did not reach.

## Retained local evidence

The downloaded artifact is `vite-playwright-artifacts`, ID `15461905017`.
Raw logs, screenshot, DOM and trace remain outside the repository. The screenshot
and DOM are under the artifact's
`test-results/frontend-leave-balances-wo-001af-istory-on-desktop-and-phone-chromium/`
directory; the same directory inside the ZIP contains `trace.zip`.

| Local evidence filename | SHA-256 |
| --- | --- |
| `hosted-16dfed7d-artifacts/vite-playwright.zip` | `4f389fe219ddc2a5aa2dffa747f056e20fada0d87bf08e6d23615e5ae264229b` |
| `hosted-16dfed7d-job-142459490341.log` | `f3975a8ffa676ec3e31abd0640bd529fdc3836c2b6662db98642180c48737a8e` |
| `error-context.md` | `12818db02cf96dbeb157b178c1efa65b27229ab3049a4469795fe47fd51972c8` |
| `test-failed-1.png` | `db74fcc626f365895f9f9ad1e6cdf1e120c38680939a6313ecbe43bd47c5c070` |
| `leave-history-browser-712f48ff-presentation.log` | `ff771847fe64caf40f841177aba8ed58dc1386f6870b2b4da365b3f71d7bc418` |

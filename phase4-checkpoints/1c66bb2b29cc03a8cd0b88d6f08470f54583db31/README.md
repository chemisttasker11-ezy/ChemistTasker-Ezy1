# Integrate verified Finance and Marketplace work without replaying the draft

Previous exact product source recorded in backup: `c7f658767993503128994857938171e98c3564b3` (tree `e570be01502626eae1d2e4b1aaaf30180c9e28f2`).

New exact product source: `1c66bb2b29cc03a8cd0b88d6f08470f54583db31`.

Expected tree: `ad3dbd90d8eddd3a3316ac9f080429f9aeb4a582`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Checked that every owned file matches the separately verified source; latest eligible draft and Expo/role recovery not touched. Combined Shared Core build and exact 3 contract checks passed with both Vite static audits and a Vite production build.

# Vite finance panels: canonical integration

Base c7f658767993503128994857938171e98c3564b3; tested candidate 064e196f1da66c2d460a1d7dba90ca13f45e198d; tree 621c25fd5a0972ffd4180faf9309c8c11d472ba7. Five files only, each byte-matched to the finance packet at a10b58013ef224c768ff0dc34cf7603821d797cf. Both static contracts pass unchanged in strictness, including the shared UI ownership and 450-line orchestration limit. FinanceWorkspace is now 449 physical lines, with source JSX and callback behavior retained in the two extracted panels. The newer linked-booking invoice gate, composer and canonical M4 privacy assertions are unchanged; no boards, brand assets, or workflows edited.

- Production Vite build and app TypeScript passed against the exact candidate shared-core package built and packed locally, using locked local dependencies (Node 24.22.3).
- 59/59 local built Vite Chromium cases (Playwright 1.63.0), zero skipped/flaky/failures: worked booking to exact unsaved draft, canceled-invoice direct return and authorization, issued/received recovery and history, paid/part-paid, invoice and super-request approvals, worksheet, and adjacent shell/function controls.
- 7/7 overlapping scoped Axe-enabled Chromium reruns on that build, covering the booking controls/return, worksheet, received refresh in light and dark, and failed invoice recovery. Selectors and qualification are those implemented in each spec, not an app-wide accessibility pass.
- 68/68 Node tests across finance M4 semantics/worksheet export, reminders, cancellation cases and routes.

Only synthetic loopback fixture traffic; browser egress fails closed and no staging, live data, real financial writes or installation were involved. This port adds no route credit and is not release sign-off.

# Phase 4 Marketplace: port the verified Shared Core request boundary

- Base `c7f658767993503128994857938171e98c3564b3`; exact candidate `1b1b96dd1856dacafc098c0b1b3d0e5cef30e5f1`, tree `0adc751f63bd209168a2c2e6921071d4e4247d5a`.
- Select only the four Marketplace files from Codex's `a24760e700e79a8be3c9dce675444d4911d47847` (reviewed by Claude): `shared-core/src/platformApi.ts`, its `platformApi.marketplaceReplay.test.ts`, and Public Next `features/marketplace/goods-exchange-manager.tsx` and `goods-listings-v2.tsx`. No other fixture, Team Cover, workflow, design or permissions changes.
- `checkImageUpload` is the existing scoped GET with the original idempotency header. `confirmExchangeCompletion` is the same versioned POST with the existing request UUID in the body and transport auth replay explicitly disabled. Canonical account/session and exact readback/version checks, allowed actions, focus, and the uncertain outcome/no-resubmit handling are unchanged.
- Shared Core request contracts 3/3 and exact Shared Core TypeScript build. Strict boundary audit passed against the exact immediate base. Six existing Marketplace Node suites 51/51. Exact Next production build including TypeScript passed. Setup retried after the isolated copied package was supplied with its tracked registry; no tracked change was needed for the build.
- Local Chromium via exact production Next, authenticated synthetic fixtures and loopback only: 17/17 (9 buyer/seller pickup completion and 8 photo receipt/status), no retries or skips. Covers scope/receipt checks, uncertain same-key status, old-account/refusal and no confirmed action on stale data, and no transport authentication replay. Only synthetic browser fixtures handled calls and PNG input; nothing was traded, uploaded to a provider, merged, deployed or sent.
- This corroborates existing Marketplace route evidence; 0 new canonical route keys. No staging, physical-device or final acceptance claim.

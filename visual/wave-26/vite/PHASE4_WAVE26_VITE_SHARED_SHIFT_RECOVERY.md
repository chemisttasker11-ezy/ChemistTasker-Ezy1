# Wave 26 Vite shared-shift link recovery

The signed-out and signed-in entry is the existing Vite `/shifts/link` route. It preserves the original successful layout and all page and public board design decisions. Restricted links now explain the access check and offer sign-in only when the backend explicitly asks an anonymous visitor to sign in. An unavailable link offers other shifts; a temporary failure offers a fresh read of the same link. No new permissions, no claim of eligibility, no changed login return or authentication logic and no mutations. Recovery actions alone meet a 44px touch target.

- Exact rendered baseline `be45bac5d558a6ae3c8b79af195a611c5cd65176`, tree `8901052cc81b11a118ed7e8b9ce66ddbbc14f35e`.
- Exact rendered candidate `32c772ed3fc7e66c4b37a8400ba535b5a609d34a`, tree `cde5f640e9565fe45ceeb3ede93f28b0936565f3`, includes the actual Shared Core recovery classifier.
- Existing gradient, typography, card, palette, and action hierarchy retain their identity. Heading/body split exposes no HTTP codes or existence clue; sign-in copy does not imply eventual access. Temporary recovery is a visually dominant action and browsing remains available without competing filled buttons. Finished 390px images were actually opened and reviewed. No successful-view pixels changed.

| Actual Chromium 900px height; anonymous matching synthetic role, data and locale | Before | After |
| --- | --- | --- |
| Healthy, 390px (unchanged bytes) | [Before](before/healthy-390.png) | [After](after/healthy-390.png) |
| Healthy, 1440px (unchanged bytes) | [Before](before/healthy-1440.png) | [After](after/healthy-1440.png) |
| Explicit sign-in required, 390px | [Before](before/sign-in-needed-390.png) | [After](after/sign-in-needed-390.png) |
| Unavailable, 390px | [Before](before/missing-or-expired-390.png) | [After](after/missing-or-expired-390.png) |
| Temporary read failure, 390px | [Before](before/temporary-503-390.png) | [After](after/temporary-503-390.png) |

## Verification

- [Baseline reproduction](before-test-archive.log): both healthy paths passed, three expected recovery regressions reproduced (competing/futile actions and backend diagnostic).
- [Candidate Chromium](after-test.log): 15/15. Covered the exact sign-in/registration return, signed-in refusal, missing token with zero shared reads, terminal 4xx without redundant retry or index data, temporary 503/429/offline with keyboard retry of the same read and zero app mutations. Scoped WCAG axe scans at 320/390/1440 had zero violations, no horizontal overflow, and measured 44px minimum controls.
- Vite TypeScript `tsc -p tsconfig.app.json --noEmit` and baseline/candidate production builds passed. [Audience contract rerun](audience-contracts.log): 25/25 against the matching Vite and new Expo/Next implementations, preserving account-change suppression and manager target-pharmacy behavior. This is mounted harness evidence, not backend or device acceptance.
- Browser spec `frontend_web/e2e/frontend-vite-shared-shift-recovery.spec.mjs` uses synthetic intercepted reads, exact route/return and a local production Vite preview via `CT_VITE_SHARE_ORIGIN`; optional `CT_VITE_SHARE_AXE` enables scoped named accessibility scans. No live authentication, staging, installs, deployment or hosted gates ran.

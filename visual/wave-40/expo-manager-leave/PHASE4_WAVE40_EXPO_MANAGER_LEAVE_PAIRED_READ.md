# Wave 40 | Expo manager leave paired read

The manager’s selected pharmacy/status failure used to render the same green Pending 0, Matching 0 and “No leave requests” as a complete empty result. In the reproduced failure the requests read already held a pending request, but the paired balance read returned 503.

- Figures, genuine-empty copy, balance data and decision actions now require both current authorized results. No partial request, guessed balance or decision is offered on failure. A complete empty pair retains the original empty presentation. Product copy replaces raw transport detail.
- Status selection is still available after a recoverable failure. The existing Try again control repeats the exact two scoped reads, never a decision or mutation. A deliberate change to Approved reissues the chosen Approved selection. A terminal 401/403 clears private data and hides retry/pull; a temporary failure from one endpoint cannot hide terminal refusal from the other.
- Existing approval, rejection note, staffing selection, signed balance token and unconfigured categories retain their business rules. After an existing 409 conflict, the row visibly disables Approve and Reject while the review is stale, including after closing the dialog. The existing direct scoped balance refresh restores both actions after a verified pair. Session generation and account/pharmacy/status keys fence delayed readers and former callbacks.

Applied the existing brand and ParityUI components, Impeccable distinction between known empty and failed, and Expo/Vercel scoped read guidance. The healthy screen’s typography, status colors, cards and information hierarchy were retained.

## Actual rendered proof
Matched exact running Expo route /workforce/leave-requests?pharmacy_id=9 with React Native Web/Paper, at 320×900 and 390×900 light. Synthetic authorized owner, pharmacy and Queensland worker; same theme/font/data/time. Real project route, parity layout and balance presentation. Auth/workspace transport, shell/animation and icon drawing are fixture boundaries. I opened the 320px before/after balance outage and the 390px successful retry; the candidate keeps the status filter and direct action without numbers or empty copy. The prior false-empty view is in before/balance-outage-requests-*.png; after/retry-recovered-request-*.png shows the legitimate request. All eight paired healthy/empty PNG comparisons are pixel-identical.

At both widths, 13 candidate states captured: confirmed empty, balance-only or requests-only outage, keyboard retry, clean scoped results, filter change, terminal 401/403, same-account rotation and separate account replacement. Old synthetic reads could not restore former worker facts. No browser decisions, writes, external calls, page errors or overflow. Four scoped WCAG axe scans found no violations. Native install, device gestures/screen readers, dark mode, real staff permissions, leave submission and provider acceptance are not established. The 409 affordance checks use local mocked decision receipts only, not a rendered or real operation.

## Reproduction and recovery
102 focused leave, authority and auth checks passed, and isolated Expo TypeScript exited 0. The full source patch applied to a temporary clean combined baseline index produces the exact final candidate tree. Exact source and trees are in source.txt.

    node --test frontend_mobile/scripts/{leave-balance-presentation,leave-pay-treatment,workforce-request-isolation,auth-startup,gm01-auth-clients}.test.cjs

Extract fixture.tar.gz separately per checkout and use populated product dependencies and local Chromium and axe-core:

    CT_BASELINE=1 CT_PRODUCT=/path/to/baseline CT_EVIDENCE=/absolute/out/before bash ./replay.sh
    CT_PRODUCT=/path/to/candidate CT_EVIDENCE=/absolute/out/after CT_AXE=/absolute/axe-core/axe.min.js bash ./replay.sh

Set CT_PORT or CT_CHROMIUM if needed. No hosted gate started.

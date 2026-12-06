# Check interrupted Marketplace handovers before another action

Previous exact product source recorded in backup: `2e9e7bfb20e05935d44802533ecbbc504cd46d2f` (tree `3b2debb043c7334c1a19be2a620c6d3061d1b8b8`).

New exact product source: `2c25976b9824f6dce4b78a38a85c9f72a62ffdd8`.

Expected tree: `619d9a764f4e6efaacf8ff4170627bfdf9f338aa`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Expo J11: verify an interrupted Marketplace handover confirmation

Candidate: `404cf7a71bb9f54f2ae388b1cf24b8b84a2e67e3` (tree `0a326ba07add3c2c46dccb19a8d0f01a155c414a`), based on `517d94ca99d3f9d440c6a7d0c16ee04aa05fe789`. Primary route: `expo /marketplace/exchanges/:id`, authenticated ordinary-goods buyer and seller. The verified 403 exit also opens the actual authenticated Expo `/marketplace/exchanges` route, independently exercising its scoped list GET and true-empty “No exchanges” state. Neither route was previously exact-linked in the 166-route tracker; +2 scoped routes eligible. This does not cover populated or failure-state list behavior.

- Before: loss of the completion response left stale accepted state and a repeatable Confirm completion action. The exact source reproduction uses the actual route and Shared Core transport.
- After: one no-auth-retry completion request, then read-only status verification scoped to this exchange. The persisted fence binds the API environment, account and exchange, contains only the submitted version, and survives restart in the lifecycle test. Unchanged, wrong-scope and other-participant-only reads cannot resolve an ambiguous completion; the last case never enables a repeat. A receipt is acknowledged separately from completion. A verified 401/403/404/410 removes access and sends the user back to My exchanges. Known rejection requires a fresh exact read before returning any server-authorized control.
- Genjutsu thesis: calm confirmation, not urgency. Keep original healthy brand typography, violet accent, cards and spacing; when status is unverified, emphasize one short check and the direct escape. Matched 390px pre-submit frames are byte-identical (SHA256 `5e9e48cfebba32bea52b81a2eea7268e10d570428016e9a7aeca922ae951cc8d`). Readback uses the standard contained violet control with a 48px minimum. Evidence includes 320px at 140% and 200% text, buyer/seller outcomes at 390px, and actual denied-to-empty-list exit; native screen reader, OS persistence or physical-device acceptance were not claimed.
- Verification files: `unit-final.log` (158/158 Marketplace and adjacent Node checks including 8 exact recovery checks), `ts-final.log` (Expo no-emit), `baseline.log` (1 reproduction), and `final-committed.log` (5/5 actual React Native Web and Shared Core browser profiles in Chromium 153). All browser API activity is synthetic and fails closed for unexpected calls. No live Marketplace interaction, installed-device acceptance, merge, deployment or scope expansion.

Independent review confirmed compact 200% checking and original healthy branding; the pre-existing healthy status wrap is out of this recovery patch. Product/test files match the committed isolated candidate.

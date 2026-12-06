# Verify the Explorer sign-in, mobile check and Web workspace journey

Previous exact product source recorded in backup: `7c420c1cbd17295c04924b2e57dd81ad64108ed7` (tree `3c241c26bcb1c5c62707f03fddcef5a4cade22b1`).

New exact product source: `5f925f27d62f827a0deb04d20dc6eb329baa910c`.

Expected tree: `e22e062b135c50d398d411d9d026d161d73ee9e9`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Connected J01: mobile verification to the built Vite Explorer workspace

Exact product source `7c420c1`; evidence-only source `2727699c157b577c8175639db717a79c852f65be`. Clean Vite and Next production builds from the exact product source, fresh locally packed Shared Core, Chromium 153, synthetic loopback only. There were no product changes.

- Verified local browser 2/2 at 320px/140% and 1440px: real signed-out Next dashboard bridge to canonical sign-in with `next=/dashboard`; cookie-authenticated Explorer remains in the Next mobile-verification gate. One explicit request, invalid code shown with retained entry, then one valid code held deliberately. During the held and earlier invalid states the client did not read any role dashboard, and pressing Enter while held did not create another request. No SMS provider or real notification was used.
- After synthetic current-account verification, the existing Next role bridge resolves the same destination and loads the built Vite Explorer overview. The real Vite assembly renders the proof response from the role-specific authenticated endpoint, including a working-looking opportunity entry, without probing other role dashboard APIs. The test does not activate that follow-on action.
- Reload renders the same actual Explorer content using the existing synthetic HttpOnly session cookie, without another login/code submission or materializing tokens in local or session storage. Receipt contains only transport methods, paths and state flags. This is independent of the earlier pharmacist connected handoff and signed-out public email OTP-to-Board proofs.
- Arrival/reload retain the existing violet/navy banner and layout. Independent visual widening is separate: the unchanged baseline compact metrics show a clipped long label and awkward mid-word wrapping at 320px enlarged; this test verifies gate and rendering, not compact metrics sign-off. No installed, provider delivery, full J01, staging or release acceptance.
- Add one new existing route scope: Web `/dashboard/explorer/overview` (verified Explorer, unverified branch withheld, confirmed identity then actual workspace, cookie-backed refresh). Supplemental existing Public `/dashboard`, `/login`, `/mobile-verify` scope only, no new keys for those paths.

Evidence only. The signed-in overview is one previously uncredited Vite key; no added credit for the already scoped Next entry points. Synthetic mobile code only; no account or provider activity.

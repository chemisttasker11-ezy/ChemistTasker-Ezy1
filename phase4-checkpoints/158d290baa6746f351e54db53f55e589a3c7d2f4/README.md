# Verify private Talent Board roles and same-page recovery

Previous exact product source recorded in backup: `495416665c15ec4b4fc5987437ac2403db05fbb1` (tree `58f02bfc7a111b4eb140ac9bf4a21df1ca2d933e`).

New exact product source: `158d290baa6746f351e54db53f55e589a3c7d2f4`.

Expected tree: `f2fa3ea8cfba9a2c9d954f7615f613ed85c2b7b5`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Web J10
Temporary private page 2 failures used to silently fall back to page one. Now the precise page and filters stay available until retry, without presenting stale cards. Pharmacist saved-card browsing, owner retry, organisation empty/reset, and wrong-role safe escape were exercised. Four production Vite Chromium tests passed, Vite build and exact declaration TypeScript passed. Healthy matched synthetic cards were byte-identical before and after.

## Expo J10
Temporary private reads show a useful same-filter retry instead of false zero/empty or raw diagnostics. Denial and ended session have contextual exits without exposing the previous account. Matched actual Expo role wrappers and linked publish/cancel, legacy handoff and exact page-two retry yielded ten mounted Chromium passes, 60 focused Node tests and whole Expo TypeScript. No changes to current Talent Board design, role policy, data reveal, or healthy cards. The wider public Discovery VM baseline and candidate both showed the same nine failures and are not credited.

Integrated API version and whole-tree strict transport audits passed. No apps were installed, no live booking or publish writes, no merge/deploy. The current focused pilot remains separate.

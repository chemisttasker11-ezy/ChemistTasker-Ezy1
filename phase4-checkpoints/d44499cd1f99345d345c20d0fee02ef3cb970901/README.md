# Expo feedback route recovery and parity

Previous exact product source recorded in backup: `8501cc2204693a0bdd1fc63643d0db720f2711cb` (tree `8515cdabd161b6c8f1d7a3441ee301f790b5b8e1`).

New exact product source: `d44499cd1f99345d345c20d0fee02ef3cb970901`.

Expected tree: `d44765ff2a1dfda40c2f8dc8b0befd4f60ca1a9f`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Expo feedback route recovery
Baseline `f0b322ddc16f4c1f6f57c74496f9348232261486`; isolated candidate `7dea992f26971d255e261ede96ed6b52c6e5e341`, exact tree `3290b5b0d0838752ebdde1bae9d96aaeb92027b8`. Chromium rendered the actual Expo file routes in RNW with the real Paper theme, Outfit/Inter, and Shared Core adapter. Native stack, navigation destination, storage and animation use test seams. Every recorded API request was a synthetic loopback-fixture GET only.

| Exact route | Actor | Scoped proof |
| --- | --- | --- |
| `/ratings` | Synthetic self pharmacist and pharmacy owner | 320px at 150% and 390px. Healthy records, valid empty, denied, malformed duplicate scope with no read. Confirmed later-page 404 exposes one keyboard-focused Back to first page (one read, same inbox); 503 and nonpagination 404 keep same-page Retry. Access check requests existing access guidance. |
| `/shift-reviews` | Synthetic pharmacy owner | Healthy recorded private review, confirmed empty and explicit 403, 503 exact same-pharmacy retry. Permission state requests existing access guidance instead of retry loops; unscoped link requests Notifications without any API read; both assertions stop at navigation boundary. |

Final 14/14 browser cases, 3 targeted Axe WCAG A/AA scans (ratings first-page, shift-review denied and transient action controls), Expo typecheck, and 22 adjacent VM cases (12 ratings, 10 cross-platform completion reviews). Baseline 8/8 characterization reproduced missing ratings pagination recovery and identical denial/transient copy for shift reviews. Four matched healthy frames byte-identical at compact/enlarged and normal width. Independently reviewed compact CTA presentation separately; no design asset, motion system or healthy styling changes. Existing Expo networking, router and Impeccable guidance informed scoped reads, clear state and permission copy, retained branding and bounded enlarged text checks.

This is read/recovery evidence only; it does not assess review submission or draft preservation across review-refresh errors, live authorization, installed app, full app-shell or complete user-journey acceptance. No backend, permission, monetary, rating-policy, booking or attendance rule was changed. The Web-folder cross-platform test change is only navigation fixture plumbing, not Web product code.

Product and fixture paths match the isolated exact reviewed source. Canonical Home, role enforcement and actual review submissions were not exercised beyond scoped fixture and navigation-intent boundaries. Web product unchanged; only its cross-platform Expo test loader fixture was adjusted.

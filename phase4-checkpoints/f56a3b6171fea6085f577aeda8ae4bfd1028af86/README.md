# Web selected-shift application and accessibility

Previous exact product source recorded in backup: `5b0816b50cd260dcb9a393baac9d30c43f89f44e` (tree `1faeef53be301ba4636e75de340bf104a8a04d16`).

New exact product source: `f56a3b6171fea6085f577aeda8ae4bfd1028af86`.

Expected tree: `09ccab760437f0f743e79644abed64398356cb12`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Web J04: one selected date, accessible shift breakdown
Baseline df2afca4e41e00c743ba597dcdc67fd866ea78b9; candidate 9f12adf2a62577d7ac92aa5fb614bc9dccd71660 (05d630ca60a4f54fb2706a770650e8699ee8b698). Repository-owned fixture: frontend_web/e2e/phase4-worker-apply-journey.spec.mjs. Both Vite production builds and two Chromium tests on each version passed on loopback. Fixture closes WebSockets, blocks all non-local traffic and rejects all non-application mutations. User and pharmacy records are synthetic.

- New scoped route /dashboard/otherstaff/shifts/public: technician at 320×820, 165% text, light. Actual Shift Centre/Browse, Expand, name and Space-select the January 15 checkbox, leave January 22 unselected, keyboard submit, no Applied state until held synthetic response resolves. Sends exactly one public express-interest POST with slot id 826 only. Interested shows only January 15; reload preserves one Applied state from fixture read scoped to same worker. No booking, payment, or other write.
- Supplemental existing /dashboard/pharmacist/shifts/:id: pharmacist at 1440×900 dark. Actual deep link; same selected-date interaction, one authenticated shift-detail express-interest POST, action disabled while response held, other date still available, and renewed interest read restores the applied marker on reload. No booking, payment, or other write.
- Scoped Axe label check changed from label violation to zero on both routes and both date checkboxes now have distinct accessible names. No styling, auth or permissions changes. Healthy-expanded and keyboard-selected pairs byte-identical at both sizes. Compact applied pair byte-identical. The desktop applied capture has a small transient 12×31-pixel difference; desktop applied state verified by DOM, not claimed byte-identical. Independent visual found existing compact header pill overflow; not caused by this edit and not claimed fixed.
- Limits: application-interest subset only, no real API or accounts; no poster offer/accept/payment/journey sign-off or installed proof. No public Next or Talent/Job Board redesign.

Candidate adjacent regression: 12/12 Chromium passed (Browse keyboard controls/save, density/navigation, dated offers, exact worker detail terminal/retry/healthy and auxiliary failure), adjacent.log.

Root integrated the exact tested files over reviewed main; independently checked matched visual pairs and the small pre-existing compact heading overflow. No whole-J04 or device sign-off.

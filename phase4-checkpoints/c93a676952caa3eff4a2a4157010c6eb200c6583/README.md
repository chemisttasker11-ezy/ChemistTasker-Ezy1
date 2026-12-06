# Web shift review: full compact times and fee retry focus

Previous exact product source recorded in backup: `c4f5e613c4081c1a08e1ca5081a3359dc974f6a4` (tree `f6a87e8cde0beb6453835ee954e5c74869598801`).

New exact product source: `c93a676952caa3eff4a2a4157010c6eb200c6583`.

Expected tree: `977aa5729ec7c417d2f6a3cf89796f1c19e385d3`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Web J03: correct a missing date, verify time and rate, and review an estimate

- Exact baseline `d44499cd1f99345d345c20d0fee02ef3cb970901` inherits current checked main `5695f0b0aab3888604dc02a13ff569aa08acf53e`.
- Exact isolated candidate `13c2d60b93852f8abfb08600b223c2314386634a`, tree `b2d9c2d67ebb6f316d1ebe9720f05603a6db54c2`. Two product components and one durable Chromium fixture; no new dependency, account, publication, provider or real payment.
- `/dashboard/owner/post-shift`: real Web wizard at 320 dark with 140% text, synthetic Brisbane selection. Keyboard progression detects no slot; designated action focuses the date editor. A selected date keeps both native 10:15 AM and 04:30 PM readable; actual input width exceeds the 160 CSS px test threshold whereas baseline is below 125. Explicit Add date creates one slot. Review shows the same local Saturday, 12 December, 10:15–16:30 and synthetic 87/hr with the worker's Apply Now unavailable. A temporary estimate failure displays useful copy, does not show any amount yet, and keyboard retry keeps focus on the title while waiting. It reads only the same scoped estimate once more; back retains the exact rate and times. No authorized version of publishing, checkout or application is triggered.
- `/dashboard/organization/post-shift`: real Web wizard at 1440 light with a different synthetic selected pharmacy in Sydney (another pharmacy is present, excluded from the calls). The same correction, exact local slot/rate and pre-post review assertions pass. The Chromium context is in Los Angeles for both journeys; this is local date/time display, not comprehensive DST verification.
- Both baseline characterization cases preserved existing route behavior but showed raw “Failed to fetch” and focused the page body when Retry was replaced by loading. Candidate makes no pricing, access, permission, selection, payment or posting behavior changes. On both routes the only allowed side-effect-like POSTs are scope-exact read-only estimate and rate calculation fixture calls; other writes are rejected and recorded as failures.
- Candidate Vite production build and app TypeScript pass. Initial built Chromium run 7/7 (two connected cases, plus five adjacent required-date, date editor, and draft tests). Exact final runner 2/2, with two focused Axe checks of recovery action semantics. Independent local visual issue observation: baseline compact fields rendered only time fragments; candidate shows both complete times. Healthy Review before/after at 320 and 1440 and 1440 missing-date are pixel-identical. The 1440 filled-date frame differs by 12 pixels at the scrollbar edge. Compact time input intent and estimate recovery copy/height are the bounded visual changes.
- This is stronger scoped Web J03 evidence for two existing keys, zero new route count. It does not verify a final publish, charge, checkout, role enforcement against a server, complete J03, or installed devices.

Integrated files exactly match the verified isolated source. Both posting routes already had scoped evidence. This improves the connected pre-publish path but does not cover a posting mutation or whole J03.

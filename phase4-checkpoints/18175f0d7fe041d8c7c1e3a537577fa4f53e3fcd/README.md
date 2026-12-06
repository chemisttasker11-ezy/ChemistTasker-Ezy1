# Wave A timesheet period scope follow-up

Previous exact product source: `1c619a1aeb33f31bb0f9003b352ce55dabafb536`.

New exact product source: `18175f0d7fe041d8c7c1e3a537577fa4f53e3fcd`.

Expected tree: `aca5207adc486314783c4262340cea581e54244a`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Synthetic delegated roster manager on exact /dashboard/workforce/timesheets?pharmacy_id=101. Changing periods or pharmacies discards late catalogues, summaries and workers; a mismatched result or lost access does not substitute another period. A transient worker-filter failure may retain only the verified same-period summary. The selected-period inline retry stays GET-only. Verified Vite production build and TypeScript, 19 focused Chromium controls, 1 separately run existing Recalculate contract smoke, and 1 matched synthetic baseline reproduction. The integrated tree exactly matches the verified source tree of 8d623ae6edac0b678f3dab1cfecb1dadc7da57ae. Matched narrow and wide fixture screenshots inspected. No installed, live, or full-journey acceptance.

# Phase 4 appearance review: dark-mode logo and avatar initials (2026-12-10)

Source commit: 2f96ee075743f9733bc19e3581b6a91a69edaadd (CI run 48474272255, artifact vite-appearance-artifacts 16366434898).
The 17 Windows references in `frontend_web/e2e/reviewed-appearance/phase4-20261210/` are CI's own renders of that commit.
Each was compared pixel by pixel with the previous reference; every difference is one of three intended changes:

1. Dark mode: the navy wordmark on a white plate is replaced by the light-on-dark logo (sidebar and top bar).
   Files: chat-dark-390/1440, invoices-dark-390, invoice-review-dark-1440, pharmacy-overview-dark-390/1440,
   pharmacy-settings-dark-390/1440, shift-filters-dark-390.
2. Avatar initials are white on the purple avatar (were dark navy). Files: the light files below and the dark ones above.
   invoices-light-390, pharmacy-overview-light-390/1440, pharmacy-settings-light-390/1440, shift-filters-light-390,
   chat-light-1440.
3. Chat on phones hides the decorative conversation avatar so the title and member count get more room
   (chat-light-390, chat-dark-390).

pharmacy-settings-light-1440 also shows 68 pixels changed by 1 colour level along a card edge (rendering noise).
No other region changed. Reviewed by the #294 orchestrator; the change itself was reviewed by Claude A.

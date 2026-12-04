# W52: Keep Photo ID actions behind a confirmed read

**J01/J13 signed-in Vite:** `/onboarding/explorer?step=identity`, inventory-only at the previous exact route ledger. Scoped to the Explorer Photo ID step; no other role or verification workflow changed.

## Observed problem and change

On the exact W51 built route at 390×960 and 1440×960, a failure of the Photo ID step's own onboarding GET (with the existing sibling summary still successful) displayed “Photo ID · Not verified” and enabled Document Type, Upload, Save and Submit & Verify against a default empty record. 503 displayed a transport error with no retry; 403 exposed raw synthetic refusal text. This misrepresented an unread status as a known unverified document and gave no way to reread the step.

W52 withholds the editable form, file controls and badge while the step status is unknown. A 503 offers one stable keyboard **Retry Photo ID details**, which performs only the exact existing Explorer onboarding GET within the current user/session. A 403 shows an unavailable result with the safe existing **Go to Explorer dashboard** exit. No other summary reread is added. A successful read shows the same known unverified/no-document state and preserves its existing form/edit/upload/Save/Submit flow. No new background refresh, export, upload or submission is added; verification and mutation handlers stay unchanged. Leaving the step or changing session invalidates the old read.

## Exact source
- Base W51: `32d120161b905439b3b5330b0db8d08be4e2d00a`, tree `1dc87b8208861b00df4f608d9d49486fcbccf575`.
- Candidate: `426665ca128abcb89a3b6f750cb7326be259bd9e`, tree `1eb0fa7d838731bc2b820a36f4b4b4eec862c6b6`.
- Only `frontend_web/src/pages/onboarding/onboarding_explorer/IdentityV2.tsx` and `frontend_web/e2e/frontend-explorer-photo-id-recovery.spec.mjs`. `WAVE52_FINAL.patch` SHA256 `e17a3d64b459ff1a340c56782732e04372a581837087111c58b8f3c019bbe7ed`, exact alternate-index replay onto the W51 tree, clean isolated checkout from consolidated object pool.
- Both Vite builds/app TypeScript and 7/7 built Chromium cases passed. 8 scoped axe scans were clear, 13 browser frame receipts, 6 pre-change frames and 2 byte-identical healthy source pairs under the same runner. The actual standalone renderer stays light; 1440 retained the stored dark preference for parity with baseline but does not establish dark-theme proof.
- The verified sibling summary is preserved even with denied/unavailable Photo ID. At each width: hold step GET, unknown state hides all Photo ID controls; 503 offers one exact fourth Explorer onboarding GET after three initial existing reads, keyboard Tab/Shift+Tab/Enter, stable focus outline, no form until verified response. 403 safe exit reached the actual signed-in Explorer dashboard. A delayed Photo ID response does not reopen its step when the same user continues to References. Healthy controls confirm genuine no-document status independently. No files or photo identities were used, opened, selected or verified.
- The original mobile standalone onboarding document has an existing +16px horizontal width; the owned Photo ID region has no overflow in scoped candidate receipts. This unrelated shared shell behavior and standalone theming were not changed. Dashboard-wrapped same-component fault routing/persona was not independently attributed or signed off by this slice.
- Synthetic fixture users only; no real credentials, records, photos/files, identity validation, direct API calls outside loopback, permissions/role changes, provider access, app writes, releases, remote writes, or installed/browser-wide acceptance claimed.


Independent actual visual review: compared the prior 390px editable default state with the focused read-only retry. The adjacent verified profile summary stays visible and is not confused with a Photo ID decision. At 1440px the unavailable state clearly offers the existing role dashboard and keeps the normal step navigation intact. No photos, document data or detailed receipts are included.

[390px keyboard retry](visual/wave-52/photo-id-retry-focus-390.png) · [1440px unavailable and Explorer exit](visual/wave-52/photo-id-unavailable-1440.png) · [exact source checkpoint](checkpoint-219.md).

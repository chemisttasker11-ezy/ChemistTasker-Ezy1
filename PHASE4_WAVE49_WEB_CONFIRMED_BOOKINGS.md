# W49: Recover confirmed bookings and their pharmacy links

**Published signed-in Vite routes:** J04/J05 `/dashboard/pharmacist/shifts/confirmed`, with the same page used by `/dashboard/otherstaff/shifts/confirmed`. Both were inventory-only in the prior route ledger. No changes to public boards, navigation, backend, contract, attachments, or calendar/payment providers.

## Observed and fixed

On exact W48, one 503 from the existing authenticated `GET /api/v1/my-confirmed-shifts/?page=1` rendered “No confirmed shifts yet” alongside a transient outage snackbar. An opened booking document link consumed its `documents=1611` parameter, overwrote the outage with a false document-unavailable snackbar, and still displayed the false empty. The actual published link is emitted by the backend as `/dashboard/<worker role>/shifts/confirmed?documents=<shift id>`. Existing healthy results and known-empty results are separate controls.

W49 gives a temporary failure a persistent labelled, keyboard-usable read-only retry, never a false empty. The existing exact document intent stays in the URL across the outage and read retry; only a successful current worker read can open its matching pharmacy details or disprove it. The link is consumed after confirmed disposition, preserving unrelated query data. Current-account/role/workspace/site and browser-session fences prevent the page from adopting old rows, a previously selected pharmacy, or the previous scope's auto-open intent on a scope change. 401/403/404 terminate the page read and clear document intent, with a safe dashboard route rather than a retry; 403 rendered directly in the fixture, while app-wide session handling is unchanged. Healthy cards, active tabs, booking facts, cancellation entry, the existing list/page transport, and the actual documents dialog remain unchanged.

## Exact source
- Base W48: `561cb9c46e75cb6a4379e9578ea197bf3cec06cf`, tree `5df5fc24ef0fa7671eb03f4a5f085d87396ddf22`.
- Candidate: `1189f811433d66ef5ccff751284d57d6514f5a9c`, tree `0a258634a0e93c0c731ccfb1cecd601c790c07f6`.
- Only `frontend_web/src/pages/dashboard/sidebar/MyConfirmedShiftsPage.tsx` and `frontend_web/e2e/frontend-confirmed-shift-recovery.spec.mjs` changed.
- `WAVE49_FINAL.patch` SHA256 `4ae87bb420b2d0c1f5155902b091392ef5bc5cb6e78fa99d5f5b0009348dc911`; alternate-index byte/tree replay on the exact W48 base produced the candidate tree; local isolated tree clean.

## Exact test and visual evidence
Copied/local installed dependencies, compiled the exact shared-core base and typed the candidate Vite app. Candidate and baseline builds passed. The final Chromium test matrix uses the actual built Vite app (not a mounted mock component), real product router and dialogs, mock authenticated workers, intercepted same-origin/local configured API and blocked outside origins; no app mutation, attachment/Maps opens, or data change. Four light healthy/empty captures at 390/1440 were matched byte-for-byte. Recovery/error UI was inspected at phone and desktop sizes light/dark (the active scope remains the Confirmed route), and keyboard Tab/Shift+Tab/Enter use was checked; failure, keyboard, recovered content, and terminal paths are included in scoped axe checks.
- Seven recoverable cases (pharmacist plain or linked, and real Other Staff deep-link shape without a workspace parameter; 390/1440, light/dark). Each performed exactly two same worker list GETs, with focus kept in Confirmed during the reread and no apparent empty result during uncertainty. Linked retries open only the matched confirmed pharmacy dialog. No document files are downloaded or opened.
- Four healthy/empty comparator cases, one explicit 403, one confirmed empty for a previously supplied document link, and one delayed previous-scope read after a same-mounted-route query scope change. The old scope response neither replaces current rows nor opens its prior document.
- Not a claim for actual account switching on real devices, installed mobile, staging, full-page axe, private real documents, or final release acceptance. The same-mounted query/site boundary is exercised in browser; expiry/account binding is also enforced by auth and current session guards in source.


**Recorded totals:** 14/14 candidate Chromium tests, 22 scoped axe scans without violations, 32 candidate frame/route receipts, 16 baseline PNGs, and four byte-identical matched healthy/empty control images. Both reports record no attempted product writes or external provider activity. The harmless build-only warning for existing large chunks remains.

Independent source and actual visual check: the 390px outage no longer resembles a healthy empty page; the one action is persistent at the point of failure. The dark linked state shows a distinct, high-visibility keyboard focus outline and explains what the retry will do. Healthy page layout remains unchanged. Only error-state views (without bookings or document details) are included here; detailed browser receipts and document views stay local.

[390px outage before](visual/wave-49/before-outage-390.png) and [after](visual/wave-49/after-outage-390.png) · [dark linked keyboard focus](visual/wave-49/after-linked-focus-390-dark.png) · [exact source checkpoint](checkpoint-216.md).

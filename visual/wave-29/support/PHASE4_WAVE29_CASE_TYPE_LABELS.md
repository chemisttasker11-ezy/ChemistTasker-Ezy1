# Phase 4 · Wave 29 · Case type names in Support

Baseline source `f49cc2c928e55b08e12708d662d6d1131746f7d2`. Candidate `e81b9ba360ccbffcbb5994926e894bb36bd455fa`, tree `6640a2370a6e9cffe34f7e76ad7b402471ecedc0`; runtime commit `3aa6e977361b0d71200d14ba3b082247ab4f8e21`. Exact OTP route `otpadmin:support_domainaction_export_case` at `/{ADMIN_URL}/support/domainaction/export-case/`.

The 16 existing case types had internal Django names as operator-facing choices. The form now displays clear labels, including **Shift booking checkout**, which is a checkout attempt and not proof of payment, **Platform payment record**, **Booking cancellation or no-show**, and **Ahpra registration check**. The registry remains unchanged. The complete ordered list of submitted values, effective default selection, selector and form design, authorization, confirmation, export handling and terminology elsewhere remain the same. Future types keep their original supplied display label if no explicit mapping exists.

| Paired state | Before | After |
|---|---|---|
| Existing default at 320 | [Before](before/default-320.png) | [After](after/default-320.png) |
| Existing default at 390 | [Before](before/default-390.png) | [After](after/default-390.png) |
| Existing default at 1440 | [Before](before/default-1440.png) | [After](after/default-1440.png) |
| Registered booking cancellation at 390 | [Before](before/cancellation-390.png) | [After](after/cancellation-390.png) |
| Future-type fixture at 320 | [Before](before/fallback-320.png) | [After](after/fallback-320.png) |
| Longest known label at 320 | [Before](before/pharmacy-admin-320.png) | [After](after/pharmacy-admin-320.png) |

Actual synthetic Django GET generated both sides from the precise source snapshots. Matched Chromium controls verified unchanged ordered values, checkout default, dynamically registered cancellation selection and future-label fallback at 320/390/1440. No horizontal overflow; all known option labels fit in the control and the longest label is visibly intact at 320. Scoped axe reported no violations in the checked form at those widths. [Five Django GET checks](GET_TESTS.log) also passed, including the existing case-activity link permission and OTP redirect checks. No real records, external requests, exports or POSTs, or domain/admin writes were involved in the proof. This is not an installed/assistive-technology or production test.

Replay with the included fixture Python/JS in a disposable folder and put the baseline and candidate captured GETs in its `before/` and `after/` subfolders (set `CASE_CAPTURE_FOLDER` for each corresponding isolated Django test run). Run the Chromium script with `PLAYWRIGHT_MODULE`, `AXE_MODULE`, and `DJANGO_STATIC_ADMIN` pointing at local dependencies. Rendered HTML and any ephemeral session data are not part of the archive.

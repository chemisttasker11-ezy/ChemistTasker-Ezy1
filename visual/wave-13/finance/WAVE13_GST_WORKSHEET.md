# Wave 13: dedicated Vite GST worksheet

## Scope and exact source

- Worker Web `/dashboard/pharmacist/invoice?workspace=internal&pharmacy_id=101&tool=bas`; real Vite route, loopback preview and synthetic responses only. Wave 3 covered the owner's received invoice archive/revision review, not this worksheet.
- Original built at `965cdf93f5748151341aca1e73de03e5c6a6a971` (tree `38fa24f732c5846dc1fe9b654e37cade1322c275`), final isolated `660843d60156c0e598c3e7d9e57cbdad0014a858` (tree `2720a5af3c9c5f62cc8839c5018a431150ad9803`). The last commit changes only browser tests; Web runtime unchanged since `dd60fad8`.
- Existing worker/owner applicability, protected route, API session and backend authority, query date/basis and Shared Core CSV contract retained. No tax math reimplementation, mutation, provider, new runtime package, remote gate, or production change.

## Rendered issue and changes

1. Direct worksheet presented under Invoices and New invoice; four unrelated list reads could block it completely. A true list 503 showed `Your invoices didn't load` with the worksheet tab already selected. Now direct worksheet uses dedicated heading and read-only action, without issuing invoice, expense, customer or item reads. The existing invoice actions and invoice deep links keep their behavior on their own views.
2. Show a reporting-period form separately from its estimate. Native HTML date editors follow the browser's formatting; the form now explicitly repeats the chosen period using Australian-format month names before calculate. The estimate repeats exact returned period and basis, not a stale selection. Matched Chromium uses Australian English across before and after; outgoing dates remain canonical ISO with no conversion.
3. Same-scope service 503 uses human text and a single `Try calculation again` button (one worksheet GET, same values); no internal error text. Invalid dates focus the field and make no request. 400 explains the date/basis constraint; 403 does not offer a blind loop, including after dates change. Fresh calculations clear old results; late responses after editing or leaving the worksheet cannot surface as newer facts. Response period/basis and finite amounts are checked before any result/download.
4. Kept the starting-point limitation, excluded older records, receipt counts, backend advisories and the exact estimated GST display. CSV uses the same canonical Shared Core helper and draft filename. Nothing is lodged; no authority or business rules changed.

## Applied design guidance

Impeccable Operate critique and Phase 4 no-dead-end: primary action belongs to the exact activity and recovery repeats only its read. Design System + UI Styling: canonical PageHeader/SectionCard and current semantic tokens, visible hierarchy, keyboard/44px controls and tabular financial figures. UI UX Pro Max: real named month for date clarity across native date inputs, explicit ready/failure states and focus for invalid fields. Senior Package Testing: matched same fixture, viewport, locale, mode and exact source, production Vite and actual Chromium, source byte/contract regression.

## Exact evidence and boundaries

- Viewport PNGs are unedited actual Chromium. Ready and estimate pairs at 390×960 dark and 1440×960 light match role, data, locale, width and state.

| Actual snapshot state | Before | After |
| --- | --- | --- |
| 390 dark, ready | [Original](before-390-01-ready.png) | [Scoped form](after-390-01-ready.png) |
| 390 dark, estimate | [Original](before-390-02-estimate.png) | [Estimate](after-390-02-estimate.png) |
| 1440 light, ready | [Original](before-1440-01-ready.png) | [Scoped form](after-1440-01-ready.png) |
| 1440 light, estimate | [Original](before-1440-02-estimate.png) | [Estimate](after-1440-02-estimate.png) |
| 390 light, unrelated list fails | [Worksheet blocked](before-390-related-list-outage.png) | [Worksheet ready](after-390-related-list-outage.png) |
| 390 light, worksheet read fails | [Generic status](before-390-same-service-outage.png) | [Direct recovery](after-390-same-service-outage.png) |

- Related-list outage before/after (390×960, light) uses identical fixtures; original blocks on list 503, revised worksheet deliberately does not make that irrelevant request. Worksheet service 503 before/after (390×960, light) uses valid related lists and the identical worksheet 503; do not conflate the two outage cases.
- Fixture denies any finance write and nonloopback traffic. Exact local Vite production build, full Web TypeScript, 24 Node finance/CSV/reminder tests. Scoped Chromium checks of worksheet date/basis, service failure, current-window output, stale response, mismatch/403 and draft CSV. Six final Chromium tests and six retained candidate scoped axe captures passed; the extra 390 recovery-state capture also produced no scoped violations. [Verification](verification.txt) records the exact checks, not claims inferred from screenshots.
- This is synthetic local Vite verification, not production provider behavior, all browser/date-widget variants, full WCAG conformance, installed/native testing, or combined acceptance. Other Finance workspace tools beyond adjacent byte-preservation tests were not redesigned.

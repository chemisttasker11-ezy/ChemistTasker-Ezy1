# Wave 35 | Expo received-invoice read recovery

## Problem and scope
The existing Owner invoice list showed an unavailable banner during a refresh outage but left the last loaded Sent status, Payable amount, and Review active. The matched before capture also reproduced opening revision 1 with live financial controls without a new authorized list read. This wave changes known received-list failure presentation and continuation safety. It does not create per-detail freshness checks, new backend authority, payments, provider interaction, or write retries.

## Change
- A first load failure is not an empty list. A transient failure after a successful read shows the authorized same-scope snapshot as “Last loaded invoices”, makes the total explicitly historical, and offers one read-only “Reload received invoices”. Failure does not expose raw transport strings. Neither review, PDF, nor invoice actions are offered from known stale data. A still-filtered stale snapshot offers a local Clear search, not another network read.
- Starting a received refresh hides an existing invoice review/confirmation; repeat failure cannot reactivate it. Successful re-read restores only the actions allowed for the returned revision. A cold detail deep link waits for an authorized list response; it cannot open guessed or stale details.
- HTTP 401/403 immediately replaces the list state with neutral denial and drops the former snapshot; there is no invented request-access route. Account, recognized persona, and authentication generation scope the received list, search, errors, and asynchronous completion. An old arriving read or operation response does not publish old content/errors or release a new persona's active operation. Already-sent user commands are not canceled or replayed.
- Product design-system surface, Inter/Outfit hierarchy, violet labels/actions and spacing are retained on healthy routes. Stale cards intentionally remove status/action styling to signal “not current”; the direct read is the conspicuous control. Applied repo design-system, Impeccable state hierarchy, UI Styling, Expo data-fetching and Vercel React Native guidance; Web Wave 21 informed fail-closed recovery, not role policy.

## Matched, rendered browser evidence
Actual product route modules, React Native Web + Paper; local synthetic API and Expo adapters; light only, each at 320×900 and 390×900. PNG paths are relative to this package. Initial outage, healthy Sent revision 1, true empty, stale refresh/second failure, recovered Paid revision 2, failed and recovered invoice-number deep link, permission denial, old confirmation controls retired, local search clearing, same-account session rotation, account switch, and Admin/Organization received and Pharmacist issued healthy controls are evidenced with read/action logs. The key visible before/after pair is `before/failed-refresh-{320,390}.png` and `after/failed-refresh-{320,390}.png`; `before/stale-review-{320,390}.png` records the old unsafe offer. `after/stale-filter-{320,390}.png` documents the truthful local recovery, and `after/recovered-{320,390}.png` restores the branded Paid card. Paid detail retains the allowed PDF and request-revision controls, without offering a second approval/payment mark. Successful and regular control images are either pixel-identical or differ by ≤2 per RGB channel where browser rasterization varied; failed refresh with an existing form deliberately differs. See `image-parity.txt`.

I visually inspected the before/after 320px failed refresh and healthy matches, cropped-screen candidate stale-filter at 320px, and 390px Paid recovery. Distinct read-only recovery and historical labeling are visible before the first card without scroll. Independent reviewer gave scoped RNW GO, with a further pass needed for visible auth-transition status, no unused search field during access denial, and natural keyboard/focus continuity during Reload. Keyboard activation was exercised, not the full Tab/return-focus path. The older accessibility caveats are not an installed native acceptance claim.

Both widths logged no unexpected external requests, synthetic writes, page errors, or horizontal overflow. Each candidate width ran scoped axe on cold failure, known stale, and access denial; all six scans found no violations. See exact `before/checks-*.json` and `after/checks-*.json`. Synthetic operation-settlement regression tests exercise local mocks, not an API/payment.

## Regression and rerun
From the test-inclusive source:
```
node --test frontend_mobile/roles/shared/invoices/{financeScopeIsolation,receivedInvoicePolicy}.test.mjs frontend_mobile/scripts/{finance-workspace-states,finance-revision-history,horizontal-tab-consumers,m4-finance,auth-startup,gm01-auth-clients,invoice-pdf-auth}.test.cjs
node --test --test-name-pattern='finance PDF' frontend_mobile/scripts/receipt-session-race.test.cjs
```
110/110 focused contracts and 2/2 extra finance PDF races passed. Whole extra mixed receipt/chat harness is 6/8 on both baseline and candidate: both same older unrelated chat tests stop before assertions. Isolated Expo TypeScript (extends the repo config, no emit, includes touched finance/auth TypeScript) exited 0.

For visuals, extract `fixture.tar.gz` into an isolated directory and run the fixture with populated product dependencies, Chromium and matching local axe-core. The actual captured source and final tests are listed in `source.txt`:
```
CT_BASELINE=1 CT_PRODUCT=/path/to/baseline CT_EVIDENCE=/absolute/output/before bash ./run.sh
CT_PRODUCT=/path/to/candidate CT_EVIDENCE=/absolute/output/after CT_AXE=/absolute/axe-core/axe.min.js bash ./run.sh
```
Use `CT_PORT` if default 42046 is unavailable. Neither this local setup nor the captures establish installed iOS/Android, VoiceOver/TalkBack, dark mode, platform PDF handoff, real payment/provider operation, or complete coverage of other finance paths. No final or hosted acceptance was initiated.

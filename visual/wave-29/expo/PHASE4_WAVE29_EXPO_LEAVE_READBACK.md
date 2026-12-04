# Phase 4 Wave 29 | Expo leave status survives a partial outage

**Route:** Expo `/my-leave`, signed-in synthetic pharmacist with an accepted pharmacy membership.  
**Sources:** [source pins](source.txt). Expo runtime candidate `7058cb31`, final lane with test-only follow-up `9aceae6a`, baseline `f49cc2c9`.

The old screen treated two independent reads as a single result. When the balance read failed despite a successful requests read, it gave the worker a misleading “No leave requests” message and hid an actual pending and approved request. In the reciprocal outage it also hid a successful balance read.

Each read now settles independently within the same account and load-generation fence. Successful sections keep the returned facts; failed or malformed sections are unknown, not a new empty result, zero entitlement, or last-known balance. The existing read-only **Try again** checks both sections and hides the duplicate retry while the reads are pending. Existing status, card, date, roster, balance-history, pay treatment, permissions, cancel and submit behavior are unchanged. Account switch and generation fencing still discard late old-account data. No writes exercised in the visual probe.

| Exact RNW states | 320px matches | 390px matches |
|---|---|---|
| Balance lookup fails; actual pending and approved requests survive | [Before](before/partial-balances-320.png) / [After](after/partial-balances-320.png) / [After, balance section](after/partial-balances-section-320.png) | [Before](before/partial-balances-390.png) / [After](after/partial-balances-390.png) / [After, balance section](after/partial-balances-section-390.png) |
| Requests lookup fails; no false empty, actual balance survives | [Before](before/partial-requests-320.png) / [After](after/partial-requests-320.png) / [After, balance facts](after/partial-requests-balance-section-320.png) | [Before](before/partial-requests-390.png) / [After](after/partial-requests-390.png) / [After, balance facts](after/partial-requests-balance-section-390.png) |
| Healthy | [Before](before/healthy-320.png) / [After](after/healthy-320.png) | [Before](before/healthy-390.png) / [After](after/healthy-390.png) |
| Confirmed empty | [Before](before/empty-320.png) / [After](after/empty-320.png) | [Before](before/empty-390.png) / [After](after/empty-390.png) |

Six matched scenarios per width on both baseline and candidate, including keyboard Enter recovery from both outages. Healthy, confirmed-empty, and both recovered pairs are [byte-identical at both widths](image-parity.txt). The [320](after/checks-320.json) and [390](after/checks-390.json) candidate receipts show four scoped WCAG-tagged axe scans with zero violations, no overflow, no writes, no external requests, and no browser errors. All screenshots show the same existing page and components, not mock design images.

Focused worker and adjacent [mounted assertions](adjacent.log): 10 passing (overlapping with [full leave-balance suite](leave-balance-suite.log), 30 passing). The full baseline harness had undeclared presentation deps before invoking the 11 Web manager cases. A test-only follow-up reuses the actual Web header and time formatter and instruments the exact post-refresh focus target; no Web product change or weaker assertions. [Isolated Expo TypeScript](typecheck.txt) passed.

**Replay:** extract [fixture](fixture.tar.gz); set `CT_PRODUCT` to a local candidate checkout with frontend dependencies, `CT_EVIDENCE` to a fresh output directory, `CT_CHROMIUM` to Chromium if not the runner's default and `CT_AXE` to the local axe script for candidate scans; run `bash fixture/replay.sh`. For exact baseline set `CT_LEAVE_BASELINE=1` and use a separate output directory. The fixture stubs network, auth and native-specific adapters and never reaches a provider. Native install, real records, screen readers, and full route acceptance remain unverified.

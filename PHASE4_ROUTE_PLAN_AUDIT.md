# Phase 4 plan and route evidence audit

The published plan tracks J01–J15 across product areas. **546 is the inventory of platform × route patterns**, not a count of unique screen designs, planned UI changes, complete journeys or signed-off screens. A same-method recount on phase4 source a2cffa4825e593a58ecba34ada8a28a47015fa79 still found 546. Current follow-ups affect existing screen files; they do not add routes.

| Surface | Pattern count |
| --- | ---: |
| Expo | 304 |
| Authenticated Web/Vite (including its public entry routes) | 193 |
| Public site/Next (including its scoped routes) | 48 |
| Standalone kiosk | 1 |

The total includes 134 wrappers and 13 explicit redirects. For prioritising visual design, the old conservative register groups non-redirect entries into 397 template candidates. That is a grouping heuristic, not a signed-off screen census. Four sampled Django OTP admin paths are tracked alongside the client inventory, not in this total. The later case-history export proof is also tracked separately from the 546. A prior J14 figure of 22 denotes synthetic checks, not 22 paths. No count of 568 routes was found in these published documents. A different scope should be reconciled to its actual file, source revision and inclusion rules before calling it a difference.

## One index with separate levels of evidence

- [Complete route inventory joined to scoped evidence](PHASE4_SCREEN_AND_STATE_COVERAGE.csv): all 546 distinct keys, role, journey, alias, declared source, baseline/test-tier reference and careful disposition.
- [Exact route/state evidence rows](PHASE4_EXACT_ROUTE_EVIDENCE_INDEX.csv): actual matched proof by platform, concrete entry, synthetic role, state and evidence type. Proven aliases or roles are not propagated automatically.
- [Scoped programme closure matrix](PHASE4_CLOSURE_MATRIX.md): all J01–J15, completed slices and material states still to prove, including work that is documented as a component or named flow but cannot yet safely be tied to the exact URL.
- [Reproducible join receipt](qa/route-audit/index-receipt.json): the original census linked 27 exact route keys (20 Chromium, 7 mounted); the selected later path records linked 20 keys, 17 of them new to that baseline. **At least 44 distinct route keys have some directly linked scoped evidence in this index, not 44 completed.** The 29 later state rows are not distinct screens or a divisor. A row without an exact link here is not a claim that no work or tests exist; the older Wave 09 Expo account component and multiple named-screen records still need an exact-path check. The published screen counts are not a meaningful completion percentage.

What remains: tie the remaining wave receipts to exact route, role and state; run additional uncovered or meaningfully distinct roles and states rather than repeating aliases; record real installed Android/iOS and signed Windows runs separately; reconcile the independently accepted Phase 3 source before any final exact-candidate acceptance. Keep the public Next boards and Talent/Job boards' visual design intact. Neither an accepted screenshot nor a fixture test automatically closes a full journey. Re-run the join when an exact link is added and preserve source pins and evidence mode.


# Phase 4 Windows visual review, 11 December 2026

- Failing comparison evidence: [run 48704558473](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48704558473), exact candidate `6c3eeb03bb839191ef9fd6ea36b90d570197714c`. Ten captures passed; fourteen failed.
- Replacement evidence: [run 48708840498](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48708840498), source `90afad8ef98f7b4e9c14a2f5a2439b684edae723`, tree `98633c9e758d394feeb630e7d7536f28834de7e1` (Windows, built-in Playwright fixtures, no live data). See archive manifest for the immutable artifact ID and checksum.
- The source changed only screenshot readiness/evidence capture. The screenshots are not approved merely because they were captured. Before/after comparisons used the explicit fixture, theme and width, with the previous reviewed effective references.

| Fixtures (light and dark) | Review decision |
| --- | --- |
| Desktop Chat, Invoice Review, Pharmacy Overview and Pharmacy Settings (8) | Keep sentence case in the sidebar. Examples: “Publish availability”, “Manage memberships”, “Post shift”, and “Workforce & payroll”. Navigation destinations, main content and affordances are unchanged. |
| Desktop worker invoice list (2) | Keep the 44 px status tab targets rather than going back to the older 40 px tabs. Keep the resulting +2.5 px date/filter shift and the sentence-case “Manage invoices” title, and verify both date inputs at their measured coordinates. |
| Mobile and desktop Shift Centre Community empty results (4) | Keep irrelevant sort controls off an empty list and leave the recovery actions available. On desktop, the absence of role facets removes the empty “Job Role” heading, but search, date filters and both recovery actions remain. The desktop banner is “Community shifts” in sentence case. The look and control placement are checked in both themes. |

Independent pixel matching found no changed pixels in the ten unaffected fixtures; those original references remain in effect. No broad pixel allowance, ignored area, updated-screenshot flag or new mask is used to accept these changes. The comparison still checks all non-native-date-text pixels and exact date input geometry; the same bounded native date glyph handling is retained. The candidate-only capture continues to require a complete 24-case inventory and two fully visible desktop Shift Centre date-field detail shots in each theme. These are Windows browser comparisons, not native installed-device acceptance.

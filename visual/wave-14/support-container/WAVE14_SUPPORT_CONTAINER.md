# Wave 14 Support: tablet queue reflow

Candidate 219328b25309512c65b597afe97694e08edb2439, isolated tree 2692c17c8e8566f9388b89074e2b1d9c49ddd449. Before 994e01f196d44cb09dcbd01b4b97ff3e6e4fcf1f. This follow-up changes only local responsive CSS in the existing Support templates. Phase 3, server rules, internal and provider routes, amount/deadline semantics, scopes and audit/runtime paths are untouched.

At the actual 768px stress viewport, Django's open sidebar left the payment queue only 429px. The old 767px viewport rule held a five-column table in that space: known dates and the timezone broke across four lines, numbers split at the decimal, and some words wrapped from the middle. No horizontal clipping was measured, but the queue was not clear enough to approve.

The existing single semantic table now chooses its narrow presentation by the content width available after sidebar and admin spacing. At ≤38rem (608px at the default 16px root size), labeled rows reflow. At wider widths it stays a desktop table. Older CSS engines that do not support the inline-size container get the same narrow stylesheet through a conservative ≤960px viewport fallback; no obsolete browser certification is claimed. Both modes share one source of reflow rules.

## Verification boundary

Real authorized/denied HTML is captured from exact Django OTP routes with synthetic data and disposable migrated SQLite. Browser replays use real Django admin assets and local GET/HEAD only. Never activate or submit the decision form. No provider, money, real staff, or logged-in production data. Scoped accessibility checks do not claim full admin or assistive-technology acceptance.

## Results

- Same matched actual Django fixture, same 768px viewport: with the sidebar open, cards appear in the same 429px available width and the first full Brisbane deadline and decimal amount each occupy one line (measured by text ranges and visually inspected in both themes). Toggle the actual Django navigation button to close the sidebar and the table returns; reopen to restore the cards. No extra marketing patterns, JS implementation, endpoints or duplicate representation.
- Chromium 36 read-only browser scenarios passed: queue, detail, view-only and 403 at 320, 360, 390 dark, 430, 768 light + dark, 1024, 1440 and 1600. Each eligible review still has a 44px keyboard-visible decision button, entering a queue link via Tab/Enter opens the exact record's GET, view-only lacks a decision button, full dates do not clip and status remains truthful. 27 scoped axe checks had no findings; whole admin/accessibility or other-browser sign-off is not claimed.
- With the sidebar open, 430/768 properly show labeled rows. 1024 (685px available), 1440 (1061px) and 1600 (bounded 1152px) keep the semantic table. The 1024 desktop time zone can wrap at the word boundary, and amounts never split across the decimal in the inspected rows. At 768 with the sidebar open, the table/parent measured 429/429 client/scroll: no horizontal clipping.
- Exact captured candidate Django TestCase passed 3/3: genuine synthetic GET-render fixture, read-only/semantic/history/no-action assertions, and existing queue navigation/role/privacy checks. No write, refund, or provider activity was executed. The CSS fallback is implemented, not certified by an older browser run.

Independent visual reviewer re-opened exact 219328b2 expanded and collapsed 768 light/dark, 430 stacked, 1024 table and 768 detail. Scoped GO: expanded dates/time/AEST and full decimal are easily scanned. In collapsed desktop presentation the currency symbol can wrap separately for the longest amount, but the numeric value remains intact. No material hold.

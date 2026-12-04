# A+B continuation checkpoint 02 — 30 November 2026

## Acceptance and source

This is an implementation continuation of draft PR #280, preserving baseline `30facc8bf663f983959ac373a7c3810d45ff3473` and the first continuation publication `87051872d40fbd679bd4ec578ada257ab13d02e4`. The cumulative local source is `32b7d80e` before this evidence-only checkpoint. A+B acceptance remains incomplete. Package C remains on HOLD. No main merge, deployment, production migration or real provider transaction was performed.

## Newly integrated work

- Ordinary marketplace listings publish immediately under the approved owner decision; safe image derivatives display immediately. Price changes remain versioned and are refused after a deal is accepted. Receiving pharmacy managers have scoped transfer authorization, dispatch/receipt history and concurrent buyer/transfer exclusion.
- Rating receipts now have Vite and Expo views. Native push and cold-start navigation resolves the notification against the current account before using a finite destination, and rejects stale account/session continuations.
- Accepted booking terms have versioned PDF snapshots and durable email delivery. Current party authority and anonymous pharmacy restrictions are checked at read and delivery time. An uncertain SMTP result is retained for review rather than automatically sent again.
- Managers can withdraw pending/unpaid offers with a required reason. Exact retries are idempotent; changed reasons conflict; confirmed bookings remain protected. Checkout release runs after commit and preserves uncertain provider holds and late-payment compensation. A fresh actor check after the booking lock closes a deactivation race found during Light Review.
- Communication calendars now use current server-derived scope. Booked outside workers see only their confirmed working days; birthdays/member directories stay private. Roster managers get a daily overview of staffing, leave and cover. Calendar managers get retained, paginated action history, including deletions. Vite/Expo screens reject stale responses across accounts, scopes and permission refreshes. A PostgreSQL negative control proves the post-lock permission recheck prevents the revoked-manager race.
- The cumulative browser recovery preserves unsaved pharmacy edits, exercises the explicit leave staffing decision, routes account changes through a full document replacement, and rejects malformed legal-acceptance status rather than assuming acceptance.

The row-specific closeout documents contain implementation and review detail. Original owner-answer trace classifications remain historical; these additions do not convert trace coverage into a completion percentage.

## Verification and exact boundaries

| Evidence | Result and source boundary |
| --- | --- |
| Second cumulative PostgreSQL cohort | 174 passed, zero skips, source `4067b6e2` |
| Third cumulative PostgreSQL cohort | 245 passed, zero skips, source `8d922be9`; marketplace, calendar, agreements, private drafts, withdrawals, rating navigation and startup tasks |
| Shared core, complete suite | 703 passed in 92 files, with the explicit export registry correction; two-worker execution avoids competition with concurrent full TypeScript checks |
| Cumulative native components | 22 passed; calendar operations/request budget, received ratings and marketplace transfers |
| Cumulative types | Full Vite application, Next and Expo TypeScript passed |
| Architecture | Strict direct-cycle and baseline checks passed: 116 module edges, 60 delayed edges, zero direct mutual pairs. Boundary audit passed. Exact generated runtime ledger records 37 existing combined cyclic edges. |
| Calendar backend lane | 98 PostgreSQL tests passed, comprising 55 calendar and 43 required holiday/pricing guards; separate immutable source `ca72ec2b` |
| Calendar UI lane | Six actual built-browser journeys, 12 native/component/scope/budget checks, full types/build; source `caccc6a4` |
| Full repaired browser suite | 210 passed, 30 skipped, zero failed on `86cd50e0c4ab8a01245ad81cecacdeb68465daff`; this predates the later calendar and other integration slices |
| Hosted Windows appearance | Strict appearance job `141546534640` passed on published `87051872`; reviewed four chat references and the remaining strict checks were retained |

Overlapping results are not summed. A broad backend test count from a previous session is not represented as a new run. Full final-candidate integrated acceptance remains outstanding.

## Failed runs retained and corrected

The original cumulative local browser run produced 202 passed, seven failed and 30 skipped. Six failed journeys matched the published CI symptoms; the seventh was an admin query timing observation that subsequently passed five unchanged focused repeats and the repaired full suite. Raw before/after logs and skip explanations are committed in `evidence/full-browser-recovery-20261130`.

Hosted shared-core job `141546535234` found the new received-ratings export absent from the ownership manifest. Cumulative testing also found that the alert-detail operation was missing from the explicit additions in the export assertion. Both registrations now name their owning domains; exact facade identities and strict export equality remain enforced. A subsequent local complete run timed out in the existing TypeScript-program test while several full compiler jobs were running concurrently. No assertion or timeout was relaxed; the complete suite passed with `--maxWorkers=2`.

Hosted architecture job `141546535347` passed the cycle policy but rejected a stale generated dependency ledger. The ledger was regenerated from the reviewed source, retaining its exact source-equality check and the strict cycle/baseline gates. This records a reduction from 117 to 116 module edges, source line changes and the new calendar projection sources on an existing workforce-to-shifts edge. It does not approve a new cycle.

The earlier hosted runtime-audit failure was a PyPI TLS timeout after dependency installation and vulnerability checks had succeeded. Only its failed job was rerun; the workflow then passed. PostgreSQL triage and the shared workflow's PostgreSQL-concurrency job also passed on `87051872`. The shared backend job was still running at the latest retrieval; the workflow contains the now-investigated shared-export and ledger failures above, so no all-green hosted claim is made.

Portable raw outputs, hosted failure logs, hashes and source boundaries are in `evidence/continuation-02-20261130/manifest.json`.

## Active continuation

Parallel work continues on session-bound clock-out notes and attendance variance display, audited rostered-time recovery for missing sessions, pharmacy-specific unavailable windows, team cover consent/visibility, and ordinary-marketplace catalogue proposals and notification producers/routing. These active lanes are not included in this checkpoint's cumulative verification claims. Remaining owner-answer criteria, commercial decisions and actual provider/installed-device acceptance remain explicitly open. Light Senior Review continues during implementation; Full Senior Package Testing is reserved for the final integrated candidate.

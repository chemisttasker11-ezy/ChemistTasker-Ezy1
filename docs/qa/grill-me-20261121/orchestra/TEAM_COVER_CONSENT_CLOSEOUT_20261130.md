# Team cover consent and visibility — continuation closeout

Baseline: `040b466231cae8d44e4aec479150c173822a5fc7`, draft PR #280. Owner sources: row 329 / GM-23-28, GM-07-Q07, carried R04A/B/C and revised R06 in the owner ledger and final revised plan. This slice continues the existing WorkerShiftRequest and RosterCoverVacancy implementation.

## Delivered behavior

- A new linked worker request remains private to its requester and managers unless the pharmacy's existing auto-publication setting permits team publication. The setting applies when new requests are created; changing it does not publish historical private requests. A manager can explicitly share a request or invite a named eligible internal colleague.
- Active accepted full-time, part-time and casual colleagues see only this pharmacy's shared/invited requests. Request reasons and other colleagues' staff terms are not disclosed. A named direct swap accepts only its original audit-bound target. Favourites, locums, contacts and foreign teams gain no internal cover authority.
- A replacement reviews the current pharmacy, occurrence, timezone and their own staff terms, then explicitly accepts. The persisted snapshot/fingerprint binds the request, assignment, target, pharmacy, date/time and own settlement/pay schedule. Declining is available without accepting a pay preview. Repeated identical invitation/response writes reuse their durable records and alert keys.
- Both existing manager swap and replacement APIs require current target consent. Approval rechecks actor and membership after canonical roster locks, eligibility, booking protection, occurrence and accepted terms. Changed pay or occurrence requires explicit review again. The actual replacement snapshot must still equal the accepted snapshot inside the final transaction.
- Approval calls the existing R06 same-slot vacancy fill. The original worker, assignment, pay/attendance history, Shift and Slot remain; a distinct current assignment contains the replacement's own terms. Published work must first be unpublished and then republished through existing roster tools. Outside offers/payment retain their existing workflow. Ordinary internal roster assignments acquire no new acceptance requirement.
- Shared-core contracts, real Vite and Expo controls, worker roster entry, manager roster entry and finite notification destinations are implemented. Manager approval has a review/confirm step and is offered only for current accepted consent. Failed/revoked requests, offline attempts, rapid taps, stale account/pharmacy callbacks and delayed previews are handled without replaying another scope's action.
- Catalogue events `roster_cover_invited` and `roster_cover_responded` use the existing booking-alert port and notification engine. Stable keys and the existing roster preference category govern delivery. A composition-bound policy rechecks current request, response, recipient and membership before delayed email. Notices carry no private reason or pay text. `/dashboard/team-cover?pharmacy_id=N` and native `/team-cover?pharmacy_id=N` preserve explicit pharmacy scope and reauthorize through the private API.

## Verification and Light Senior Review

| Check | Evidence under orchestration evidence directory | Result |
| --- | --- | --- |
| PostgreSQL existing roster, R06 vacancy, assignment protection, new cover, required holiday/award/pricing guards | `workforce-team-cover-03.log` | 98 passed; opening/closing source unchanged |
| Complete new cover contract, including both actual PostgreSQL races | `workforce-team-cover-04.log` | 14 passed; opening/closing source unchanged |
| Migration drift | `workforce-team-cover-migrations-01.log` | No changes detected; source unchanged |
| Shared transport and actual Vite/Expo controls | `workforce-team-cover-clients-01.log` | 12 passed |
| Native notification routing, existing shift destinations and roster hydration controls | `workforce-team-cover-parent-routing-01.log` | 30 passed |
| Shared-core build and Vite/Expo TypeScript | `workforce-team-cover-shared-03.log`, `workforce-team-cover-web-03.log`, `workforce-team-cover-mobile-03.log` | All passed |
| Canonical holiday source reconciliation | `workforce-team-cover-holidays-01.log` | Passed; existing unannounced dates/regions remain explicit |

PostgreSQL race tests establish one current assignment when two accepted colleagues compete, and force the opposing request/worker lock interleaving between withdrawal and approval. The response transaction refuses worker contention; manager approval completes without deadlock or a contradictory declined consent. SQLite is not used as lock evidence.

Negative tests cover owner/requester impersonation of the target, foreign managers, outsider/favourite eligibility, private reasons and rates, revoked membership or actor, edited occurrence, overlapping work, changed pay, no-consent approval and delayed email after loss of team access. Existing booked/payment-pending protections retain their cancellation guidance before consent checks. Positive protection fixtures now explicitly invite and accept; they additionally assert retained original identity under revised R06. No test baseline, permission rule, award data or rate fingerprint was relaxed.

Earlier exploratory runs found a faulty same-slot overlap fixture and an incompatible reused test database; the corrected final runs use a dedicated PostgreSQL lane. Another run identified the old approval-positive fixture's missing target consent and guard-message ordering; the source and fixture now preserve the stronger required contracts. The final evidence above supersedes those failed explorations.

## Scope of this closeout

No push, merge, deployment, live database migration, live notification/provider dispatch or feature-flag activation was performed by this lane. Full integrated A+B acceptance, rendered browser/device review and real notification-provider acceptance remain with final package review. This is the source and focused verification for the two named cover obligations, not a claim that every milestone or owner-answer row is complete.

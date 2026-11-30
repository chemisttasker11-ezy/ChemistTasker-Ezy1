# Retained post lifecycle and application withdrawal — 30 November 2026

Owner rows 073/075/100 distinguish withdrawing an unconfirmed post, reopening that same post and a worker withdrawing an application. These are separate from the already completed per-offer withdrawal workflow.

## Behavior

- Current authorized pharmacy managers review a versioned post state and submit an exact request UUID. Withdrawal retains the Shift and slots, records an audit transition and closes pending interest/offers/counteroffers atomically. Confirmed assignments and roster-linked work refuse this action.
- Reopening retains the original post identity and dates. It requires future, published, currently permitted work. Earlier applications and offers remain closed: workers must make a new decision.
- Whole-post checkout ownership includes attempts whose historical offer no longer exists. Paid, prepared, unknown or otherwise unresolved payment ownership prevents withdrawal. The existing narrower per-offer cleanup semantics are unchanged; no provider request or money adjustment is made.
- Public discovery, shared-token reads, new application paths, sitemap and escalation exclude withdrawn posts. Managers can still locate withdrawn posts and edit future dates before reopening. Ordinary HTTP DELETE requires the explicit review/withdraw workflow and cannot erase this history.
- A worker can withdraw only their own application. The manager receives a current-authority receipt; the post, existing offer and any confirmed booking are not cancelled by that application action.
- Three optional offer-category receipts use the existing app/email/push catalogue. Delayed delivery and inbox reads recheck exact source, current recipient, current post revision and, for reopening, current worker audience and open published work. Organization administrative membership alone does not establish worker-community eligibility. Preferences are respected.

## Validation

Source base `bfbcacc411938527002d065849cab524a158a1f6`, final implementation delta SHA256 `91ad694c8c6e1eb05eac9559e1cf1397183d9e9098af868a3b3c4a9573d8ee23`:

- `post-lifecycle-pg-03.log`: **203 PostgreSQL tests passed**, zero skips, source unchanged, 81.831 seconds. Includes actual concurrent withdrawal/confirmation, duplicate UUID, current authority after row-lock waits, application replay, existing offer/checkout protections and exact serializer contracts.
- `post-lifecycle-date-gates.log`: **47 tests passed**, zero skips, unchanged source. Canonical holiday, pricing, work-base and foundation startup/dependency guards remain intact.
- `post-lifecycle-drift.log`: migration drift check passed. `post-lifecycle-holidays.log`: offline source reconciliation passed. `post-lifecycle-architecture.log`: strict module/cycle checks passed; exact ledger remains zero direct and 36 combined cyclic edges.
- The earlier 33-test cohort passed. The second command ran 203 actual tests successfully but also named a nonexistent extra module; that command is a failed diagnostic, not acceptance. The corrected third command above is the acceptance evidence.
- Independent backend review found four edge cases (community scope, unpublished queued notices, malformed bodies, historic checkout ownership). All were corrected with positive/negative regressions and reread by the reviewer.

Migration `client_profile.0108_shift_post_lifecycle` branches from 0106. Integration must join it with the independently implemented 0107 requirement revision migration (and subsequent note migration) using a normal merge migration. Do not rewrite released migrations. Client integration and final cumulative hosted acceptance are separate gates.

No confirmed-work cancellation, new refund policy, production data operation or deployment is included. Package C remains on hold.

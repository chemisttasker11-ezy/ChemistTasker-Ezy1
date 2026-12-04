# v033 independent normal-priority backend composition review

U 1c0b04e6acc1163f9decfe85fca8f1ddc6b76786; backend 63811eb2f31f111ad993082bd16c20d0030b30e9; L 09b091def80a212ccd3bda21c4d515ec5d200489; R 81b59bcc300e472203e359b3f5424f437741d1fb; B 59685a8dc36acbcc31b11e03dbc820966ae92274. The 18 normal-priority backend new-composed entries in hunk-review-queue-v024.csv were compared with L/R and business call sites. This is scoped source review, not remote or full runtime acceptance.

| Path under backend/ | Actual behavior disposition |
|---|---|
| composition/foundation_services.py | Preserve R provider/auth handlers; U adds one current-authority and one content adapter for member widening. Public availability stays a separate email-only receipt. |
| core/settings.py | Keep L account deletion (300s), file erasure (15m), R widening (300s notification queue), Gov ID retries/talent/default-off refunds. Users autodiscovery imports lifecycle task; onboarding delegates file cleanup. R fixture-scoped synthetic OTP rules prevail. Delayed unsupported L HTTP push retry deliberately omitted. |
| core/test_task_contracts.py | Keeps R schedule/task assertions and L account-deletion and erasure intervals/current loaded registry checks. Not live beat proof. |
| shifts/agreements.py | R canonical writer and current document delivery retained; old frozen cancellation policy remains readable, no raw dual proof or extra mutable writer. Modern PDF not claimed proof of an actual manager signature. |
| shifts/announcements.py | R origin-site and withdrawal/hidden fences plus current dated availability; selected member recipients through one durable receipt and separate public opt-in; cap only candidate matching, not full mandatory work check. |
| shifts/escalation.py | R allowed-tier, locked quota retained; member callback for actual widening and explicit choices only; cancellation repost disables both generic paths. |
| shifts/finalize.py | Under existing locks, actual accepted dates win, then drop only now-stale reduction; no superseding worker amendment inferred. |
| shifts/models.py | R payment/consent/roster fields plus L widening JSON default dict. |
| shifts/posting.py | R role/slot/site/commercial guards preserved; L exact omitted/explicit false semantics, clear choices on site move; no extra public producer. |
| shifts/posting_drafts.py | U cadence 12/24/48h, mutually exclusive with absolute dates. Inherited gap: save/delete check authority before mutable draft lock without refreshed scope/actor at write. Mentioned to parent; targeted follow-up authorized. |
| shifts/selectors.py | Added scoped pharmacy source for current/future SQL only for closure lookup; existing callers preserve unrestricted default. Definitive seed checks all recurring/overnight work. |
| shifts/serialization/shifts.py | Explicit write choices, manager-only retrieve projection, exact accepted date rate only from frozen matching row. No authoritative checkout amount inferred. |
| shifts/test_agreements.py | Retains R confirmed-document/after-amendment evidence and adds legacy/canonical policy template checks, no token/actor disclosure. |
| shifts/test_post_lifecycle_producers.py | Actual callback capture then cross-site move rechecks original scope. |
| shifts/test_posting_drafts.py | Cadence + malformed/mixed input assertions added without dropping author, revision, tombstone and request-start revocation; no late-authority assertion in v033. |
| shifts/test_shift_actions_contract.py | R privacy warning + hard conflict at confirmation, start/expiry active checks, exact expired two-page scoped replacement for L original; scheduled base retained, no unconfirmed GST/gross/super represented as settled. |
| shifts/test_shift_posting_contract.py | L useful draft choice and current public opt-in tests added to R overnight/boundary scope. Synthetic verified-recipient fixture at v033 does not relax eligibility. |
| templates/shifts/booking_agreement.html | Canonical frozen policy displays separately from payment; older recorded policy and timestamp only on actual stored evidence; no proof strings or actor identity. |

Traced adjacent paths: posting_copy.py:19–77,84–125 and lifecycle.py:178–209 preserve same-site ordinary historical seed, read-only job/clock allowlist, and exclusion of active/hidden/dedicated/roster/unpublished/withdrawn/backfill. History extension only for list/retrieve, distinct from worker and profile actions. posting_templates.py:142–215,234–302 retains L's schema/handler split and exact author+site, parent then author locks and revision; DRF default coerces path pk to id for schema. No fresh schema gate. shifts migrations: 0008 depends on already applied common ancestor; 0009 identical both parents; 0011 and client_profile 0121 are empty joins. No migration diff from independently upgraded 40f3b7f7 to v033. This supports scope only, not production operation.

Unverified: configured task/transport, provider operations, hosted OpenAPI/runtime, installed devices and remaining unrelated source inventory. No product edits or gates in this review.

## Inherited private draft payload after account erasure (source-only privacy follow-up)

At v033, users/lifecycle.py:213–235 finalizes under the user mutex, calls the composed erasure handler and anonymizes the retained User row. composition/account_erasure.py:24–34 explicitly erases private posting templates but not private posting drafts. shifts/models.py:17–30 ties draft payload to its author with FK CASCADE, which does not run when the author row is anonymized in place. A source-wide reference search found no matching routine to clear this draft JSON on normal lifecycle erasure. Existing inaccessible rows might therefore survive normal account finalization, even though current actor checks refuse deleted users. No live account or stored draft was accessed, no real payload retention was measured, and no new erasure or retention policy has been approved or implemented. When ownership and policy are clarified, evaluate only unpublished scratch payload against separately frozen billing/booking evidence and existing holds. Do not delete issued evidence or invoke an actual erasure in a test. The defensive writer fix only fences new/retried writes; it does not change historical erasure behavior.

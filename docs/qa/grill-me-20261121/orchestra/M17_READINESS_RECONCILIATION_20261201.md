> **Current recovery continuation — 1 December 2026:** [RECOVERY_COMPLETION_20261201.md](RECOVERY_COMPLETION_20261201.md) records the recovered implementation, subsequent corrections, exact-source evidence and remaining acceptance. The six owner policies are approved in [OWNER_APPROVED_POLICIES_20261201.md](OWNER_APPROVED_POLICIES_20261201.md). Earlier status and HOLD entries below describe their historical checkpoints.

# M17 readiness reconciliation after interrupted-work recovery

Read-only source inventory: `1729199ecbba8d417c831e36b6f643292d9fd301`.
Prepared 1 December 2026. This is an inventory and acceptance plan, not a release
certificate. Later provider, delivery and native-runner changes have their own
source and test records. Historical traces remain unchanged.

## 379-answer integrity and recovery provenance

The authoritative answer source contains 379 entries and 379 unique original
IDs. The three historical traces contain 130, 130 and 119 entries. An independent
comparison of every ordinal and complete original ID found no missing, extra,
duplicated or mismatched entries. All four content hashes match the existing
coverage manifest. The machine-readable observation is in
`evidence/m17-readiness-20261201/answer-inventory-1729199.json`.

This proves inventory integrity, not that every clause is implemented or tested.
The older traces' blanket **C DEFERRED** classifications describe their historical
source. They must not be used to say that current cancellation, referee,
account-erasure or calendar integration is absent.

The original readiness commit `47eea9236e6373324268f8f8878d33bf3b64b1a1`
remains unavailable in this repository when checked with `GIT_NO_LAZY_FETCH=1`.
Its reported expanded guide, local recovery adapter and screen inventory were
not recovered by this review. This document reconstructs an inventory from
reachable current source; it does not claim recovery of that original commit or
transfer the old candidate `910db67e` rehearsal result to the new source.

## Recovered implementation is present

These are source dispositions. Exact-source test cohorts and independent review
belong to their implementation records and the final cumulative run.

| Historical missing work | Current source disposition |
| --- | --- |
| Accepted unpaid-break history | Accepted occurrence and amendment snapshots preserve break minutes; both clients disclose the frozen value. See `shifts/engagement.py`, `shifts/cancellation_policy.py` and the two `ShiftEngagementTermsDialog` implementations. |
| Urgent remaining-window recovery | Protected `CancellationReplacementOccurrence`, explicit future window/break attestation, constrained whole-checkout credit, refund locking and both clients' uncertain-action replay are integrated. Unsupported commercial allocations remain review cases. See `shifts/cancellation_replacements.py`, `billing/cancellation_eligibility.py`, shared cancellation controller and client case cards. |
| Referee integration | Canonical request identity, current recipient/lifecycle checks, signed and authenticated app journeys, reminders, erasure and real composed HTTP controls are present. See `onboarding/services/referees.py`, `referee_erasure.py` and the receiving-referee client routes. |
| Personal erasure and financial preservation | `composition/account_lifecycle.py` binds the actual domain services; `composition/account_erasure.py` preserves required financial identity and clears private profile, referee, contact, talent, finance-draft and notification data. The 30-day lifecycle service is active. |
| Current authority and permanent decisions | Reasoned authority-grant and foundation administration, current Organization PATCH authority, canonical claim response/creation and protected case history are integrated. A generic request log is no longer the only evidence for these actions. |
| Calendar logout and cancellation projection | Personal calendar services, exact-device logout revocation and exclusion of released assignments are integrated. Device permissions and native calendar behavior still require their own acceptance evidence. |
| Explorer home, public filters and session return | Recovered current-source implementations exist. Historical absence in the older trace is not a current defect. Production legacy Explorer-admin remediation remains a separate authorized operation. |

## Actual unfinished-screen inventory

The owner explicitly asked in GM25-Q05 to list unfinished screens and decide
each one. The final plan's proposed hide/remove choices were labeled **My
suggestion**; they do not supply the owner's decision. The table below reconciles
all eight named historical screens against current routing.

| Historical screen | Actual current route/source | Remaining disposition |
| --- | --- | --- |
| Generic Expo hub placeholder | `roles/shared/hub/HubScreen.tsx` renders the functional hub and uses `HubPlaceholder` only when its loaded context is absent. Normal fetch errors have a retry screen. | The fallback still says “Coming soon.” It is not evidence that the whole hub is unimplemented. Record the fallback's intended empty/error behavior before replacing or hiding it. |
| Owner Expo hub | `app/owner/hub.tsx` re-exports the real shared `HubScreen`. The old `roles/owner/hub.tsx` placeholder is not imported by the active route. | Functional route present; keep the orphan file separate from reachable product gaps. Native acceptance remains required. |
| Pharmacist Expo learning | `roles/pharmacist/learning.tsx` fetches and presents learning/news resources. | Functional source present; resource/error/accessibility and device acceptance remain. |
| Explorer shifts/learning | `app/explorer/learning.tsx` uses the public learning implementation. Explorer shifts have their separate work route. | The learning route does not become a shift feed. Do not remove the separately authorized unpaid-work journey by interpreting the old suggestion as a new policy. |
| Owner onboarding steps/review | `/setup/owner/onboarding` uses the actual multi-step `roles/owner/setup-onboarding.tsx` and `_context.tsx`: field validation, one canonical save, recoverable errors and review. Old nested onboarding layout redirects to it. | Source is implemented; complete final native persona/onboarding verification. |
| Legacy owner create shift | `roles/owner/shifts/create.tsx` redirects to `/owner/post-shift`, preserving the pharmacy parameter. | Canonical redirect exists; there is no second submission engine to finish. Retain deep-link regression coverage. |
| Web organization create | `src/pages/OrganizationCreate.tsx` remains in source, with no import in the active route registration. Organization creation is still staff-authorized server-side. | Unrouted legacy source, not an exposed self-service create flow. Record retain/remove disposition; no new public route is implied. |
| Pharmacist interests, also used by other staff | `app/pharmacist/interests.tsx` and `app/otherstaff/interests.tsx` both use `roles/pharmacist/interests.tsx`. `components/shell/useWorkerShell.ts` links each account menu to the route. | **Reachable unfinished screen:** “Coming Soon,” with no working interests action. Owner must choose its intended keep/finish/hide/remove disposition. The existing Explorer profile-interests editor is a different implemented feature. |

The standalone `InvoicesPlaceholder.tsx` has no active imports. A date label
“Not available yet” in the working subscription screen is a missing renewal date,
not an unfinished screen. Text search findings alone were not treated as route
evidence. This is a bounded source inventory, not a claim that every possible
runtime state or route was visually inspected.

## Privacy, support and retention reconciliation

`frontend_web/shared/InformationVisibility.tsx` currently provides nine audience
explanations: public boards; applications/bookings; Explorers; teams/rosters;
personal calendars; messages/reports; invoices/cancellations/support;
verification/retention; choices. Both Vite and Next privacy pages render it.
Native registration, login, welcome, Explore and the legal-agreements panel link
to the public privacy document.

The guide is present. Its final wording still needs to be reconciled with the
assembled referee, private-data erasure, financial archive and permanent support
history behavior. It currently does not specifically explain the referee
recipient/candidate audience or the retained minimal financial identity archive.
Do not mark the unavailable expanded `47eea9` wording as published. A field and
audience review against the actual serializers and final browser display remains
an internal readiness task under GM26-Q39.

The support area already has current-permission, reasoned domain actions,
immutable history and a scoped affected-account export. Canonical cancellation,
legal agreement and account lifecycle projections are bound by
`composition/support_history.py`; grant/foundation and claim decisions supply
their own domain records. Final OTP/CSRF, scope, export and operator-journey
evidence remains distinct from the presence of those services.

Government-ID copies follow immediate post-check deletion and durable retry.
Other verification documents and required financial facts have their separately
approved retention. `billing/account_retention.py` preserves only the required
financial identity reference and explicitly declines to invent a purge clock.
`users/lifecycle.py` does not fabricate that clock either. Existing permanent
shared chat history must not be erased as a substitute for private-data cleanup.
Cancellation private evidence has an independently authorized, reasoned support
redaction service in `booking_cancellation.redact_case_evidence`; permanent
decision facts survive that operation.

## Remaining internal acceptance work

1. Freeze the cumulative candidate with the actual current B ancestor, then
   complete every required hosted/local gate against that source. Superseded,
   cancelled, skipped and running jobs are not passes. Another B writer advanced
   `d6aa90` to `e888d4` during this review; the replacement runs must retain their
   actual source identity.
2. Rehearse populated migration, backup, candidate restore and baseline rollback
   on the final cumulative source. The current recovery fixture seeds encrypted
   identity, payment/reservation and invoice revisions/PDF. It does not yet seed
   the recovered C replacement mapping, referee request, foundation history,
   financial identity archive or personal-calendar state. A bounded fixture
   extension is assigned separately; this document does not claim it complete.
3. Finish the privacy audience wording/inventory and record the explicit
   unfinished-screen decisions above. No whole-application security or privacy
   closure follows from the targeted fixes alone.
4. Execute and record Full Senior Package Testing across all 18 milestones and
   all 379 answer dispositions, with Vite, Next, Expo and kiosk personas; the ten
   required UI states; accessibility/larger text; account switching, interrupted
   actions and authorization changes. Earlier component/browser cohorts retain
   their original scope and may not be summed as a new acceptance total.
5. ON-P03 provider implementation reconciliation is a separately assigned lane.
   The source's default is `scrapingbee`; the optional `desktop` route depends on
   the office and its Claude fallback. Scrapling is a distinct adapter. This
   inventory does not certify that adapter or a live provider result.

## Decisions and external evidence must remain explicit

| Category | Specific remaining issue and current behavior |
| --- | --- |
| Commercial workflow | GM16-Q06 expressly requests FT/PT upfront payment. Current posting publishes while accepted-offer checkout charges later. How upfront funds map to later workers/dates, no hire, failed publication and credits/refunds is unresolved; provider configuration alone cannot finish it. |
| Subscriber pricing | `billing/checkout_prices.py` preserves the existing subscriber fee per offer while non-subscriber public locum work uses the newer per-worker day schedule. The approved interaction is still required; do not invent a percentage. |
| Partial bundled money | Partial/multiple-day platform-payment or Pills allocation lacks an approved rule. Current cancellation services route unsupported cases to review and protect whole-checkout credit/refund coherence. |
| No-show and restrictions | The numerical automatic no-show line is not specified. The separate 48-hour reply period is not that line. `ratings/reliability.py` implements the confirmed three incidents/six-month warning while leaving the historical P10 restriction-stage mapping unresolved. |
| Retention | The seven-year financial duration is agreed; its start-clock and reviewed private-evidence retention disposition remain explicit decisions. No automatic expiry should be inferred from account deletion. |
| Launch scope discussions | Raw answers still ask for discussion/confirmation of the capability matrix, proprietor gate, region escalation, locum floor and leave balances. Current leave approval/pay classification is not an accrual/balance ledger; current locum posting rejects nonpositive values, not every value below $50. A developer “My call” does not alone settle these conversations. Record the agreed launch disposition before changing scope. |
| Physical devices | Actual Android, supported iPhone and Windows kiosk checks, including personal-calendar permission/DST/recurrence/account switching, are separate from component and simulator results. The owner offered an iPhone after code/emulator tests. |
| Designated provider/staging systems | Authorized Stripe lifecycle/refund/replay, email/SMS/push, Azure OCR/deletion, AHPRA fallback/offline and attachment-scanner proof require the configured systems and test identities. The deployed staging launch/rollback rehearsal is separate from local synthetic restore evidence. |
| Owner operations | Production secrets/configuration, dependency update responsibility, approved historical ID or Explorer-admin remediation, main merge/deploy and final release approval remain explicit operational steps. No such operation was performed by this inventory. |

The concrete remaining items above supersede blanket claims that all Package C
implementation is absent. They also prevent calling a synchronized or mergeable
PR a formally accepted release.

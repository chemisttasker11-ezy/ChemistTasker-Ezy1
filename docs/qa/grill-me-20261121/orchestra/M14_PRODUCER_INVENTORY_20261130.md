# M14 producer inventory and credential/Pills completion — 30 November 2026

## Scope and result

Owner rows 289–294 (GM22-21 through GM22-26) require a real producer inventory, every Pills notice in the app, money changes in both channels, rating notices in the app, affected worker/pharmacy credential notices, and duplicate-safe recorded delivery. This checkpoint continues the integrated project at `4fb7550a`; it does not introduce a cancellation, payment, or verification policy.

This slice supplies `pill_balance_changed` for every newly persisted `PillLedgerEntry` and `credential_problem` for the existing explicit adverse/lapsed AHPRA state transitions. Both use the existing `AlertEvent` / `Notification` machinery. Money-producer completion is owned by the separate billing/invoicing lanes; the five agreed money kinds already have finite client destinations in this slice.

## Producer → catalogue / deliberate legacy adapter matrix

`App` means a durable private record, with disposable WebSocket/push delivery subject to push preferences. `Email` means the current account address is checked at dispatch. Optional categories retain independently configurable app/email preferences. A listed legacy adapter is not being claimed to have the same event-key/SMTP guarantees as the catalogue.

| Business event | Actual producer / adapter | Catalogue or durable identity | Channels and scope |
| --- | --- | --- | --- |
| Offers withdrawn / declined / expired | `shifts/offer_withdrawals.py`, `shifts/offers.py`, `shifts/payment_deadlines.py`, `shifts/events.py` | Offer reference/status-specific keys; withdrawal current resolver | Optional offers app/email; existing recipient rules |
| Accepted offer awaiting payment | Shift acceptance → `publish_booking_alert` | `acceptance_awaiting_payment` | Mandatory money app/email |
| Confirmed outside booking / displacement / unsuccessful application | Shift finalization → booking event receiver | `booking_confirmed`, `competing_offer_displaced`, `application_not_selected` | Mandatory confirmation or optional offer channels; public identity follows booking rules |
| Proposed/declined/confirmed amendments and reduced dates | Canonical shift amendment/reduced-date actions | Corresponding amendment/reduced-date kinds | Confirmation mandatory; proposed response notices optional |
| Existing AHPRA cancellation confirmation | `shifts/cancellation.py` | Assignment-specific `suspension_cancellation_confirmed` | Existing confirmation app/email; this slice does not change cancellation policy |
| Outside booking reminders | `shifts/reminders.py` periodic producer | Frozen occurrence/window reminder keys | Optional reminders, 24h/2h; own-team roster exclusion retained |
| Unfilled shift reminders | `shifts/unfilled_reminders.py` | Current source/deadline key and guarded content | Optional reminders; current vacancy/authority checks |
| Published / republished roster | `workforce/roster/publication.py` | Period/publication revision key | Optional roster app/email; draft edits are separate |
| Worker cover invitation / response | `workforce/roster/team_cover.py` | Request/transition key | Optional roster channels with current private scope |
| Talent renewal / undated availability confirmation | `talent/renewals.py` | Post/expiry or due-time key | Optional reminder channels |
| Personal saved availability review | `talent/availability_review.py` | User/review-version key | Optional reminders; no implicit public post edit |
| Hub tag | `pharmacy_hub/tag_alerts.py` | Mention-specific event | App retained; email opt-out; current tag/hub recheck |
| Chat report created / claimed | `chat/moderation.py` | Report lifecycle key | Mandatory moderation channels and current moderator policy |
| Chat message and chat read state | `chat/signals.py` / notification message transport | Existing conversation/message adapter | Kept outside the non-chat alerts inbox and mark-all operation |
| Subscription renewal failure / grace expiry | `billing/subscription_grace.py` | Persisted grace invoice/deadline key | Mandatory money app/email; current unpaid subscription and current billing authority |
| Successful platform payment / ordinary partial/full refund | `billing/payment_events.py` | Separate money lane: `platform_payment_recorded`, `platform_refund_recorded` | Mandatory money app/email; exact `/dashboard/alerts` route reserved in this slice |
| Successful subscription invoice payment | `billing/subscription_events.py` | Separate money lane: `subscription_payment_recorded` | Mandatory money app/email; exact own-inbox route |
| Invoice payment / paid-unpaid status change | Invoicing / worker-finance canonical actions | Separate invoice lane: `invoice_payment_recorded`, `invoice_payment_status_changed` | Mandatory money app/email; invoice version and current private authority required |
| Invoice issue / resend / reminder attachment | `invoicing/tasks.py`, existing invoice delivery records | Existing invoice revision/delivery receipt plus legacy `_dispatch_notification` adapter | Invoice email attachment transport is already separate; its app notice is a legacy adapter, not proof of payment-status coverage |
| Pills earn / referral award | `PillLedgerEntry.post_save` → `rewards/alerts.py` | **New** `pill_balance_changed`, `pills:<ledger pk>` | Mandatory app only. Old referral helper reuses same key; old email/automatic second app notice removed |
| Pills spend / operator adjustment / existing ledger reversal | Same ledger receiver, including `_create_ledger_entry` | **New** same stable ledger key | Mandatory app only, current ledger ownership on inbox/push; historical balance explicitly labelled as balance after that transaction |
| Rejected/insufficient Pills spend | Existing rewards API error | No ledger movement or fabricated success receipt | Actual API failure remains visible; no balance-change notice is created |
| Held/returned Pills cancellation lifecycle | No current runtime return producer found | `pill_booking_returned` exists in catalogue tests only | M8 cancellation/returns remain deferred. No hold, refund, or reversal workflow is invented here |
| Initial/update/repeat rating | `ratings/events.py` → composition receiver | Rating ID + created/updated timestamp/repeat ID | App only; private worker blocks remain private and do not notify the blocked worker |
| Ordinary marketplace listing/exchange/audience/transfer/moderation | Marketplace hooks → existing notification outbox → catalogue | Persisted event/version/recipient and outbox ID | Mandatory app/email; current source, terms, recipient, and finite destination checks |
| Marketplace terms change / catalogue review | Terms version fanout / catalogue review hook | Prior acceptor/version or product/review version | Mandatory app/email, excluding unrelated users |
| Explicit adverse or lapsed AHPRA result | `onboarding.verification.state.apply_state_transition` → `credential_alerts.py` | **New** check ID + canonical state + self/booking/team pharmacy scope | Mandatory app/email to worker and current affected pharmacy managers; one pharmacy receipt when booking and team scopes overlap |
| Name mismatch / ambiguous review / unreadable verifier result | Existing verification review/support flow | Existing review/admin paths | Preserved policy; not reclassified as an adverse registration event |
| Generic booking credential warning for permitted own-team work | `shifts/notifications.py::notify_worker_credentials`, called by offers/assignment/finalization/posting | `credential_problem`, stable `booking-credential:<shift>:<worker>:<scope>` key | Mandatory worker/current affected pharmacy app + email; same read-only canonical booking check before reads and delivery; existing legacy per-worker/per-shift manager dedup retained |
| Referee / onboarding admin / repair / overdue verifier email | `onboarding/emails.py`, verification desktop/tasks | Existing onboarding/repair records and templated-mail adapter | External referee/admin messages remain their established flows; an admin-only overdue check is not counted as worker/pharmacy delivery |
| Membership / calendar / work-note / timesheet / attendance security | Owning domain's existing `notify_users` and email wrappers | Legacy task/work-note/security adapters | Retained existing recipient policy. Codes remain email-only; the app message must not carry a credential or bearer token |

The initial source search was all non-test Python producers using `emit_alert`, booking/rating signals and `notify_users`, followed by the domain email and ledger call sites. The matrix distinguishes producer presence from catalogue availability. It does not claim every old templated email is idempotent or every legacy task is converted.

## Credential delivery behavior

The AHPRA transition records alert receipts inside its existing transaction. Existing booking cancellation/retention, account freeze, owner-to-manager switch, and support review remain authoritative. The persisted affected-booking report now includes a pharmacy ID for scope; no pharmacy is guessed from a display name. Composition binds existing membership and pharmacy authority into a small onboarding port, avoiding a new module cycle.

The current resolver requires the current profile registration number and canonical adverse/lapsed state. Worker notices belong only to that worker. Pharmacy notices require current pharmacy management authority; team-only notices additionally require the worker's current accepted active membership. Recovery, number changes, removed managers, removed team membership, or account deactivation suppress stale private delivery/reads. Bodies contain no registration number or register evidence. The affected manager receives the worker's known name and own pharmacy only.

New transport uses the existing email claim: pending → uncertain before SMTP; provider uncertainty is never automatically resent. Preparation/authorization failure before SMTP stays retryable. Rollback removes the business state and receipts together. No new email worker or queue is introduced.

A paused worker can now GET/list/mark their own canonical alerts, and use the own-alert inbox on Vite/Expo. Frozen work actions and other role/capability checks remain blocked. Worker links go to the existing AHPRA recovery step: `/onboarding/pharmacist?step=basic`, `/onboarding/otherstaff?step=regulatory%20docs`, or the owner's existing onboarding route. Affected pharmacy notices use the own-alert inbox.

## Client parity and finite destinations

Both actual inbox handlers and the native cold-start/live push gate re-fetch `getAlertById` before navigation, then enforce the current account/session/access scope and a finite route. Account event families cannot be swapped into a different family by retained push data. All legacy persona/kiosk listeners defer these notices to the verified gate.

Pills uses `/dashboard/rewards/pills`, a shared authenticated Vite entry into the existing Pills page, and native `/rewards/pills`. The five money kinds accept only `/dashboard/alerts` → native `/notifications`. This commit only prepares those routes; the separately owned billing/invoicing producers complete them.

## Verification

- PostgreSQL 16: **103/103**, including 20 new actual ledger, AHPRA transition/API and transport regressions; existing referral concurrency/balance, booking retention/cancellation and AHPRA recovery tests retained.
- Actual native handlers: **49/49**; actual Vite handlers: **17/17**. Covers finite routes, current-read denial, duplicate/cold-start taps, changed account/session, private receipt-family mismatch and paused-account inbox access.
- Full TypeScript: native and Vite passed; shared-core build passed.
- Boundary audit: **120 module-level edges, 56 delayed edges, zero mutual pairs**; baseline checks passed without a relaxation.
- `git diff --check` passed. No schema migration is required in this slice.

Scratch evidence: `ci-recovery-evidence/m14-credential-pills-backend-fixed.log`, `m14-native-notices-final.log`, `m14-web-notices-final.log`, and corresponding type/build logs. Initial run exposed stale legacy-transport assertions; these now assert the real durable event/channel receipts. All 37 existing AHPRA-access test methods were retained, along with the existing policy and rollback assertions.


## Integrated continuation update

The separate money lanes described above are implemented in the current
continuation: see `M14_BILLING_RECEIPTS_CLOSEOUT_20261130.md` and
`INVOICE_MONEY_NOTICES_CLOSEOUT_20261130.md`. Their exact persisted payment,
refund, subscription and invoice records own the notices; no payment is inferred
from client state. The original slice's evidence and legacy-adapter distinctions
above remain historical and unchanged.

The integrated catalogue also contains the following retained owner requirements:

| Event | Current owning producer and private receipt boundary |
| --- | --- |
| `offer_requirements_changed` | `shifts/offer_requirements.py`: current offer requirement revision, worker and exact guarded review destination. |
| `shift_post_withdrawn` / `shift_post_reopened` | `shifts/post_lifecycle.py` and `post_lifecycle_alerts.py`: persisted transition, current revision/source and affected current worker audience. |
| `shift_interest_withdrawn` | The same retained lifecycle domain: the worker's immutable application-withdrawal receipt and current pharmacy manager scope. |
| `booking_note_added` | `shifts/booking_notes.py` and `booking_note_alerts.py`: immutable exact booking context, original worker, current booking version and finite own-inbox link. |
| `timesheet_correction_requested` / `timesheet_correction_responded` | `workforce/correction_requests.py` and `correction_notices.py`: exact recorded request/context, current actor authority and a role-specific finite timesheet destination. |

Current Award-source notices and the additional employment/reminder producers
retain their dedicated closeouts. Checkpoint 05 and PR #280's final fixed-source
acceptance entry govern the cumulative result; these producer rows do not claim
live-provider or physical-device acceptance.

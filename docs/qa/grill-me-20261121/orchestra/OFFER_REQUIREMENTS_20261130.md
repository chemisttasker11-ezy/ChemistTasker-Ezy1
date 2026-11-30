# Optional offer requirements — 30 November 2026

## Authority and scope

Implements retained owner rows 027 / ON-Q08, 029 / ON-Q09 and 104 / GM-12-Q23 from
`codex-handover/research/answers-all-379.txt`, following the requirement-request
decision in `codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md` sections B and M1.
The owner may request ID, professional indemnity evidence or a supported registry
skill for an individual unconfirmed ordinary posted offer. The worker may accept
while evidence is missing, review the current conditions, update the existing
profile, or decline. Evidence is required before checkout, trial/no-fee booking
confirmation and verified paid fulfillment.

The backend/shared contract is this lane's scope. Actual Vite/Expo controls,
profile remediation and persisted-alert navigation are owned by the separate
offer-requirements-ui lane. No Package C, refund-policy change or provider call
is introduced here.

## Existing policy retained

- AHPRA, base profile verification, current role, required shift skills, staff
  membership and overlapping-booking checks remain in their existing owners.
- The contradicted universal public-post ID/indemnity check is replaced by an
  explicit per-offer request. An overseas Explorer's retained mobile-waiver ID
  requirement remains a base requirement without a manager request.
- ID uses the existing retained verification result, not the presence of a file
  that the retention policy deletes. Indemnity is **shown**, never relabelled as
  independently verified, and must cover every booked work date, including the
  next day of overnight work. Skills use the existing role-aware registry and
  certificate badge. VACCINATION means the professional vaccination-service
  capability/certificate, not a personal immunization record.
- Public candidates keep the existing reveal boundary. A manager sees Candidate
  and masked evidence states until the existing reveal allows profile access;
  the worker sees their own evidence. Final eligibility always reads the actual
  current evidence. Responses carry no private document paths or contacts.

## Persisted commands and locking

`ShiftOfferRequirementRevision` stores immutable request identity, requester,
worker, version and choices, plus worker review/decline timestamps. Database
uniqueness covers `(offer, version)` and `(offer, request_id)`. Migration
`client_profile.0107_offer_requirement_revisions` depends on the already
integrated planned-break migration 0106. Root's independent post-lifecycle 0108
branch is joined by a normal merge migration during integration.

The current manager's request uses UUID plus expected version. An exact current
retry returns its existing revision; a changed body, old revision or repurposed
key cannot overwrite another decision. Clearing the choices is a new revision.
Current worker review is idempotent without claiming missing evidence is ready.
Condition-specific decline uses the existing decline action and exact revision;
own historical detail remains readable so a lost decline response can resolve.

Mutations use canonical Shift → profile → offer → user locks. The existing
checkout-ownership signal prevents request changes while an attempt is open,
prepared, unknown or paid. Confirmed assignments cannot change. Current actor
and management scope are rechecked after lock waits. Explorer evidence now joins
the same profile-lock set. Pending response deadlines and accepted payment
deadlines remain distinct. A withdrawn post cannot receive new conditions.

The terms preview hash includes requested conditions and their version. A stale
preview cannot acknowledge conditions added after it was read. Accepting the
reviewed preview acknowledges that version without blocking missing evidence.
Later requests require a separate worker review and never rewrite accepted pay,
site or date terms. Current evidence is rechecked before payment and at final
fulfillment. A post-checkout evidence change follows existing refund/reconciliation
and idempotent webhook behavior.

## Notifications and transport

`offer_requirements_changed` is an optional **offers** category notification, with
key `offer:{offer_id}:requirements:{version}` and durable destination
`/dashboard/offer-requirements/{offer_id}`. Native navigation maps the verified
receipt to `/offer-requirements/{offer_id}`. No arbitrary client destination is
accepted.

The existing app/email outbox records the notice in the transaction. A durable
notice failure rolls back the requirement change. The shared typed current-audience
helper suppresses only a recipient who no longer has current content authority.
Read, email, WebSocket and push guards reject obsolete revisions, closed offers,
expired deadlines, withdrawn posts, foreign recipients and inactive/deleted
accounts. Existing offer preferences and SMTP uncertainty behavior are retained.

## Verification

All PostgreSQL runs used the isolated offer-requirements lane with unchanged
source snapshots recorded at start and finish.

| Evidence | Result |
| --- | --- |
| Expanded PostgreSQL cohort: requirements, posted booking policy, cover acceptance, exact serializers, five required holiday/award modules, verification policy/transitions, AHPRA application gates and shift actions | **286 passed** |
| Final focused PostgreSQL cohort after reveal and deleted-account projection changes: requirements, posted booking policy, cover acceptance and exact serializers | **83 passed** |
| Real requirement race controls | Duplicate request; request before confirmation; confirmation before request; checkout ownership before request; profile revocation during confirmation wait; manager grant revocation during request wait |
| Actual paid webhook regression | Revoked requested identity refuses assignment; one existing refund submission and one payment ledger survive provider replay |
| Shared API/explicit export ownership contracts | **28 passed**, shared build passed |
| Migration drift | No changes detected |
| Strict module/delayed cycle/baseline guard | Passed: 122 module edges, 57 delayed edges, zero mutual pairs |
| Required offline holiday source structure gate | Passed |

Logs are retained in the session's `ci-recovery-evidence` directory as
`offer-requirements-backend-verified.log`, `offer-requirements-final-cohort.log`,
`offer-requirements-shared-contracts-final.log`, `offer-requirements-migrations.log`
and `offer-requirements-boundaries-final.log`.

An old suspension-result assertion was updated to pin its already-intended
`pharmacy_id` field, keeping the exact response assertion and cancellation/repost
checks. No assertion, production throttle, migration, calendar or architecture
baseline was weakened to obtain these results.

## Integration

Shared contract prerequisite: `cdec5d9f66e35966782028d647a7ee1e91c1bfc9`.
The local earlier `9a1d30fa` planned-break copy is already on root's branch and is
not part of this feature's integration. Register `shifts.test_offer_requirements`
in the existing backend and PostgreSQL CI cohorts; its independent-connection
race class remains PostgreSQL-only. This checkpoint is implementation/test
evidence, not deployment or full release acceptance.

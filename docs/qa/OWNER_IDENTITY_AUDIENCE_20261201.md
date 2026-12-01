# Current proprietor and optional regional audience policy

## Authority and scope

This increment implements the proprietor and regional escalation decisions explicitly approved in the owner's 1 December 2026 follow-up (`Pasted text(20261201-042925).txt`). It is based on the published candidate `8e85ed216a0fd9d12c5360d837b4326b2dda1af2`. It changes no production configuration or deployment and does not merge or publish the candidate.

The owning modules remain organizations for nomination/current organization scope and shifts for publication, discovery, admission and audience selection. Existing SMS confirmation, AHPRA provider verification, nomination replacement, private posting drafts, booking/payment transitions and membership authority remain canonical. Regional membership uses existing current Region Admin pharmacy assignments; this increment creates no second organization or worker membership graph.

## Public pharmacist advertising

Only public (`PLATFORM`) pharmacist advertisements require the current nominated proprietor to have both mobile confirmation and current verified General/Registered AHPRA evidence. Missing, pending, rejected, expired and revoked evidence have actionable status messages. Self-nomination continues through the existing nomination and verification flow.

The check runs during the normal serializer validation used by paid posting preparation, so a known missing nomination is refused before checkout. It repeats inside actual publication after current actor/pharmacy authorization and under the existing pharmacy/nomination replacement mutexes. The stable HTTP 400 response contains `code`, `proprietor_state` and a recovery `detail`; an unauthorized poster receives the existing permission refusal without the private proprietor status.

The same gate covers normal creation, edits that advertise open work, manual and scheduled escalation, actual roster-cover publication, the alternate open-roster route, reopening and new public share tokens. A prepared unpublished roster cover and saved posting draft remain private. Fully booked and historical description management remains available. Dedicated offers, internal staffing, non-pharmacist advertising and pharmacy setup do not consume this public-advertising gate.

Current public discovery and new work admission also enforce current proprietor validity. Expiry or revocation does not rewrite, withdraw or delete a posting. Current managers, confirmed assignments, worker-accepted payment recovery and explicit assignment history retain their existing access. A later valid verification restores eligible discovery without manufacturing a new advertisement or booking.

## Regional escalation

The optional tier is between owner group and organization. It is off by default and can be enabled or disabled only by a current organization-wide administrator through the organization policy endpoint. Writes require the exact recorded revision; stale or concurrent decisions are refused for review.

Managers choose an explicit current region. Region keys come from existing active Region Admin assignments, normalized consistently across reads and publication. Both origin and peer pharmacy must still belong to the same current organization and selected regional scope. A different tenant, inactive/deleted regional administrator, reassigned pharmacy or removed worker membership cannot retain regional reach.

Audiences accumulate: the pharmacy's staff, favourites and eligible owner-group staff remain eligible when regional reach is added. Turning the optional tier off removes the additional regional reach while retaining earlier audiences and their new-work admission. Organization-wide discovery is available only after an explicit or due organization-tier escalation. There is no organization-wide worker broadcast endpoint or fallback.

Regional notification recipients are current eligible staff, deduplicated with existing pharmacy/owner-group recipients. A queued opportunity notification reuses the canonical recipient checks. A regional label is not serialized to an unprivileged worker, including an anonymous advertisement, because an internal region name can disclose identity.

Scheduled regional escalation obeys the selected timestamps and relative audience order. Already reached tier timestamps remain history. An unavailable optional REGION tier cannot reinterpret its stored numeric index as the public tier. The existing legacy fallback for older unavailable tiers is preserved. A blocked public escalation may still reach an earlier eligible due audience.

## Concurrency and recovery

Publication re-reads current organization, pharmacy, actor and nomination facts. Existing roster/booking commands can already hold Shift, worker or roster locks. New parent/nomination locks therefore use PostgreSQL `NOWAIT`; genuine lock contention returns a retryable HTTP 409 instead of waiting in reverse foundation order. Only SQLSTATE `55P03` is converted; other database failures propagate. Regional publication also fences account revocation with the existing regional authority User mutexes.

Web and Expo organization controls load recorded policy before enabling a decision, submit its exact revision, suppress duplicate actions and ignore stale account/organization replies. An uncertain write removes the editable state until a recorded refresh. Retained callbacks cannot submit after session replacement, scope change, unmount or observed offline state; Expo additionally checks current focus and app foreground state.

The posting forms expose only server-enabled regional choices, preserve the selected region in posting and purchase payloads, and retain it in private drafts. A removed choice clears for explicit review; it is not silently redirected to a remaining region. Public pharmacist forms display the current verification recovery message. Existing native components and design tokens are retained.

## Migration and integration seams

`client_profile.0115_regional_escalation_policy` depends on `0114_ahpra_provider_stages`. It adds two organization policy fields, two Shift regional intent/timing fields, and the REGION visibility choice. There is no data rewrite or new membership table. The migration graph reports no model drift.

`shifts.private_blocks.filter_shift_opportunities` is the canonical discovery hook. It combines the current proprietor/regional predicates with explicit manager, accepted booking and history exceptions before the existing private-block rules. `require_new_work_allowed` is the admission hook; payment fulfillment and already confirmed work retain their established paths. The separately owned recruitment policy can add its current discovery/admission guard at those same seams without duplicating these rules.

The common Shift serializer changes are limited to the regional projection/intent and pre-checkout policy validation. Recruitment entitlement projection and billing payment-option changes belong to their respective financial increments.

## Evidence and limits

Local verification uses disposable PostgreSQL 16.14 with fsync enabled. The policy cohort includes real concurrent nomination revocation/replacement, organization policy disablement and duplicate manual escalation; these are not SQLite lock simulations. Existing public-posting fixtures now explicitly establish their current verified proprietor prerequisite. Their original acceptance assertions are unchanged.

Completed targeted checks:

- 125 combined PostgreSQL publication/listing/escalation/lifecycle policy regressions passed in 80.811 seconds, zero skips, after the final error-contract and privacy corrections.
- 38 PostgreSQL policy, race and backend ownership tests, zero skips.
- The additional unauthorized posting/status privacy control passed against PostgreSQL.
- Existing proprietor/SMS/AHPRA cohort was included with the first policy pass (33 tests, zero skips).
- 117 native posting/replay/scope/component controls, zero skips, plus the new real-form regional selection/reassignment control.
- 17 web posting/calendar controls, zero skips, including isolated Brisbane and Sydney subprocesses, plus the new real-form regional publication control.
- 55 shared-core/proprietor/regional client controls, zero skips.
- Shared-core, actual web application and Expo TypeScript checks passed.
- Strict backend import graph: 132 module edges, 66 delayed edges, zero mutual pairs; architecture boundary audit passed.
- `makemigrations --check --dry-run`: no changes detected.

An independent lane reviewed the current authority predicates, tenant isolation and lock ordering with no blocking finding; it did not claim installed-device verification.

Native run `46575956302` at published `8e85ed21` was cancelled during compilation after the newer candidate was published. Its downloaded Android/iOS diagnostics are retained with verified artifact digests; they do not prove installed journeys. At the time of this report, native run `46577949334` at `637a4c6ceaafce84d9c85e3313571ea998b0059c` has passed its setup/backend contracts and is compiling both platforms. That run predates this policy increment. No result from it is presented as installed proof of these policies. The final integrated candidate still requires its prescribed final acceptance gates.

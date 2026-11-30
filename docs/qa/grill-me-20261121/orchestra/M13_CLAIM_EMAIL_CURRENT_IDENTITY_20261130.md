# M13 claim-email identity and erasure follow-up

## Reproduced defect

The existing ownership-claim helpers queued private owner/admin addresses, names,
claim messages and response messages into the general email worker. Three actual
PostgreSQL controls captured those real helper payloads, then erased the owner,
erased the organization administrator, or removed the administrator membership.
All three still reached the mocked SMTP boundary in `send_email_now` before this
correction. The baseline is three failures from three controls; no real email was
sent. The permanent negative controls retain the old queue schema so they remain
valid after the source helpers switch to reference-only dispatch.

## Current source and recipient checks

`organizations.claim_delivery.queue_claim_email(claim_id, recipient_id,
response=False)` registers an after-commit dispatch containing only two database
identifiers and a response flag. The organization-owned Celery task uses the email
queue, the existing email rate limit and bounded retry configuration. It rebuilds
one current recipient's message at actual dispatch. Subjects are generic; private
names, messages and addresses are read from current authorized records.

The worker uses the existing foundation lock order: Organization, Shift scope,
Pharmacy, sorted Users, then the claim row alone. It captures scope before waiting
and rechecks it afterwards. It does not acquire a new parent after User locks.
The current owner must still own the pharmacy for a request. The requester must
still have the claim capability. A response recipient must remain a current
organization-wide administrator. Recipients and source actors must retain current
account/role eligibility. Ownership drift does not redirect a previously queued
job to a new person. A normal email change on the same current identity is read
fresh at dispatch.

The two claim email templates now have composition-bound delivery policies.
Legacy raw queue payloads without live claim/recipient references are denied.
The actual worker holds source and identity locks through the SMTP boundary;
erasure either wins first and prevents dispatch, or waits until a started handoff
finishes. The claim business state and ownership authority remain owned by their
existing canonical workflows.

## Root integration contract

This checkpoint deliberately contains no edit to `organizations/claims.py`, which
is owned by the parallel canonical claim correction. Complete these call sites
when joining the checkpoints:

1. Import `queue_claim_email` from `organizations.claim_delivery`.
2. In `_send_owner_claim_email`, retain current owner lookup, then call
   `queue_claim_email(claim.pk, owner_user.pk)`. Remove the prepared private email
   payload and generic-email dispatch.
3. In `_notify_org_of_claim_response`, retain the authorized recipient loop and
   canonical durable-only inbox notification. Queue each recipient with
   `queue_claim_email(claim.pk, user.pk, response=True)`; remove the old aggregate
   recipient-address list and prepared response payload.

Already queued raw emails are not reinterpreted through names or cached addresses.
Any operational replay must originate from current claim and recipient IDs.

## Verification

A joined 69-control PostgreSQL cohort covered claim source concurrency, membership
composition, contact erasure, composed financial/privacy erasure and email logging.
It had one callback-lookup test error: the callback captured the dispatch function
before the established patch point. The callback now resolves dispatch when it
executes and still retains only identifiers.

The final focused command passed **32 tests in 27.308 seconds**, with zero
failures/errors/skips:

```sh
python backend/manage.py test organizations.test_claim_delivery \
  organizations.test_claim_delivery_postgres core.test_backend_ownership_boundaries \
  core.test_module_size_ratchet --settings=core.postgres_test_settings --noinput --keepdb
```

The four independent-connection PostgreSQL controls exercise owner erasure during
a User wait, membership removal during a User wait, parent/owner drift during an
Organization wait, and final erasure waiting for an already started SMTP handoff.
Only provider transport is mocked. The task-registration and template preparation
paths are the real application bindings. The new controls are in hosted PostgreSQL
and staging QA commands.

Strict source checks pass with zero direct cyclic edges and 36 combined cyclic
edges, unchanged; there are 133 module edges and 65 delayed edges. No migration,
production data change, live email or new ownership/consent policy is introduced.
Cumulative integration testing must include the root call-site replacements.
# Cumulative call-site integration

The request and response producers now queue only claim/recipient identifiers through the current-identity worker. The response keeps its durable-only inbox behavior; source and recipient eligibility are rechecked before SMTP. Both legacy prepared templates remain guarded. The independent creation test now asserts the exact ID-only job and the absence of a raw prepared-mail job; its actual SMTP recipient/content assertions remain in the delivery suite.

The combined source passed all 90 real PostgreSQL tests with zero skips in 55.162 seconds: claim creation, response/history, delivery/erasure contention, existing pharmacy-access, manager bootstrap, Explorer refusal and support-history suites. `claim-complete-integration.log` records this joined checkpoint. Transport was mocked at the SMTP boundary; no real message was sent.


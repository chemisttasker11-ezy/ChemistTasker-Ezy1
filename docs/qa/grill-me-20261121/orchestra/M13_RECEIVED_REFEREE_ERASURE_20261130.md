# Received-referee erasure: recovered composition follow-up

Referee recipient erasure now clears current nominees on other candidates'
profiles, including legacy email-only nominees, without retaining a contact
blacklist. Only still-matching nominee name/email/relation/workplace/last-send
fields and private responses are removed. Completed outcome flags remain. A
replacement nominee and its new narrative are preserved. Issued requests are
deleted; received requests are revoked and redacted. Cached profiles and delayed
reminders cannot reissue the cleared contact.

The account finalizer already owns its subject User. Additional affected candidate
Users, profile rows and invitation rows take ordered NOWAIT locks. Contention or
scope drift rolls back the entire erasure for the existing durable lifecycle retry;
it does not partially clear data or mark the account deleted. No reverse blocking
User acquisition is added.

Independent controls in `onboarding.test_referee_recipient_postgres` (original
commits `e41ae0485`, `be5c559ad`) ran on PostgreSQL 16.14 with `fsync=on` against
these exact helper files: **15 passed, zero skipped, 23.798 seconds**. The reciprocal
erasure control accepts SQLSTATE 55P03 only as safe deferred rollback, then requires
serial retry success; SQLSTATE 40P01 remains a failure. Candidate pause, recipient
role/verification/email changes, newly registered recipients, signed/app request
paths, shared User waits and late actual email delivery were included.

Verified helper SHA256:

- `onboarding/services/referee_erasure.py`: `0d0080e11640cac515e5b8b811d23f30daf2524add829c52755734547ba496e9`
- `onboarding/services/referees.py`: `0586c3bb3029381cd3ffaf4f3fbeefc1b7466f784857ee226ff93b1273039210`

The new production lifecycle composition and financial-preservation adapter are
recorded separately. This control cohort is not cumulative Package C acceptance.

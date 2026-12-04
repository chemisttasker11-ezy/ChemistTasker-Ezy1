# M13 contact delivery and erasure

## Reproduction and boundary

On the reconstructed profile baseline `188640491`, a new real PostgreSQL
control sent an authenticated contact POST while final account erasure held the
User row. The request waited at its contact foreign-key INSERT, then returned
201 after erasure and recreated a private contact receipt and delivery. The
required 403/no-receipt/no-delivery assertion failed. This is fresh execution;
the unavailable historical contact-race candidate is not counted as a pass.

## Corrected behavior

Authenticated contact creation takes the canonical affected User mutex and
rechecks active/non-erased identity before saving. Paused or pending-deletion
accounts can still contact support. Anonymous submissions retain their existing
reCAPTCHA requirement.

The commit callback now schedules only the contact identifier. A registered
email worker reads current identity and the current contact under User then
Contact row locks, and holds them through the email handoff. It never sends a
cached form instance or personal queue payload. The subject is generic; private
support details stay in the actual email body rather than transport log labels.

The existing templated-email transport also guards the contact template. Old
queued payloads without a current contact reference, changed/erased contact
data and unexpected destinations are refused before SMTP. Contact admin edits
share the same actor/old/proposed User mutex and cannot restore an erased receipt
or attach personal information to an erased account.

The identity-owned cleanup deletes only the account's contact receipts. Contact
bodies are not treated as financial evidence or retained shared chat. Production
erasure composition is supplied by the next integration slice.

## Fresh controls

On 30 November 2026 UTC, **129 tests passed in 32.569 seconds**, with no skips or
errors reported:

```sh
python backend/manage.py test \
  users.test_contact_erasure users.test_access_requests \
  core.test_admin_route_security core.test_admin_registry_contract \
  core.test_task_contracts notifications.test_delivery_isolation \
  notifications.test_alert_foundation core.test_backend_ownership_boundaries \
  core.test_module_size_ratchet \
  --settings=core.postgres_test_settings --noinput --keepdb
```

Three PostgreSQL interleavings cover creation, queued delivery and actual
OTP/CSRF Contact admin persistence against canonical erasure. Ordinary controls
cover identifier-only queue arguments, after-commit scheduling, current contact
payloads, paused support access, stale template refusal and account isolation.
Only unrelated providers and domain test bindings are synthetic; no live message
was sent.

Existing access-request tests now execute their after-commit callbacks before
counting delivery scheduling. Their two-receipt, current-account, no-grant and
invalid-input assertions remain. No task alias, queue route or original gate was
removed. This closes the bounded contact race; it does not establish full M13 or
final cumulative acceptance.

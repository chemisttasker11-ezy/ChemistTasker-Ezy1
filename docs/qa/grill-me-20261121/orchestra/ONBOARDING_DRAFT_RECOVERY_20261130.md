# Preserve valid onboarding drafts after a refused submission

Source: `48d6d15464cb357c5ce8fe4d02de4acecc140ff5`. This is a bounded
engineering correction and its source-specific evidence, not final Package C
acceptance. The provider implementation and explicit source handover are separate
changes.

## Confirmed regression and correction

The existing identity-tab contract records the owner's 2026-10-14 requirement:
valid edits survive an incomplete submission. The current-account write wrapper
had subsequently put the whole DRF update inside an atomic decorator. When a
tab saved its valid draft and then raised a completeness error, the wrapper
rolled those edits back. The same problem undid the established first-basic-
submission flag even though its admin notification producer had already run.

`CurrentAccountProfileWriteMixin.update` now keeps the fresh User row lock,
closed-account refusal, permission recheck, field validation, write and response
construction inside one transaction. Only a DRF `ValidationError` raised by
`perform_update` is deferred until that transaction commits. The caller receives
the original validation response. Permission failures, database failures and
pre-save field errors still leave through the transaction and roll back.
Partial updates and DRF's prefetch invalidation are preserved.

No tab completeness rule or original assertion was removed. A missing required
identity file still returns 400, preserves permissible draft fields and does
not queue identity or AHPRA verification. The established first-basic-submission
admin notification behavior remains unchanged; it should not be described as
“no work on every refused submission.”

The referee fixture now executes committed request-ID-only jobs through the
canonical delivery worker and real mail preparation into Django's test mailbox.
It checks both normalized current recipients, both request IDs, both actual
deliveries and both reminder registrations. This replaces an obsolete fixture
that expected private email envelopes directly on the queue.

## Before and after evidence

The [manifest](evidence/onboarding-draft-20261130/manifest.json) records source
and test-blob identities, commands and SHA-256 hashes of retained logs.

| Run | Observed result |
| --- | --- |
| Three original tab methods on pre-provider `aa7b60abb` | Eight failed assertions: five lost draft/submission-state assertions and three obsolete referee-delivery captures |
| Six new PostgreSQL controls against unchanged `f412d7541` view | Two failed controls: the draft was lost and the finalizer observed no committed draft; the four validation, permission, database and erasure-first controls passed |
| Joined controls on `48d6d1546` | **43 passed, zero skipped**, 32.142 seconds: 30 original role/tab tests, six draft/erasure controls and seven explicit provider-handover controls |

All these runs used PostgreSQL 16 with durable writes enabled. The provider
boundary guard observed zero external lookup attempts. Expected 400/403 and
the deliberately triggered unique-email database error in the log are positive
assertions, not unreported failures.

The two concurrency controls use separate connections and actual User row-lock
waits. When erasure wins, the stale authenticated request is refused before any
draft write or verifier dispatch. When the draft wins, the finalizer waits for
the entire write, observes the committed permissible draft, and then removes
its personal fields. These tests invoke the production finalizer and canonical
profile-erasure port with unrelated booking, finance and calendar ports isolated;
the cumulative composed-erasure cohort remains a separate gate.

An independent source review compared the wrapper with installed DRF update and
partial-update semantics and reviewed all six controls. It found no blocking
erasure or transaction issue.

Reproduce the joined gate:

```sh
python backend/manage.py test \
  onboarding.test_role_tabs_contract \
  onboarding.test_tab_capabilities_contract \
  onboarding.test_profile_draft_postgres \
  onboarding.test_ahpra_provider_handover \
  --settings=core.postgres_test_settings --noinput --keepdb
```

The same four modules are registered in the cumulative PostgreSQL CI and
staging QA commands. The old `test_ahpra_e2e` synthetic seed/reset guard remains
unchanged and belongs to the existing SQLite contract environment; its actual
companion result is recorded with the provider integration evidence.

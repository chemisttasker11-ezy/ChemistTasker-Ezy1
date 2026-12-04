# M13 composed financial preservation and personal-data erasure

This checkpoint reconstructs the missing retention/erasure integration from the
recorded owner contracts and the current canonical domain services. The original
`79f` worktree source was unavailable; it is not claimed as recovered or tested.
Source is based on recovered authority `213cdc4`, reviewed profile/contact fixes,
and the integrated referee checkpoints through `61f5d8f`, email-log privacy
`2495146`, and independently verified received-reference cleanup `251456a0c`. All runtime evidence
uses isolated synthetic PostgreSQL 16.14 with `fsync=on`. Application log timestamps
use the configured Australian timezone and can read 1 December while the UTC
execution date is 30 November 2026.

## Recorded policy and minimal retained identity

`DECISION_REGISTER.md` and `M13_PACKAGE_C_IMPLEMENTATION_20261130.md` record final
plan decision 59 / GM-26-Q40: offer pause, resolve confirmed bookings through the
normal cancellation flow, wait 30 days, erase unnecessary personal data, and keep
required financial records for seven years. The precise financial retention
starting clock is not confirmed. This implementation creates no automatic purge
date, treats capture time only as capture time, and does not relabel current
identity as historical invoice-issue identity.

Existing invoice, expense, receipt, accepted assignment and payroll snapshots
remain unchanged, with exact stored-value assertions in the composed controls. Each owning domain reports a finite required
record class where the record otherwise depends on the anonymized User identity.
For those subjects only, billing preserves encrypted first name, last name and
email, the required record classes, decision basis, seven-year duration and
explicit unresolved-clock status. A complete canonical invoice/assignment
identity snapshot does not by itself require another identity copy. The archive
has no public endpoint or Django admin, rejects normal rewriting/deletion, and
protects its subject against hard deletion. It contains no TFN, editable ABN
profile, CV, referee narrative or arbitrary profile/context dump.

## Actual lifecycle composition

The production lifecycle ports now bind finance preservation and feature cleanup;
the verification controls call the actual finalizer and HTTP deletion route
without replacing those ports. The existing User-row mutex contains preservation,
private cleanup, identity anonymization and the minimal lifecycle history in one
transaction. Any cleanup failure rolls back the archive and all private erasure;
the original pending request remains retryable.

The cleanup owners remove personal profiles through the existing durable file and
government-ID erasure engines; support-contact payloads; personal availability,
calendar intervals and bookmarks; unused financial templates and customer notes;
private inbox bodies and delivery URLs; optional notification settings; and device
labels. Required verification evidence and existing financial records remain.
The explicit shared-chat retention policy remains intact. Retained AlertEvent rows
contain their existing minimal replay identity with delivery disabled, no private
notification body and no action URL.

## Received references and late producers

Referee erasure includes current nominees on other users' profiles and legacy
email-only nominees. Matching name/email/relation/workplace/last-send fields and
private reference responses are cleared; completed verification outcome flags
remain. An old request binding cannot erase a replacement nominee or its new
response. Issued invitations are deleted, received invitations are revoked and
redacted, and existing reminders cannot reconstruct a contact from a cached
profile. No permanent contact tombstone or identity-wide blacklist is added.

The finalizer already owns its subject User. Other affected candidate Users,
profiles and requests use ordered nonwaiting locks; contention rolls back the
whole erasure for retry instead of creating a reciprocal-erasure deadlock. Scope
drift also refuses the transaction before private changes are written.

Two new independent-connection PostgreSQL controls reproduced late private inbox
insertion after actual erasure: one generic notification producer and one domain
alert producer. Both failed before the correction. Producers and delivery workers
now take a User key-share lock, then perform a separate current-identity read
before persisting or delivering private data. The key lock conflicts with the
finalizer's full User lock and remains compatible with financial/roster actor
NO KEY UPDATE locks. An intermediate implementation that upgraded every recipient
to an actor lock reproduced four real invoice/team-cover deadlocks; those existing
controls remain in the final cohort. Financial receipt persistence is not skipped
or moved to an unreliable post-commit callback to avoid contention. A cached notification cannot recreate a
push/WebSocket body after erasure. A claimed email waiting on that mutex becomes
skipped when erasure wins. The email claim is still committed as `uncertain`
before SMTP; an ambiguous provider response is not retried automatically. The
independent-connection control observes that committed uncertain claim from
another connection before the synthetic provider failure. Mark-read broadcasts
also hold the recipient key lock so they cannot emit cached private update bodies
after final erasure. Authentication-revocation broadcasts remain permitted.

Seven additional actual HTTP PostgreSQL negatives reproduced successful late
writes after erasure: push preferences, alert preferences, chat mute, device token,
financial customer, catalogue template and expense. These routes now recheck a
locked current account. Paused/pending users keep their existing historical finance
and preference access; finalized/inactive subjects cannot repopulate data.
Financial customer/template updates and receipt uploads use the same existing
finance actor lock before writes. The legacy financial revision/approval inbox
writers now use canonical guarded durable-only notifications, preserving their
previous transport behavior. The remaining organization-claim inbox writers are
owned by the parallel claim correction and must be joined before cumulative
acceptance. No broad claim about every raw writer follows from these bounded tests.

## Verification

The broad assembled command is:

```sh
python backend/manage.py test \
  users.test_composed_account_erasure users.test_private_write_erasure_postgres \
  users.test_account_lifecycle users.test_contact_erasure users.test_calendar_logout \
  users.test_email_log_privacy onboarding.test_referee_requests \
  onboarding.test_referee_recipient_postgres onboarding.test_account_erasure_fences \
  onboarding.test_admin_erasure_postgres onboarding.test_provider_configuration \
  notifications memberships.test_account_lifecycle_fences core.test_package_c_composition \
  billing.test_cancellation_finance shifts.test_booking_cancellation_postgres \
  worker_finance.test_cancellation_access worker_finance.test_m4_presentation_contract \
  worker_finance.test_explorer_access billing.test_money_alerts \
  invoicing.test_payment_notifications_postgres workforce.tests.test_team_cover_alert_delivery \
  core.test_admin_registry_contract core.test_backend_ownership_boundaries \
  core.test_module_size_ratchet --settings=core.postgres_test_settings --noinput --keepdb
```

Executed evidence (separate overlapping cohorts, not additive totals):

- The original private inbox producer controls reproduced two failures before the
  correction. The additional HTTP writer baseline reproduced seven failures from
  eight controls; the paused-access positive already passed.
- The broad assembled cohort ran **306 tests in 308.917 seconds**: 305 passed and
  the existing ABR-drift control exposed an over-broad transaction around the
  external lookup. All inbox/erasure, reciprocal invoice-payment and team-cover
  contention controls passed in that run.
- The ABR correction uses short current-account checks before lookup and before
  persistence, leaving provider work outside database locks. The follow-up cohort
  (`worker_finance.test_m4_presentation_contract`,
  `users.test_private_write_erasure_postgres`, `users.test_composed_account_erasure`,
  `core.test_backend_ownership_boundaries`, `core.test_module_size_ratchet`)
  passed **56 tests in 44.760 seconds**, with zero failures/errors/skips. It includes
  a new actual HTTP control for erasure during an outstanding ABR provider call,
  preserving the existing changed-ABN negative and unrelated committed ABN edit.
- `makemigrations --check --dry-run` reported no changes. On the isolated retained
  test database, billing migration 0013 was unapplied to 0012 and reapplied
  successfully; no financial-identity rows existed before rehearsal, and the
  synthetic User count was preserved.
- `runtime_cycle_ledger.py --check` and
  `module_import_graph.py --check --check-baseline` pass: zero direct cyclic edges,
  36 combined cyclic edges (unchanged), 133 module edges and 65 delayed edges.
  Only source-derived ledger locations/counts were refreshed.

The broad command now also discovers the newly added ABR control. Fresh cumulative
source CI remains a separate final integration gate; the earlier 306-test run is
not misreported as an all-green final candidate run.
New controls are included in the existing hosted PostgreSQL concurrency and
staging QA commands; no baseline, source boundary, registry or acceptance gate is
weakened.

This is engineering evidence for the implemented contracts. The exact financial
retention clock and the disposition of immutable booking-information-note content
remain the recorded owner questions. No hash-protected note is silently rewritten
or automatically declared a financial record. Provider credentials, physical
devices, staging rehearsal and cumulative release acceptance remain separate
required evidence. No production data action, main merge or deployment occurred.

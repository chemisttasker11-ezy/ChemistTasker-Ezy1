# Queued opportunity delivery — 30 November 2026

## Scope and authority

This continuation starts at integrated candidate `dec06f8e1f3986b9ece85b5c1c3685dafa6fe105`. It closes the delivery side of the approved private worker block and current opportunity eligibility. The source decisions are M7 / GM15-35, GM15-36, GM15-42 and GM15-43 in `codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md`, its own-team distinction, and the M14 ownership rule that domains decide eligibility while notifications deliver through the existing path.

This is an optional new-work email correction within Packages A and B. It does not cancel or modify a booking, create reliability incidents, implement M8, add a delivery engine, or change notification preferences. The local worktree is separate from the integration worktree.

## Reproduced failure

`announce_posted_shift` and `announce_availability_matches` already exclude privately blocked workers when selecting recipients. They enqueue the rich email through `users.task_dispatch` and the registered `users.tasks.send_email_task`. That worker previously rendered and sent its saved context without checking current eligibility.

Two real announcement-to-worker regressions failed against the loaded baseline: enqueue an eligible posted/availability email, privately block that worker, then deliver the captured job. Each sent one email when zero were expected. The database used the full application registry and genuine migrations; the provider was Django's local memory email backend.

Independent review then exposed stale open-work eligibility. Five further fail-before cases covered a fully booked post, a withdrawn post, a past post, a withdrawn availability match, and an availability match whose only matching occurrence was filled while another unmatched occurrence remained open.

## Change

The existing notification delivery policy port now supports the two specific opportunity templates. Composition binds their shift-owned authorization function before workers run. The existing email worker calls that policy before rendering or SMTP. The same task name, queue adapter, templates, retry behavior, and transport remain in use; the email worker does not import shift models or policies directly.

New queued contexts bind the intended account ID, pharmacy ID, chosen notification audiences, and whether published rates were visible. Delivery checks the current active account and email, current shift/pharmacy identity, private block, audience membership, role, and the current privacy projection. Availability emails additionally require the current opt-in, travel preferences, public visibility, and a matching open occurrence.

Open work is decided by the existing `_has_open_posted_work` and `open_posted_occurrences` policies. This preserves undated full/part-time advertisements and partially booked posts with future work. No second date, timezone, assignment, or provisional-payment policy is introduced. Availability recommendations keep their existing default behavior; only the notification delivery call requests the current notification opt-in and open occurrences.

Unknown or missing scope on these optional opportunity jobs fails closed. Older queued jobs cannot safely bind an account by guessing from a potentially recycled email address. Jobs for other templates keep their existing delivery path. In particular, existing booking confirmation, amendment confirmation, and acceptance-awaiting-payment alerts still deliver after a private block. Own-team `FULL_PART_TIME` opportunities retain the approved block exemption.

An authorization exception occurs before SMTP and propagates to the existing Celery retry behavior. A deliberate denial logs only the template and returns without sending. No new notification history or business state is written by the check.

## Verification

The new 23-case suite captures actual producer jobs and executes the registered worker with actual policy, models, templates, and the local email backend. It covers the reproduced failures and positive controls for ordinary matches, unblocking, own-team work, undated permanent advertisements, partially booked work, and mandatory booking notices. It also covers account deactivation, changed email or work role, revoked membership, availability/travel changes, deleted or retargeted shifts, privacy/rate projection changes, expanded or rebound recipients, old unbound payloads, missing policy, and retryable authority failure.

The combined command passed **132 tests in 20.393 seconds**. It also exercises existing posting, escalation, task dispatch, alert foundation, transport isolation, worker startup, ownership/import boundaries, and the module-size ratchet. `git diff --check` passed.

```sh
python backend/manage.py test \
  shifts.test_opportunity_delivery \
  shifts.test_shift_posting_contract \
  shifts.test_access_escalation_contract \
  users.test_task_dispatch_boundary \
  notifications.test_alert_foundation \
  notifications.test_delivery_isolation \
  core.test_foundation_startup \
  core.test_backend_ownership_boundaries \
  core.test_module_size_ratchet \
  shifts.test_dependency_boundary \
  --settings=core.contract_test_settings --verbosity=1 --noinput
```

Local reproduction used an isolated file-backed SQLite test database with `--keepdb` to reuse the genuine migrations between baseline and correction. No migration was skipped. Initial migration setup took about three minutes. The existing shared-core CI command discovers the whole `shifts` app, so it includes the new test module without workflow changes.

Raw local logs are under `/workspace/scratch/54e19c3ff692/lanes/opportunity/evidence-opportunities/`: `before.log` contains the two original failures; `open-work-before.log` contains the five review failures; `verified.log` contains final verification. Intermediate logs are retained: an ineligible-role fixture initially used an OWNER, which legitimately can cover pharmacist work; the permanent-ad positive control initially omitted its required pay band. Those fixtures were corrected to the existing business contracts without weakening production policies or assertions.

No provider request, publication, deployment, or merge was performed. Integrated PostgreSQL and hosted final-candidate gates remain the integration lane's responsibility.

## M5 follow-up: confirmed-worker availability

GM-19-Q05 (ex AV-Q05) explicitly says to skip new shifts that clash with a booking; the revised plan narrows this to confirmed bookings. The original A+B assignment repeats this as M5 confirmed-booking conflict exclusion. A read of the current match producer found that declared availability and travel were checked, but the worker's confirmed assignments were not.

Three new tests reproduced this against `b14939fa9b7f60f420b9f1cbefb81a8e50420ab9`: a worker confirmed elsewhere from 09:00 to 17:00 still received a matching recommendation, a newly enqueued announcement, and an older queued match email. `booked-before.log` records all three failures.

The correction shares the confirmed-assignment read projection already used by M12 talent discovery. `unbooked_shift_occurrences` maps proposed pharmacy-local occurrences into that projection; the existing `assignment_occurrence` owns frozen booked times and location. Both recommendation selection and announcement enqueue now require at least one matching, open occurrence free of confirmed work. The existing queued delivery check calls that same match function again. No booking is reserved, deleted, modified, cancelled, or re-priced.

Controls preserve pending and unpaid offers, released-cover history, an adjacent non-overlapping booking, and a multi-date post with one free matching day. Frozen booking times survive later template/store edits. Overnight commitments and an explicit posting-pharmacy time zone are checked in UTC. Existing M12 discovery controls are included in the regression run.

The old dashboard personalization fixture expected an 11:00–15:00 recommendation despite a confirmed 10:00–14:00 booking. That conflicting fixture is now an explicit negative assertion, alongside a 14:00–17:00 adjacent positive recommendation. Existing dashboard status, count, and ownership assertions remain.

The follow-up command adds `talent.test_discovery_booking_conflicts` and `dashboards.test_worker_personalization` to the shift/startup/ownership/size subjects above: **117 tests passed in 19.256 seconds**, including all 33 queued-delivery cases. No new module, schema, settings, workflow, or architecture allowance is introduced. `python scripts/module_import_graph.py --check --check-baseline` passes with 117 module-level edges, 60 delayed edges, and zero mutual pairs. Raw final evidence is `booked-verified.log` in the same local evidence directory.

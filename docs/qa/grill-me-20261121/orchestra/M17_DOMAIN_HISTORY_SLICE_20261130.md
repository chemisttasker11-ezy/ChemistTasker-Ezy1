# Package C: reasoned support actions and affected-account case history

Status: implemented development slice. Independent integration review and final cumulative acceptance remain separate gates.

## Authority and existing domain ownership

Original owner answer 368 / GM26-Q38 requires a permanent administration record, shared with affected users on request. Final-plan decision 61 and answer 367 / GM26-Q37 place support in the existing ChemistTasker administration application. `OWNER_ANSWER_TRACE_261_379_20261130.md` identifies actor, reason, time, before/after facts and authorized case export as the missing requirements. GM26-Q40 account lifecycle and GM26-Q41 versioned legal acceptance retain their canonical users services.

This slice extends the supplemental request ledger documented in `M17_SUPPORT_SECURITY_SLICE_20261130.md`. It does not introduce a booking, refund, deletion, legal-consent or verification engine. The existing M8 case service, M1 checkout reconciliation, government-ID review/deletion service, AHPRA ownership/state transitions and users legal-agreement records own those decisions.

## Implemented behaviour

`support.DomainAction` records a structured reason, actor reference, target reference, affected-account references, timestamp, bounded before/after facts and changed field names. The privacy allowlist admits explicit boolean verification facts, monetary counts, finite cancellation remedy states, legal version/hash and aware timestamps. It excludes names, contact details, document bodies, ID files, provider tokens, request bodies and free-form evidence. Identifiers survive account or object removal without cascade foreign keys. Canonical event UUIDs are idempotent; reuse with different facts is rejected.

The evidence writer must run inside the domain transaction. Reviewed administration adapters reread current staff/domain permissions, require a reason and commit the change with its evidence. User identity corrections use a signed version of the current row and a locked recheck to reject stale or concurrent overwrites. The version is computed in memory; it does not copy personal values into history. User deletion, legal consent, privilege/security state and raw payment changes are unavailable through generic admin edits. Erased users and their verification profiles cannot be repopulated there. Account lifecycle and sanctions stay in their explicit canonical workflows.

Verification forms preserve existing AHPRA ownership and government-ID deletion/recovery services. AHPRA bulk decisions use the established check/profile locks and state transition, while recording a structured reason and safe before/after results. Legitimate provider reconciliation remains available to authorized platform superusers after explicit confirmation that no provider session or payment exists; it delegates to `expire_unreconciled_checkout` under the canonical Shift-to-checkout lock order. No live provider operation is performed by this admin adapter.

The affected-account export selects one domain case and one affected account. It requires separate export, history-view and current domain-view permissions, and explicit acknowledgment that the account requested the export. It excludes internal staff identifiers, unrelated account references and private evidence. Exports are bounded, non-cacheable and themselves audited; an audit failure prevents the download. Canonical domain projections are revalidated at this privacy boundary and deduplicated by event UUID. Existing legal acceptance is projected without copying its document body. Root integration binds M8 cancellation/sanction/refund history and M13 lifecycle history through `register_case_history`; those domains retain their original histories.

## Migration and recovery

Additive migration `support.0003_domain_action` follows `support.0002_admin_action_selection`. PostgreSQL row triggers reject UPDATE and DELETE on both the request and domain ledgers, alongside immutable model/queryset guards. Database superuser actions are outside these application guarantees. The migration does not weaken isolated test database cleanup.

Empty-table reversal and reapplication are rehearsed while preserving existing generic history. Once a domain record exists, reversal refuses to drop its table. An operational rollback must retain the additive audit table and roll back compatible application code. No existing released migration is changed. `makemigrations --check --dry-run` reported no model drift.

## Light review and reproducible evidence

Worktree: `lanes/m17-audit`, branch `grill/package-c-m17-domain-history`. The lane preserved the actual integration ancestry by fast-forwarding to `15e30ac6ecb08ccebf5892a6c4da85f03389cce1` before the expanded cohort. That root commit fixes the independently discovered actual ModelAdmin routing bypass: sharing a registry without rebinding each `ModelAdmin.admin_site` omitted OTP and the audit wrapper from resolved model URLs. Its real resolved URL regressions remain part of this cohort.

Local PostgreSQL 16 runs use `fsync=on` and `synchronous_commit=on`. The session runner records HEAD plus a SHA-256 fingerprint of every tracked/untracked source change at start and end. No source is changed during a run. Providers, mail and records are synthetic and isolated.

| Retained evidence under the session `evidence` directory | Actual scope and result |
| --- | --- |
| `m17-domain-history-first.log` | 36 passed: initial ledger, permissions, immutable PostgreSQL triggers, retry/rollback and canonical checkout adapter; superseded by expanded runs. |
| `m17-domain-history-second.log` | 156 tests, four errors: real HTTP requests exposed a `SimpleLazyObject` handling defect in fresh permission lookup. Fixed using the canonical user model manager. |
| `m17-domain-history-third.log` | 156 tests, one assertion failure: the OTP wrapper correctly adds stricter no-cache directives. The corrected test requires `private` and `no-store` without discarding the stronger directives. |
| `m17-domain-history-fourth.log` | 158 passed, zero skipped: real OTP/CSRF user forms and exports, AHPRA bulk action, no-reason denial, erased-account protection, PostgreSQL concurrent edits and migration reversal, retained government-ID and AHPRA regressions. Source fingerprint unchanged. |
| `m17-domain-history-migration-check.log` | No changes detected; unchanged source fingerprint. |

Two final regressions extend that cohort to cover the actual M8 finite remedy catalogue and qualification-verification flags without document retention. The clean committed-head run is recorded separately in `m17-domain-history-exact.log`; its SHA and outcome belong in the integration evidence register, rather than inferring acceptance from a source file or summing overlapping cohorts.

Reproduction from the checkout uses the project PostgreSQL settings and:

```text
python backend/manage.py test support core.test_admin_route_security \
  onboarding.test_gov_id_deletion \
  onboarding.test_verification_transitions.AhpraSupportCorrectionTests \
  onboarding.test_ahpra_desktop onboarding.test_ahpra_access \
  onboarding.test_review_183_fixes onboarding.test_review_183_repro \
  --settings=core.postgres_test_settings --keepdb --noinput --verbosity=1
```

Architecture checks found 127 module edges, 59 delayed edges and zero unapproved mutual pairs after integrating the review fix. The final committed checks rerun the architecture boundary and migration-drift gates.

## Remaining integration and acceptance

Root must review this slice and bind the M8/M13 canonical projections on the cumulative candidate. The existing generic request ledger remains supplemental for other domain administration; this slice does not label every domain's moderation action complete. Platform-admin lifecycle gating must be reconciled with the M13 paused/pending states, which intentionally preserve `is_active` for explicit account resumption.

Resolved templates/forms are exercised through Django's real test client, but visual browser screenshots are unavailable in this environment. No screenshot baseline was accepted. Hosted exact-head CI, all 18 milestones/379-answer final testing, staging deployment and backup/restore/rollback, physical devices and owner-only production actions remain outside this development slice. No production rows, charges, refunds, deployment or main-branch merge occurred.

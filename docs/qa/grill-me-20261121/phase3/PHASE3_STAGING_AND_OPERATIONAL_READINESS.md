# Phase 3 operational readiness

No deployment, provider action, staging account or production change performed.

A successful GitHub workflow is not a release to staging. Use the staging operator's exact deployment SHA and actual backend/web/worker/beat image identities plus migration state. A frontend update alone is insufficient. The repository's staging guide documents a production-data restore option; a separate database is not proof of synthetic provenance. For this trial use a verified synthetic-only environment, sandbox payment, captured test email/SMS, no real push destinations, explicitly isolated storage, known scanner state and documented run-scoped cleanup. If runtime or provenance cannot be established, keep the trial blocked.

Baseline hosted recovery proved candidate restore and rollback with synthetic PostgreSQL on `3b33d6a6`. Do not transfer that result to a successor or infer actual file-byte restoration or operator configuration. On the designated release confirm migration plan, restore populated synthetic data plus reviewed private file bytes, prove access and confidentiality without copying production files, and reconcile backups/worker restart and job execution. Physical device and provider proofs remain separate.

### Local 0017 pre-activation rehearsal

On a disposable PostgreSQL 16.2 UTF-8 cluster, the local refund candidate retained a populated synthetic payment, completed checkout and cancellation from billing migration 0016 through `0017_cancellation_bundle_refund` with both flags off. The new command table was empty; a reverse to 0016 was verified in that condition. A separately restored archive of the populated pre-0017 database retained the same payment amount, checkout and cancellation facts. This is evidence for an empty, disabled release migration only. Once real commands exist, disable the feature but retain the migrated ledger: reversing 0017 would remove its durable refund history. Staging provenance, provider/reconciliation, object storage and an operator-run populated rehearsal remain separate.

# Phase 3 operational readiness

No deployment, provider action, staging account or production change performed.

A successful GitHub workflow is not a release to staging. Use the staging operator's exact deployment SHA and actual backend/web/worker/beat image identities plus migration state. A frontend update alone is insufficient. The repository's staging guide documents a production-data restore option; a separate database is not proof of synthetic provenance. For this trial use a verified synthetic-only environment, sandbox payment, captured test email/SMS, no real push destinations, explicitly isolated storage, known scanner state and documented run-scoped cleanup. If runtime or provenance cannot be established, keep the trial blocked.

Baseline hosted recovery proved candidate restore and rollback with synthetic PostgreSQL on `3b33d6a6`. Do not transfer that result to a successor or infer actual file-byte restoration or operator configuration. On the designated release confirm migration plan, restore populated synthetic data plus reviewed private file bytes, prove access and confidentiality without copying production files, and reconcile backups/worker restart and job execution. Physical device and provider proofs remain separate.

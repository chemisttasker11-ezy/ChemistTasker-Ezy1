# Phase 3 operational readiness

This is engineering preparation and handoff evidence. Operational execution belongs to [Phase 4: Staging Trial and Release Acceptance](../phase4/PHASE4_STAGING_TRIAL_AND_RELEASE_ACCEPTANCE.md), as directed by the owner on 2 December 2026. Neither this handoff nor the Phase 4 name starts the trial or authorizes any release action.

No deployment, provider action, staging account or production change performed.

A successful GitHub workflow is not a release to staging. Use the staging operator's exact deployment SHA and actual backend/web/worker/beat image identities plus migration state. A frontend update alone is insufficient. The repository's staging guide documents a production-data restore option; a separate database is not proof of synthetic provenance. For this trial use a verified synthetic-only environment, sandbox payment, captured test email/SMS, no real push destinations, explicitly isolated storage, known scanner state and documented run-scoped cleanup. If runtime or provenance cannot be established, keep the trial blocked.

Baseline hosted recovery proved candidate restore and rollback with synthetic PostgreSQL on `3b33d6a6`. Do not transfer that result to a successor or infer actual file-byte restoration or operator configuration. On the designated release confirm migration plan, restore populated synthetic data plus reviewed private file bytes, prove access and confidentiality without copying production files, and reconcile backups/worker restart and job execution. Physical device and provider proofs remain separate.

### Local 0017 pre-activation rehearsal

On a disposable PostgreSQL 16.2 UTF-8 cluster, the local refund candidate retained a populated synthetic payment, completed checkout and cancellation from billing migration 0016 through `0017_cancellation_bundle_refund` with both flags off. The new command table was empty; a reverse to 0016 was verified in that condition. A separately restored archive of the populated pre-0017 database retained the same payment amount, checkout and cancellation facts. This is evidence for an empty, disabled release migration only. Once real commands exist, disable the feature but retain the migrated ledger: reversing 0017 would remove its durable refund history. Staging provenance, provider/reconciliation, object storage and an operator-run populated rehearsal remain separate.

## Marketplace public report preflight

The locally reviewed Next public ordinary-goods Report listing action uses the existing public report capability and its anonymous/signed-in behavior. An actual Chromium run through the Next proxy and an isolated HTTP fixture verified same-origin requests, CSRF forwarding, normal cookie presence for a signed-in visitor, no browser bearer, trimmed reason, and only the opaque reference shown. No real marketplace reports were sent.

Before pilot, verify how the designated ingress identifies anonymous clients at Django. The current Next proxy does not forward a trusted client address explicitly, and the existing backend report throttle may group multiple anonymous Next callers under its shared upstream address. Do not advertise per-person anonymous limits without proving isolation, and do not forward arbitrary browser-supplied IP headers as a fix. Signed-in and anonymous reporting, rate enforcement and moderator/provider handling remain staging observations.

A synthetic ordinary-goods safety scenario now exercises two listings for the same fictional model in different batches. Its subject is the affected listing only. An authorized reviewer records review and hides that listing using the existing audited operations; the lookalike batch stays public. The report endpoint still returns only the opaque receipt. The signed-in reporter's scoped notification says that a review was recorded, not whether an item was certified safe; anonymous reporters receive the receipt only. This is not automated recall matching, a public case status page, a regulator notification, or a claim about legal reporting deadlines. Use only synthetic items for acceptance.


### Named shift patterns: schema rollout boundary

The local named-pattern slice adds the private template table through additive `shifts.0008_shift_posting_template`, after `shifts.0007`, `client_profile.0115` and the configured user model. Install schema before routing traffic to the new app because existing final-account-erasure code now knows to remove that author's patterns inside its existing transaction. During an application rollback after users have saved patterns, retain the new table rather than reverse/drop their data. Old existing posting drafts and retained payments are outside this cleanup. Fresh local PostgreSQL exercised migration and soft erasure; it is not deployment, populated staging restore, or provider evidence.

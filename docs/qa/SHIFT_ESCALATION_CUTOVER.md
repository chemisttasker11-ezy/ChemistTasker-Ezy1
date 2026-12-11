# Shift escalation cutover

Automatic audience escalation is driven by Celery Beat and the worker on the
`notifications` queue. Shift-list and detail requests do not advance it. Do not
cut over with `--without-workers` or use that mode to accept timed escalation.

Before deploying this change, verify Beat and the worker on the running staging
release with a synthetic shift and sandboxed outbound integrations. Let the
five-minute schedule run without opening or polling any shift endpoint. Confirm
in worker logs and persisted state that the due shift advances, a future shift
stays unchanged, and the next scheduled run does not duplicate receipts.

Repeat after cutover. If either service is unhealthy or the due shift does not
advance, stop the rollout: restore worker service or roll back to the last
verified release with the read fallback. Do not rely on refreshing Shift Centre.

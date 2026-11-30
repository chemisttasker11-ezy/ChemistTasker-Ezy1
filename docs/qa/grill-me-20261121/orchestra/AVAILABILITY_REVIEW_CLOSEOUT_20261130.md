# Optional availability review — 30 November 2026

Owner criterion: GM-19-Q12 / row 248. Source commits `765ee14a` and `4ede1647`, integrated without replacing the existing availability or public Talent workflows.

The existing availability screen on Vite and Expo now has an optional last-updated/review panel. A worker explicitly confirms the reviewed schedule and may request a reminder after 7, 30 or 60 days, or no reminder. Last changed and last confirmed are distinct. The canonical online and encrypted-offline mutation paths record deletion time, so removing the newest or final slot cannot move the displayed change time backwards. Legacy rows fall back to their last saved timestamp.

The server hashes the current owned availability, checks the observed review version, and serializes confirmations with online/offline writes using the account lock. Exact interrupted retries retain their original timestamp and reminder; changed payloads or a stale schedule conflict. No reminder is scheduled by default. The existing alert catalogue owns optional app/email preferences, durable deduplication and retries. Current account, reminder version and schedule existence are rechecked at delivery and private receipt reads. Public Talent snapshots are not silently changed by a calendar review.

Both clients preserve an uncertain write payload, prevent duplicate activations, validate the returned account, and fence account/session/focus/unmount continuations. The private finite native destination is the current role's availability route.

## Observed checks

- PostgreSQL 16: **88 passed**, zero skips, unchanged committed source `765ee14a`, including the real duplicate-confirmation race, online/offline availability and the exact Celery task registry.
- Independent review found the deletion-timestamp issue; follow-up PostgreSQL **19 passed**, zero skips, unchanged source `4ede1647`.
- Actual Vite/Expo review handlers: **6 passed**. Existing native availability editing, deletion, encrypted offline and unsaved-change contracts: **32 passed**.
- Full Vite and Expo TypeScript and shared package build passed. Migration drift check on `765ee14a` reported no changes; the additive timestamp migration is included in the final integrated migration check.
- Initial verification retained one exact task-registry failure until the two intentional new schedule entries were named explicitly. No assertion or authorization check was removed.

Raw session evidence is anchored by `availability-review-pg-02.log`, `availability-review-pg-03.log`, `availability-review-clients-02.log`, `availability-review-parent-02.log` and `availability-review-migrations-02.log`. These are component/source-bounded checks, not physical-device or real-recipient delivery acceptance.

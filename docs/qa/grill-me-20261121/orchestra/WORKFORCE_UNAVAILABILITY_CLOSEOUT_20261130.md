# Pharmacy-specific unavailable windows — continuation closeout

Owner source: answer row 247 / GM-19-Q11 in `codex-handover/research/answers-all-379.txt`, and continuation checkpoint 02. Baseline: `040b466231cae8d44e4aec479150c173822a5fc7`. This extends existing availability and roster tools.

## Delivered behavior

Accepted, active full-time, part-time and casual pharmacy team members can record optional unavailable dates/hours for each pharmacy from My Roster in Vite and Expo. All-day and overnight intervals use the pharmacy timezone. The separate model does not change public positive availability, leave, existing assignments or another pharmacy's roster.

The private API takes the authenticated worker identity, verifies current team membership on each request, and exposes no colleague's rows to workers or managers. Managers receive a same-pharmacy conflict warning through the existing roster validator. Save retries normalize all-day input and deduplicate under a worker lock and a database unique constraint. Removal requires a confirmation in both clients. Pending writes are single-flight, offline writes are refused, failed entries remain editable, and keyed account/pharmacy scopes reject late responses.

## Light Senior Review

- Positive path: own-team create/read/delete, normalized all-day retry, explicit overnight boundaries, full positive availability plus an overlapping unavailable window.
- Negative controls: foreign pharmacy, non-member owner, pending/inactive/contact/locum membership, spoofed worker identity, revoked access, cross-worker reads/deletes, pharmacy-local past day and invalid times.
- Failure/race: actual PostgreSQL 16 two-thread duplicate creation produced exactly one row and one 201/one 200; Vite and Expo controls exercised confirmation, single-flight failed save, offline refusal and stale callbacks after unmount.
- Existing roster disclosure and worker availability suites remain green. No dependency or test baseline changes.

## Verification

Source-scoped runner logs under the orchestration evidence directory record opening/closing source digests and `unchanged=True`:

| Check | Evidence | Result |
| --- | --- | --- |
| PostgreSQL availability + roster contracts | `workforce-unavailability-02.log` | 25 passed |
| PostgreSQL complete new contract, including concurrent retry | `workforce-unavailability-03.log` | 10 passed |
| Migration state | `workforce-unavailability-migrations-01.log` | No changes detected |
| Shared transport + actual Vite/Expo component controls | `workforce-unavailability-clients-01.log` | 9 passed |
| Expo My Roster hydration/scope harness | `workforce-unavailability-parent-01.log` | 6 passed |
| Shared-core build, Vite and Expo TypeScript | `workforce-shared-build-01.log`, `workforce-web-types-01.log`, `workforce-mobile-types-01.log` | All passed |

No provider dispatch, deployment, live database migration, push or merge was performed by this lane. The migration is checked locally against isolated PostgreSQL. Native simulator/device visual acceptance remains a separate release gate.

# GM-19-Q01: regular hours with exceptional dates off

## Retained owner decision

Owner answer 237 in `codex-handover/research/answers-all-379.txt` is “Keep regular hours and allow dates off.” This closes the global-date exception gap recorded in `ANSWER_TRACE_131_260_20261130.md`. Pharmacy-specific unavailable windows remain a separate GM-19-Q11 preference.

## Delivered behavior

`UserAvailability.is_unavailable` represents a private whole calendar date off in the existing owner-scoped availability collection. Migration `talent.0014_useravailability_dates_off` follows `0013_availabilityreview_last_changed_at`. Existing rows remain positive availability. A conditional unique constraint allows one date-off row per user/date, while a check constraint prevents a date-off row from becoming recurring or requesting matching alerts.

The canonical serializer validates and normalizes dates off. Existing online and offline writes share the owner lock, idempotency receipts, deletion version checks, and last-changed timestamp. Availability review fingerprints include the negative flag, so a review of an older schedule cannot silently confirm a newly changed date off.

Matching and the actual availability-alert producer apply the same date-off override. Delivery rechecks it again if an alert was queued before the worker saved the date off. An overnight occurrence that enters a date off is excluded; a shift ending exactly at midnight does not consume the next day. Roster planning treats a date off as the existing availability warning. This does not create a leave record or cancel a confirmed booking.

The existing web and Expo availability screens now include real add, list, and confirmed-remove controls. Requests retain an exact retry identity after an uncertain network result, require a current owner read, and ignore stale handlers after focus/account changes. Existing regular-hours controls do not accidentally edit a date-off row, and calendar availability markers respect the exception.

The Vite, Next, and Expo Talent draft copiers use one shared projection. Explicitly copying saved availability omits dates off and overnight intervals that enter them. Previously published Talent posts remain independent snapshots; neither a private exception nor its notes are silently published or used to rewrite an existing post.

## Verification

- PostgreSQL: 119 tests passed across dates-off API/races, current availability API and ownership contracts, offline changes, review freshness, pharmacy-specific unavailability, actual opportunity delivery, and role-sensitive matching. Three date-off tests force real owner-lock interleavings for duplicate writes, a waiting stale review, and replayed offline identity. Source hash was unchanged for the run.
- Shared client tests: 24 passed, including six projection tests, twelve tests of the actual web/Expo dates-off components, and six existing review-component tests.
- Existing Expo availability parent/model suites: 33 passed, including positive-slot versus date-off identity and calendar coverage.
- Shared build and TypeScript checks passed for Expo, Next, and the Vite application (`tsc --noEmit -p tsconfig.app.json`).
- `makemigrations --check --dry-run` reported no changes. Import boundary/baseline checks and `git diff --check` passed.

This evidence covers local immutable source and synthetic test databases. Hosted workflow results, deployment, and device acceptance are separate gates. Package C, calendar synchronization, and paid-leave rules remain outside this slice.

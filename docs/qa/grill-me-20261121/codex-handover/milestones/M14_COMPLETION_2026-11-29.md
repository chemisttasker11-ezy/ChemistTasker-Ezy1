# M14 — notification completion (draft)

Dependency: M1 PR #272, exact starting head 3c6cb3868947e6ed3fd4aa7f5c94e7e96bee9865. Candidate work can proceed while the M1 light gates run; no merge or acceptance until the owner has approved M1 and the combined gates pass.

## Change list (decision 51, reminder slice)
- Outside workers only: 24h and 2h before committed assigned occurrences, based on frozen relationship/site/local start. Own staff remain on roster notices; pending/unpaid/expired/cancelled rows never qualify.
- Optional app/email Reminders category (default both on), same cross-device read state and important-first inbox. Worker-only scope, no sensitive body details; open the existing authorized booked-shift route. Web and Expo dynamic settings; Next follows the app's existing ownership of signed-in alerts.
- Idempotent five-minute scheduling, dedupe per assignment and mutually agreed start schedule, no post-start or late-confirmation reminder. Retire the deployed legacy hourly task as a no-op for one release. Retain retry/uncertain delivery policy.
- No new migrations expected for reminder scheduling. Document task name and beat cutover; test API settings, time zone/DST, overnight, cancellation, late confirmation, duplicates, notes-only and accepted start changes, and own staff vs outside tiers.
- Finish M14 mandatory catalogue/Next route and inbox visual/push/read-state acceptance; final exact head Full Senior Package plus local native and agy evidence.

My call: confirm or change: Reminders on by default for outside workers, no manager duplicate, retire legacy 12-hour reminders. No deployment or merge.

## Orchestra dependency reconciliation
Draft-only integration of M1 28a6e65806b2786185920702a4dc3b092fd8bd6f with M14 c42bc3d8d62b236cd06fe45473cc5fc5e2350913; common ancestor 3c6cb3868947e6ed3fd4aa7f5c94e7e96bee9865. The complete branch comparisons contain 11 and 10 changed paths respectively, with no overlaps. Preserve both parents, exact M14 application blobs and M1 occurrence/assignment changes. M14 prior serializer PG job 141241783104: 1047 tests OK, not proof of the combined head. No protected merge or release. Combined gates required.

## Decision 51 hardening
My call — confirm or change: exclude internal roster containers even if legacy rows contain an outside-worker engagement kind. Distinguish an absent pre-snapshot occurrences key from explicit empty/invalid modern occurrence data; fail closed rather than schedule against mutable slot time. Added positive existing outside/legacy and new negative regressions. No delivery setting changes. Hosted verification required.

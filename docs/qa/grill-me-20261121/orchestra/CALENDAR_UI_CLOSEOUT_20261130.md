# M11 calendar interface closeout

Mode: Light Senior Review. This client slice builds on the scoped calendar API from `f8d1a2eb` (local dependency `84cc22a4`) and the cumulative browser recovery from `86cd50e0` (local dependency `28dd3496`). The implementation is for Vite and Expo. The integration lead owns the independently tested calendar backend and its migration, permission and concurrency evidence.

## Delivered behavior

Both calendar selectors now load the server's calendar scopes. Confirmed booked workers can open their permitted pharmacy calendar without an accepted staff membership. Their screen states the working days, filters other days and birthdays, and offers no event, note, completion, staff-directory, history or daily-workforce access. An empty scope has an explanation; failed authority reads have a retry.

The server's separate capability flags govern events and history, work notes and completion, and the named daily workforce overview. A communications manager can therefore use calendar history without receiving roster details. The existing note assignee checks remain in addition to the server capability. Account, session and authority changes replace the scoped content; a scope refresh hides its private data and disables writes until the access check resolves. Revocation and failed checks clear the old content. Delayed reads and native confirmation callbacks cannot restore or write through a previous account or pharmacy screen.

The daily overview shows server-calculated available staffing, roster and confirmed bookings, approved leave, cover, events and work notes for the selected date. Times use the pharmacy timezone. The client labels the authoritative values rather than recalculating staffing or availability. It rejects a response for another date or pharmacy and supports empty, loading, failure and retry states.

Calendar history shows creates, updates, deletions and completion changes, including each recorded before-and-after field. Deleted items retain their last recorded title and values. Older pages append without duplicating entries; a failed older page can be retried without discarding the pages already read. A forbidden response clears history and rechecks current scope. The shared presentation helper renders plain text and infers no access rights.

## Executed verification

| Check | Observed result |
| --- | --- |
| Built Vite calendar journeys | 6 passed, zero skipped |
| Native calendar component/hook, scope and existing request-budget controls | 12 passed, zero skipped |
| Shared TypeScript build | Passed |
| Full Vite application TypeScript | Passed |
| Full mobile TypeScript | Passed |
| Vite production build | Passed |
| Independent integration-lead source review | PASS; no blocking findings |

The browser group retains all three existing wire tests: recurring event payloads with null all-day times; work-note boolean, assignee and recurrence payloads with a retained editor after a backend 400; and recurring note completion using the base ID and occurrence date. The three new journeys cover booked-worker read-only scope, daily overview plus deleted history and retry, communications-only scope without workforce reads, and revocation while an old daily response is held.

Five new native tests execute the actual scope gate, operations panel and calendar screen through the repository's hook harness. They cover booked-day controls and negative API assertions, account replacement with held responses, a delayed delete confirmation after a pharmacy change, daily/history retry and revocation, and date/target mismatch rejection. The two existing scope tests and five existing request-budget/hub controls also passed. This is executed JavaScript/TSX evidence, separate from physical-device acceptance.

The first native run reported 10 passes and 2 failures because the harness joined adjacent JSX text nodes without normalizing whitespace. Its output is retained. Only the test text helper was corrected; the negative old-count assertion was made stronger, and the final run passed all 12.

The integration lead separately reported 98 PostgreSQL calendar tests passing with zero skips on backend source `ca72ec2b`, with evidence `b2e67360`. This client report does not relabel those tests as a locally rerun backend suite.

## Reproduction and evidence

```sh
npm run build --prefix shared-core
node frontend_web/node_modules/typescript/bin/tsc --noEmit -p frontend_web/tsconfig.app.json
env -u NODE_PATH node frontend_mobile/node_modules/typescript/bin/tsc --noEmit -p frontend_mobile/tsconfig.json
env -u NODE_PATH node --test frontend_mobile/scripts/calendar-operations.test.cjs frontend_mobile/roles/shared/calendar/calendarScope.test.mjs frontend_mobile/scripts/calendar-request-budget.test.cjs
```

Build Vite with the repository's hermetic API/public-origin environment, then run `calendar-wire.spec.mjs` and `frontend-calendar-operations.spec.mjs` using the canonical Playwright runner from `frontend_web/e2e`. Local execution used one worker and Chromium 153.0.8010.0, with the same executable limitation already recorded in the browser recovery reports. The preview server and test process shared a process tree because this environment isolates network namespaces between tool processes. The repository's hermetic test exclusion and screenshot gates were unchanged.

`evidence/calendar-ui-20261130` contains the outputs, explicit silent typecheck outcomes and tested-source SHA-256 hashes. The manifest lists commands, dependency commits and output normalization. The native CI command should explicitly include `scripts/calendar-operations.test.cjs`; browser spec discovery includes the new file automatically.

This slice is ready for cumulative integration. Full integrated browser results are recorded separately against their own immutable source, and neither physical-device/provider acceptance nor final A+B release approval is implied.

# Expo attendance review routes (local synthetic runtime)

Run from `frontend_mobile` with the workspace's Expo and Web E2E dependencies:

```sh
CT_CHROMIUM_PATH=/path/to/chromium \
CT_ATTENDANCE_REVIEW_EVIDENCE=/optional/local/receipt/directory \
node scripts/fixtures/attendance-review-route/check.mjs
```

If dependencies resolve outside the checkout (for example, worktree symlinks), point
`CT_ATTENDANCE_REVIEW_FIXTURE_WORKSPACE` to their common workspace root.
`CT_ATTENDANCE_REVIEW_FIXTURE_PORT` defaults to 4487. To reproduce the original
contradictory state, copy the fixture to the pre-change checkout and pass `--baseline`.

The fixture mounts the real Expo route wrappers and branded UI on React Native Web
using synthetic manager and pharmacy context. Its transport accepts only the expected
read endpoints; external requests and mutation attempts fail the test. Actual installed
native application, live backend, and staging writes are outside this proof.

The visual direction is calm and decisive: preserve ChemistTasker's navy headings,
Outfit and Inter, violet actions and amber status, but give the manager one truthful next
step. Matched compact controls show why the full pharmacy-local time now reflows
rather than truncates. No additional motion or dependencies were introduced.

The actual exception direct entry also mounts in this harness. Run
`npm --prefix ../shared-core run build` and then
`node scripts/fixtures/attendance-review-route/check-exception.mjs` with the same
environment options. A single scenario can be selected with
`CT_ATTENDANCE_EXCEPTION_CASE`: `healthy`, `evidence-failure`, `missing`,
`local-denied`, or `pending-denied`. This proof checks a matching pharmacy's
pending record and timeline, a retry after an unavailable timeline, and normal
missing or denied states. It does not submit a decision or claim an app link
into the exception entry.

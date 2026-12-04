# Rating receipts — web, native and authenticated notification navigation

Mode: Light Senior Review. Continuation baseline: `30facc8bf663f983959ac373a7c3810d45ff3473`, PR #280. This slice builds on rating producers and the server-authoritative receipt endpoint from `fe7b81ad` (local cherry-pick `88ec1f57`). It complements owner-answer row 292 and the backend rating-notice evidence. It does not approve all A+B work, native devices, providers, appearance, merge or deployment.

## Delivered behavior

- Vite `/dashboard/ratings` and native `/ratings` show the current account's received reviews. An explicit positive `pharmacy_id` selects a pharmacy receipt whose authority is checked by the existing receipt API. The clients never send a different worker target.
- Both clients show stars, comments, update dates, pagination, rating totals and aggregate repeat-work answers. They do not expose an individual private repeat answer or private block state. Empty results and failed requests have explicit UI; retry is available.
- A change of account, session, pharmacy or recorded membership/administrator authority remounts the receipt state. Refresh clears former feedback before issuing the request. Late previous-scope responses, target mismatches and revoked access cannot restore the former receipt. Vite refocus/online events and native screen focus recheck the server. A 403 clears feedback and offers the existing access-review journey.
- Vite uses a direct protected route, because the shared workspace shell normalizes missing or invalid pharmacy selectors to its current workspace. That behavior is unsuitable for an explicit receipt target. The receipt retains authentication protection and provides a return-to-dashboard link.
- Native inbox taps recognize the three rating notification kinds and reconstruct only a canonical self/pharmacy receipt path. Invalid recognized rating notices cannot fall through to unrelated calendar or chat navigation. All five persona push listeners defer rating notices to one root listener, also covering delegated-admin and root screens.
- The root listener subscribes before reading Expo's retained last response after authentication restoration. It verifies the notification ID through the existing current-account `GET /alerts/{id}/` authority and uses the stored destination. Session/account/ID keys suppress duplicate live/retained delivery. Navigation respects unsaved-form confirmation, cancellation permits retry, and session change or unmount invalidates delayed work. It clears only the retained response it actually handled, leaving an unrelated newer response intact.
- The new shared `getAlertById` operation validates its ID and requests the account-owned detail without HTTP caching. The backend route already existed; no new permission grant or permissive endpoint was added.

## Verification

| Check | Observed outcome |
| --- | --- |
| Actual built Vite browser receipt journeys | 4 passed, zero skipped |
| Actual native receipt, inbox, retained-push and root-auth harness | 15 passed, zero skipped |
| Existing native billing and notification controls | 32 passed, zero skipped |
| Shared receipt and alert-detail transport contracts | 11 passed, zero skipped |
| Real PostgreSQL current-account alert detail | 1 passed, zero skipped |
| Shared build; full Vite and native TypeScript | Passed |
| Vite production build | Passed |
| Independent source review by backend-recovery lane | PASS for this slice; source review, not device acceptance |

The browser tests exercise a real rendered production build with synthetic API fixtures: notification-to-own receipt and read receipt, pagination failure/retry, successful pharmacy access followed by revocation, malformed and ambiguous selectors issuing no request, and a held previous-pharmacy response released after query-only scope change. Native tests execute the production components and navigation callbacks using the established scheduler harness, including restored authentication, foreign retained alerts, live/retained duplication, cancellation retry and session/account/unmount fences. They are not an emulator or physical-device run.

The PostgreSQL test exercises the existing real HTTP endpoint and database ownership filter: an own alert returns its stored destination, another account's alert is 404, an anonymous request is rejected, and detail retrieval changes neither alert's read state. The backend producer/receipt suite's separate 74-test result remains in its own evidence; these counts must not be added to older package totals as though all were unique tests.

## Reproduction

From repository root with pinned dependencies installed:

```sh
npm run build --prefix shared-core
npm run test:ci --prefix shared-core -- src/alertDetail.test.ts src/receivedRatings.test.ts
env -u NODE_PATH node --test frontend_mobile/scripts/received-ratings.test.cjs frontend_mobile/scripts/auth-root-shared-aliases.test.cjs
env -u NODE_PATH node --test frontend_mobile/scripts/billing-notification-routing.test.cjs frontend_mobile/scripts/m4-notifications.test.cjs
node frontend_web/node_modules/typescript/bin/tsc --noEmit -p frontend_web/tsconfig.app.json
env -u NODE_PATH node frontend_mobile/node_modules/typescript/bin/tsc --noEmit -p frontend_mobile/tsconfig.json
```

Run `npm test -- frontend-ratings.spec.mjs --workers=1` from `frontend_web/e2e` for the canonical browser build/preview/test runner. It supplies synthetic local API roots and the expected cross-origin public-site root. With configured synthetic PostgreSQL settings run `manage.py test notifications.test_rating_receipt_navigation --settings=core.postgres_test_settings --keepdb --noinput -v2`, or use the committed disposable PostgreSQL runner with that test target.

The local host is Node 24; CI pins Node 22. Functional browser checks used Chromium 153.0.8010.0 because the exact Playwright-pinned download was unavailable in this workspace. The separate Windows golden-image gate remains unchanged. No web-security bypass, screenshot masking or test deletion was used.

## Failed runs retained

The first browser run passed three journeys and failed the invalid-pharmacy selector control. A focused diagnostic reproduced the shared workspace shell substituting its active pharmacy, which could redirect a receipt to an unintended target. Moving this page to its own protected route fixed that production behavior; the original negative selector assertions remain.

New-test fixture corrections were also recorded: the alert model's existing enum is `ALERT`, not `SYSTEM`; the shared transport passes a URL object to fetch, so its test compares the canonical URL string and separately asserts bearer credentials and no-store caching. A final TypeScript check rejected a non-existent `User.pharmacies` field; the remount key now uses the real role, membership and administrator fields. These failures were corrected, then the affected checks were rerun. Earlier outputs are retained in the evidence directory.

## Portable evidence and remaining acceptance

`evidence/ratings-receipt-20261130` contains synthetic outputs and SHA-256 hashes for tested source and evidence. Its manifest states commands, outcomes and output normalization. This targeted slice is ready for cumulative integration review. Full integrated browser execution is recorded separately after the UI commit is applied to the latest root candidate. Real provider delivery, app cold-start on physical devices, Windows appearance approval and final Full Senior Package Testing remain distinct gates.

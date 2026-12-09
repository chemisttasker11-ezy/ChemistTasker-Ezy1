# Owner and organisation notification receipt fixture

Run `node frontend_mobile/scripts/fixtures/notification-receipt-route/check.mjs` after installing the existing Expo, Shared Core, Vite and Playwright dependencies. Set `CT_CHROMIUM_PATH` to an installed Chromium binary and `CT_NOTIFICATION_RECEIPT_EVIDENCE` to a screenshot directory. The local server defaults to port 4612; use `CT_NOTIFICATION_RECEIPT_PORT` to change it.

Mounts the actual owner and organisation Expo wrappers and the existing Pill rewards destination on React Native Web. Expo navigation, authentication identity and remote transport are simulated; all in-app requests use the shared client and the loopback fixture asserts only listed read requests, never real account or business writes. `--baseline` runs the equivalent historical temporary error/no-change healthy controls. This is not installed-device or physical screen-reader acceptance.

## Role Pill ledger continuity

Run the same fixture with `node frontend_mobile/scripts/fixtures/notification-receipt-route/check-role-pills.mjs` to mount the owner, organisation, and admin Pill routes, including the pharmacy-addressed admin wrapper. Rights and amounts here are synthetic responses from the same personal ledger endpoints; the admin pharmacy label does not confer a pharmacy balance or authority. It checks pending/denied reads, keyboard Retry, sign-in/dashboard recovery, and same-screen identity or pharmacy changes including deliberately delayed old responses. All requests are audited read-only, with external requests aborted. It neither purchases pills nor establishes native-device coverage.

## Shared inbox entry and read recovery

Run `node frontend_mobile/scripts/fixtures/notification-receipt-route/check-inbox-entry.mjs` for the root, Explorer and Other Staff inbox routes. `CT_NOTIFICATION_RECEIPT_CASE` selects a scenario for a standalone browser run. The root route checks pending versus confirmed empty, sign-in and the production return-path sanitizer. Explorer checks an account transition before and during a held read. Other Staff checks retry and older-page errors without discarding the current page. Synthetic rows are already read; the fixture refuses any mutation, network provider or external origin. It does not establish full sign-in, native-device or installed-device acceptance.

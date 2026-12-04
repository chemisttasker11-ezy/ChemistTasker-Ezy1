# Wave 36 | Received-invoice status and focus continuity

Follow-up to the independent Wave 35 findings; preserves the previous sourced behavior and palette. In actual RNW at 320 and 390, the baseline session rotation lacked visible read feedback, cold retry removed the active keyboard control while pending, and a denied collection left an inert search field.

- During a safe account/session read, display “Loading received invoices” and a short polite status, with no other account's records or search. Received is still a normal section tab. Retain the healthy title hierarchy, violet accents and invoice cards.
- Drop search when a read yields no searchable data because of denial or a cold outage; leave successful and stale-with-rows search unchanged. Denial shows its real reason, with no guessed access path, retry, or invoice action.
- The user can Tab naturally to Reload. During a manual request the same keyboard control remains stable/re-activation cannot produce another GET. It keeps focus after another failure; upon success it moves to the refreshed list heading, or to the denial heading if access is refused. Respect a user who already moved focus. RNW must not insert/remove the RefreshControl wrapper on read state transitions, because that changes the scroll-content parent and destroys other focused controls; while stale/denied Web has no refresh handler, and native still has its existing enabled/absent behavior. Invoice deep-link focus stays the dialog's responsibility.
- Applies established design-system surfaces/type, Impeccable loading/error distinction, Expo/Vercel data and platform input patterns, and keyboard continuity in the existing senior testing approach. No finance authority, payment action, automatic write, or broader visual redesign changed.

## Rendered evidence, 320×900 and 390×900
Fixture compiles the product route with React Native Web and Paper, with local synthetic data and Expo adapters. Before and after use identical account, viewport, light theme, and data each time. Key paired screenshots: `rotation-pending`, `retry-origin`, `retry-pending`, `retry-repeat-failure`, `retry-recovered`, `denied`. Candidate `moved-focus` records staying on Existing tools after the user Shift+Tabs during a pending read. Visually inspected the actual 320 denied before/after, 320 rotation status, and 390 recovered keyboard heading. Healthy and rotation-ready snapshots show unchanged visual composition. Browser assertions establish real active element/role, repeated cold failure, duplicate keyboard activation suppression, old account read ignored until session identity publication, and allowed fresh read not yet a consequential operation. No synthetic write, external call, page error, or overflow. Candidate scoped axe runs for rotation pending and denial at both widths have no violations. See `{before,after}/checks-*.json` and `image-parity.txt`.

## Rerun and boundaries
```
node --test frontend_mobile/roles/shared/invoices/{financeScopeIsolation,receivedInvoicePolicy}.test.mjs frontend_mobile/scripts/{finance-workspace-states,finance-revision-history,horizontal-tab-consumers,m4-finance,auth-startup,gm01-auth-clients,invoice-pdf-auth}.test.cjs
```
111/111 focused contracts passed and isolated Expo TypeScript exited 0. Extract `fixture.tar.gz` in different scratch folders for the two source checkouts, using installed product dependencies and a local Chromium and axe-core:
```
CT_BASELINE=1 CT_PRODUCT=/path/to/baseline CT_EVIDENCE=/absolute/output/before bash ./run.sh
CT_PRODUCT=/path/to/candidate CT_EVIDENCE=/absolute/output/after CT_AXE=/absolute/axe-core/axe.min.js bash ./run.sh
```
Exact Git source/tree stamps are in `source.txt`. This is a real rendered RNW check, not installed iOS/Android, hardware keyboard on device, assistive-technology speech output, dark-mode, whole-app, or provider/payment acceptance. No hosted workflow was initiated.

# Mounted Expo Talent role handoffs

Run `CT_CHROMIUM_PATH=/path/to/chromium node frontend_mobile/scripts/fixtures/talent-role-route/check.mjs` with the mobile, shared-core and Web E2E dependencies installed. Optional `CT_TALENT_ROLE_EVIDENCE` writes captures. `--baseline` is the old-code control for the false empty state after 503.

The actual role wrappers, Talent Board, cards, pitch editor, eligibility logic and Shared Core transport run in Chromium. Expo Router, native icons/date controls, local storage, authentication and the remote API are narrow fixture seams. Every network call is checked against the selected synthetic account; business mutations and external requests fail the check. The editor tests only entry, ready state and Cancel, not publishing, offers, bookings, reports or payments. Browser screenshots are scope receipts, not approved design baselines or native/device acceptance.

Set `CT_TALENT_ROLE_CASE=otherstaff` for four cases on the exact Other Staff routes: keyboard opening of the named Board action, direct publish editor entry and Cancel, blocked publishing with a public profile destination, and a legacy Interests link that keeps its parameters. The role is distinct from Pharmacist; no bookings, publishing or data changes occur.

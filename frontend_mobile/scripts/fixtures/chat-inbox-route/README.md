# Exact Expo inbox route recovery

Run the loopback fixture with existing Expo, Vite and Playwright dependencies:
`node frontend_mobile/scripts/fixtures/chat-inbox-route/check.mjs`.
Set `CT_CHROMIUM_PATH` for a local Chromium binary, `CT_CHAT_INBOX_PORT` for the local server and `CT_CHAT_INBOX_EVIDENCE` for matched captures.

This mounts the actual Admin, Organisation, Other Staff, Owner, Shared, Pharmacist and Explorer inbox route modules, inbox, sidebar and Shared Core read client in React Native Web. Each synthetic account sees a temporary room-list failure, one keyboard retry, and then its own successful empty-list or synthetic team result. The retry must repeat the identical synthetic room-list request for that account. Set `CT_CHAT_INBOX_PROFILE` to an alias such as `admin` to run only that mounted route. The shared fixture uses a separate Other Staff account. No inbox message is provided or opened. At 320px and enlarged text the filter row must fit the viewport, and the Shifts filter must remain keyboard-operable without another GET. `--layout-baseline` expects the older compact layout to overflow.

Only the loopback module server and three allowlisted synthetic GET paths are used. Push, unopened modal controls, session and native navigation are seamed; all network outside the loopback build is blocked. This does not test live authentication, push, chat detail, or installed devices.

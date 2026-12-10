# Admin More route fixture

Mounts the existing Expo Admin More route, its MoreScreen and RecentActivity components, and the received invoice route in React Native Web. Navigation chrome, session and admin workspace selection are synthetic; Shared Core sees only the explicitly tracked read-only fixture transport.

Run `CT_CHROMIUM_PATH=/path/to/chromium node frontend_mobile/scripts/fixtures/admin-more-route/check.mjs`. Requires Expo, Shared Core, Vite and Playwright dependencies already installed. Optional environment: `CT_ADMIN_MORE_EVIDENCE`, `CT_ADMIN_MORE_PORT`, `CT_ADMIN_MORE_WORKSPACE` (for linked dependencies), `CT_ADMIN_MORE_PROFILE` (isolate one browser profile under load). No full device, native router, role rehydration or installed-device acceptance.

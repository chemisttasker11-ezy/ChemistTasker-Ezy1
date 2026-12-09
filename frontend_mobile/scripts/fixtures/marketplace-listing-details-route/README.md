# Marketplace listing detail recovery

Run `node frontend_mobile/scripts/fixtures/marketplace-listing-details-route/check.mjs` with existing Expo, Shared Core, Vite and Playwright dependencies. Use `CT_CHROMIUM_PATH` for a local binary, `CT_MARKETPLACE_DETAILS_FIXTURE_PORT` for an isolated loopback port, and `CT_MARKETPLACE_DETAILS_EVIDENCE` for captures. If resources are limited, use `CT_MARKETPLACE_DETAILS_ID=stand` or `private-stand` and optionally `CT_MARKETPLACE_DETAILS_SCENARIO=healthy`, `retry` or `gone` to split profiles.

This mounts the actual public ordinary item and signed-in personal draft detail route files, existing Paper theme, and GET-only Shared Core transport. It covers held loading, transient-service failure, one same-resource keyboard retry, and an actual local route return when unavailable. Fixtures provide no catalogue photos, live sessions, payment, real people, shipping details, writes, or hosted requests. Native modals are inert seams, not installed-device or full marketplace journey proof.

`--baseline` expects the pre-fix 503 to falsely claim the listing is missing; healthy captures are comparable between both revisions.

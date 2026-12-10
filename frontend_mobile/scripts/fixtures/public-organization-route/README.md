# Public organisation route recovery

Run `node frontend_mobile/scripts/fixtures/public-organization-route/check.mjs` with existing Expo, Shared Core, Vite and Playwright dependencies. Use `CT_CHROMIUM_PATH` for a local browser, `CT_PUBLIC_ORG_PORT` for loopback, `CT_PUBLIC_ORG_EVIDENCE` for matched captures, or `CT_PUBLIC_ORG_CASE` to select one profile.

The real Expo organisation profile and Explore destination mount in React Native Web with the existing Paper theme. It exercises a service outage followed by one held same-slug keyboard retry, separate definitive 404/410 profiles with working Explore exit and no retry, and a healthy profile with a synthetic local cover. `--baseline` expects the old raw transport copy and a useless retry on 410. The fixture supplies only anonymous GETs through Shared Core and blocks all external requests. The QR and share controls are not activated. No real data, credentials, writes, installed-device, or destination-route coverage.

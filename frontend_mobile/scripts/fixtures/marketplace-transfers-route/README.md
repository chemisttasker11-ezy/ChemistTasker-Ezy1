# Expo Marketplace internal transfers: read and retry

With the Expo, Shared Core, Vite and web E2E Playwright dependencies installed,
run `node frontend_mobile/scripts/fixtures/marketplace-transfers-route/check.mjs`.
Optionally set `CT_CHROMIUM_PATH` for a local Chromium binary,
`CT_MARKETPLACE_TRANSFERS_FIXTURE_PORT` to override port 4512, and
`CT_MARKETPLACE_TRANSFERS_EVIDENCE` for matched screenshots. The
`--baseline` mode reproduces enabled Next on the unpatched source.

The actual Expo page, Paper theme, and Shared Core list client are mounted in
React Native Web. A synthetic signed-in owner fixture serves only GETs:
first page, held second-page 503, successful same-page retry with a confirmed
empty response, then Previous back to the first page. The route rejects all
other transport and never performs a transfer action. It covers 390px and 320px
with enlarged text, and does not substitute for installed-device acceptance.

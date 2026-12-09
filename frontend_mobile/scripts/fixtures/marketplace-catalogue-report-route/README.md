# Expo catalogue suggestions and listing report route checks

Run `CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/marketplace-catalogue-report-route/check.mjs` from frontend_mobile. Optional `CT_MARKETPLACE_CATALOGUE_REPORT_EVIDENCE` saves local screenshots.

Actual Expo catalogue and report route modules mount under React Native Web at 320 px / 140% text. Synthetic report shows no form for invalid, denied, unavailable, or wrong-listing reads, and uses the same public GET on temporary-failure retry before the unsent entry. An old session response cannot appear after a switch. Catalogue returns to actual Marketplace from guest or denied/restricted states, only admits the editing form after confirmed seller context, and retries the same options and proposals reads. Guest sign-in is a verified action label only, not an authentication exercise.

No report or proposal is sent. No staging, production, device, permission, upload, moderation, identity action or full journey is tested. Only synthetic GETs are allowed; the real Marketplace Browse route is mounted for the recovery destination.

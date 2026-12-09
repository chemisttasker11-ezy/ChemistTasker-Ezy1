# Expo pharmacy overview route fixture

From a checkout with locked Expo and Web/e2e dependencies, run:

```sh
CT_PHARMACY_EVIDENCE=/tmp/pharmacy-evidence node frontend_mobile/scripts/fixtures/pharmacy-details-route/check.mjs
```

Optionally set `CT_CHROMIUM_PATH`, `CT_PHARMACY_PORT` or `CT_PHARMACY_CASE` (a scenario or `role:scenario`). The same fixture on the preceding source with `--baseline` captures all three healthy role entry points plus the original no-retry outage and switched pharmacy overwritten by a late result.

This mounts the current Owner, Organisation and Admin Expo route exports with the actual Shared Core transport and shared pharmacy UI on React Native Web. Browser-overridden GETs use exact synthetic pharmacy IDs, credentials and responses. Platform chrome and navigation are seamed; the back action verifies the destination URL, not the destination screen. This does not exercise mutations, backend access policy, platform-specific UI or installed-device acceptance.

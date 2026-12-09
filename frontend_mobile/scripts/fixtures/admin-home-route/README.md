# Expo delegated admin Home

Run this fixture from `frontend_mobile`:

```sh
CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/admin-home-route/check.mjs
```

Optionally set `CT_ADMIN_HOME_CASE` to `retry`, `late-site` or `comms-only`, and `CT_ADMIN_HOME_EVIDENCE` to a local screenshot directory.

All three cases mount the actual `app/admin/index.tsx` module and branded Home components, at 320 px and 140% text. The retry case exercises the scoped owner-dashboard read failure and keyboard retry, preserving the pill card and re-reading only the current pharmacy's shift counts. The late-site case holds that read while switching to a new synthetic pharmacy and verifies that the previous pharmacy's counts cannot overwrite the new pharmacy's counts. The communications-only case checks the Home action and absence of roster controls and requests.

The navigation seam checks the precise posting and Hub destination pointers; it does not mount either destination. Transport returns disposable in-memory responses to an exact, GET-only allowlist. The session, workspace selection, navigator, status bar and native services are seamed. No posting, account conversion, authorization change, real records or installed-device acceptance.

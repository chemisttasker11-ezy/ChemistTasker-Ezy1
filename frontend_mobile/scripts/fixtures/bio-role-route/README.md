# Expo profile bio route fixture

From a checkout with the existing Expo and Web/e2e locked dependencies:

```sh
CT_BIO_EVIDENCE=/tmp/bio-evidence node frontend_mobile/scripts/fixtures/bio-role-route/check.mjs
```

Optionally set `CT_CHROMIUM_PATH` for an existing Chromium binary, `CT_BIO_PORT` for an unused loopback port, or `CT_BIO_CASE` to a scenario or `role:scenario`. The same fixture can be copied to the preceding commit and run with `--baseline` to capture healthy forms and reproduce the original false-editable outage and stale draft after switching users.

This mounts the actual Explorer, Pharmacist and Other Staff Expo route exports with React Native Web and Shared Core. Auth lifecycle, document picking, navigation and HTTP use disposable fixtures. The HTTP seam checks the role path, credentials, method and existing PATCH payload; no data leaves the browser fixture. The profile-exit assertion checks the destination, not the target screen. Pharmacist Indemnity Cover renders in the healthy view; this does not test the cover form's own edits. The fixture is scoped browser evidence, not installed Android/iOS acceptance.

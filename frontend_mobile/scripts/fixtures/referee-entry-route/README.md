# Expo reference entry and recovery

From `frontend_mobile`:

```sh
CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/referee-entry-route/check.mjs
```

Optional `CT_REFEREE_ENTRY_EVIDENCE` writes screenshots locally; `CT_REFEREE_ENTRY_CASE` narrows a rerun to a scenario. The fixture mounts the exact questionnaire and decline route modules using React Native Web at 320 px and 140% text. It verifies eligible GET retry, unsubmitted form/decline confirmation, unavailable link recovery into the real unsent Contact form, and authenticated-link login routing/denial controls. The sign-in control records the exact destination; it does not mount or perform sign-in. Malformed links make no read. Contact receives no invitation details or prefilled information.

The shared transport only accepts in-memory reads for synthetic values and asserts public requests omit credentials. No real identity data, sending, decline submission, logout, external transport or installed-device testing occurs.

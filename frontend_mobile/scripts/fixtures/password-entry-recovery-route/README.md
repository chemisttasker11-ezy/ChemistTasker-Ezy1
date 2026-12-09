# Expo password entry recovery

Mounts the actual Reset password, Forgot password and Login route content in Chromium with React Native Web, original auth layout, gradient and form controls. The missing-link entry has no values in it, and the fixture never enters or submits any form. Credential, provider and transport functions are inert or fail closed; only the loopback fixture assets can be fetched.

```sh
CT_CHROMIUM_PATH=/path/to/chromium \
  CT_PASSWORD_ENTRY_EVIDENCE=/tmp/expo-password-entry-evidence \
  node frontend_mobile/scripts/fixtures/password-entry-recovery-route/check.mjs
```

Existing Expo, Web and E2E dependencies are required. Omit `CT_CHROMIUM_PATH` for Playwright's browser. Use `CT_PASSWORD_ENTRY_PORT` for a different loopback port. If existing dependency symlinks resolve out of the checkout, `CT_AUTH_RECOVERY_WORKSPACE` can explicitly allow that local dependency directory. Run `--baseline` with parent product code to observe the misleading incomplete-link form and capture the unchanged Forgot password card. The new request-link CTA is exercised by keyboard at 320px with 140% text; the existing footer to sign-in is exercised by pointer. This proves UI navigation only, not a reset submission, email delivery, sign-in, physical device, or full J01 acceptance.

Use `--welcome-register` for the signed-out root and welcome entry with keyboard role selection, the actual registration screen, synthetic public legal-manifest failure/retry, and Back/Sign in navigation. The mounted app keeps its real branding, image and reduced-motion fallback. The only allowed data operation is a credential-free in-memory GET using Shared Core's public legal transport; the test never types credentials, accepts terms, opens a legal link or provider, or submits a registration or sign-in. It does not verify native motion, device rendering or account creation.

Use `--verification` for the exact Expo email and mobile verification entries at 320 px / 140% text. The email cold-entry uses a fictional address and an incomplete two-digit input, refuses both incomplete states locally, and opens the real Login page by keyboard. Mobile profile cases prove incomplete required fields cannot request SMS and map Back to the correct Pharmacist or Other Staff profile without logout (profile destination pointer only). Two held mocked sends resolve in memory after a synthetic account change, covering request and resend separately without putting old notices or code inputs on the new account. No OTP verification, message, actual account mutation, authentication, profile rendering, or installed-device evidence is claimed.

# Shared shift sign-in route evidence

Run from `frontend_mobile`:

```sh
npm --prefix ../shared-core run build
CT_CHROMIUM_PATH=/path/to/chromium CT_SHIFT_SIGNIN_EVIDENCE=/tmp/shift-signin node scripts/fixtures/shift-signin-route/check.mjs
```

The browser mounts the actual Expo shared link, Login, pharmacist shift detail, and Public Shift Board modules on React Native Web. Lightweight navigation only consumes application-requested route changes; it does not decide where to send the user. The sandbox supplies in-memory credential completion for a verified pharmacist and the real Shared Core facade over a synthetic transport. All external browser requests fail the run. Vite supplies the fixture-native seams and imports the original PNGs rather than substituting artwork. No physical device, real session/provider/credential, Expo root/router integration or biometric/OTP/CAPTCHA are covered.

The board cases also check a confirmed empty list, exact Refresh and Retry reads, malformed and unavailable responses, and clearing search and role together without dropping the selected organisation. A held earlier response verifies it cannot replace the latest results.

The Apply sheet coverage uses mobile Chromium touch at 320 CSS px with normal and simulated 200% text, and a 390 px normal-text control. It checks untruncated board and slot text, both guest actions on screen without scrolling the sheet, and the exact shift/referral parameters on the actual Login screen. A shorter 390 px large-text profile checks keyboard handoff from Create account to Sign in.


To run only the signed-in application cases, add `CT_SHIFT_APPLICATION_ONLY=1` to the same command. The mounted Public Board hands off the selected listing to the actual pharmacist or other-staff detail wrapper. The test holds the application write to check that repeat taps are disabled, then demands the exact shift and whole-shift payload. A synthetic outage permits a deliberate retry without claiming success. After success, a full document revisit reads the authenticated synthetic interest rather than reusing optimistic screen state. An ineligible pharmacist cannot send, and the Explorer wrapper verifies that denied Community detail has no Apply control and routes to the account-upgrade destination. This does not prove live Django persistence, physical devices, multi-date selection, or that the upgrade screen itself is usable.

### Explorer Shift Centre (read-only)

```sh
npm --prefix ../shared-core run build
CT_CHROMIUM_PATH=/path/to/chromium CT_SHIFT_SIGNIN_EVIDENCE=/tmp/explorer-centre node scripts/fixtures/shift-signin-route/explorer-centre.mjs
```

This mounts the real signed-in Explorer Shift Centre to prove its temporary-outage state and keyboard Retry (same authenticated page, no false empty state). The “Browse all public shifts” link opens the real Public Board, whose eligible New to Pharmacy result opens the matching Explorer detail. The fixture uses the Shared Core built from the same checkout over a synthetic GET-only transport and tests at 390px regular and 320px with simulated 140% text. This adds one route's scoped evidence; the Board and detail are parity controls, not new inventory credit or physical device acceptance.

# Shared shift sign-in route evidence

Run from `frontend_mobile`:

```sh
CT_CHROMIUM_PATH=/path/to/chromium CT_SHIFT_SIGNIN_EVIDENCE=/tmp/shift-signin node scripts/fixtures/shift-signin-route/check.mjs
```

The browser mounts the actual Expo shared link, Login, pharmacist shift detail, and Public Shift Board modules on React Native Web. Lightweight navigation only consumes application-requested route changes; it does not decide where to send the user. The sandbox supplies in-memory credential completion for a verified pharmacist and a real Shared Core facade over synthetic GET responses. All external browser requests fail the run. Vite supplies the fixture-native seams and imports the original PNGs rather than substituting artwork. No physical device, real session/provider/credential, Expo root/router integration, biometric/OTP/CAPTCHA, writes or application submission are covered.

The board cases also check a confirmed empty list, exact Refresh and Retry reads, malformed and unavailable responses, and clearing search and role together without dropping the selected organisation. A held earlier response verifies it cannot replace the latest results.

The Apply sheet coverage uses mobile Chromium touch at 320 CSS px with normal and simulated 200% text, and a 390 px normal-text control. It checks untruncated board and slot text, both guest actions on screen without scrolling the sheet, and the exact shift/referral parameters on the actual Login screen. A shorter 390 px large-text profile checks keyboard handoff from Create account to Sign in.

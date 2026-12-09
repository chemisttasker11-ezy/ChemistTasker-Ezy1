# Expo worker profile menu scope

Run from `frontend_mobile`:

```sh
CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/worker-profile-menu-route/check.mjs
```

The exact pharmacist/other-staff profile entries mount their real worker menus and the existing verification card. In Chromium React Native Web at 320 px / 140% text, each role switches from a synthetic account with a stand-in avatar to an account with no avatar or a different avatar; neither a stale account nor its held verification response can appear across the session boundary. A same-account profile refresh updates its stand-in avatar. The public worker QR button stays readable and opens the exact route pointer with Enter. The QR destination is not mounted in this fixture.

All data and image swatches are synthetic. The fixture seams account identity, Expo native modules, icons and account lifecycle. It permits only in-memory verification-detail GETs, not camera/picker actions, uploads, sharing, login/logout, real records or installed-device credit.

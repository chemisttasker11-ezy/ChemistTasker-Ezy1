# Expo QR routes, local Chromium

From `frontend_mobile`, run:

```sh
CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/share-qr-route/check.mjs
```

The fixture mounts the exact `/share/worker` and `/share/scan` modules at 320px with 140% text scaling. It uses the real public-feed client against an in-memory transport and the real trusted-link parser. It checks no-match navigation into the actual Pharmacist Talent Board, temporary worker-card failure and same-feed keyboard retry, QR display for the current actor only, and rejection of a late previous-account read. It also checks denied-camera paste, rejection of an unsupported link, the review decision before any open, and distinct sign-in vs private-save affordances. Direct Profile and sign-in paths are asserted at the router seam; they are not mounted. The normal app shell can redirect a signed-out direct entry before this component mounts, so guest component checks are defensive coverage. The actual return-path sanitizer is verified without carrying a pasted token.

Camera, navigation, transport, SVG platform bindings and OS sharing are seamed. No app data, external calls, link opening, camera hardware, save, share, sign-in, publishing, invitation, or installed-device testing occurs.

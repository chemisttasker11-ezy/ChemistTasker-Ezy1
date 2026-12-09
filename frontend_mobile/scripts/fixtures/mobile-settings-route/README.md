# Expo mobile settings recovery fixture

Run `CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/mobile-settings-route/check.mjs`. Optionally set `CT_MOBILE_SETTINGS_EVIDENCE` to a local screenshot directory.

Mounts the actual Expo Mobile Settings route in Chromium/React Native Web. At 320 px / 140% text, a temporary read failure has a keyboard-accessible retry; the same GET restores verified account preferences and the two named quiet-hour fields stack without clipping. A held previous-account GET cannot overwrite the new account. A same start/end time is edited locally and is not eligible to save.

Only synthetic settings GETs run. Browser fixture device permissions are stubs; no push state, security setting, biometrics, native permission, account or external request is changed. This does not establish installed-app acceptance.

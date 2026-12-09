# Expo worker profile settings recovery

From `frontend_mobile`, run `CT_CHROMIUM_PATH=/tmp/chromium node scripts/fixtures/worker-profile-settings-route/check.mjs`. Optional `CT_WORKER_SETTINGS_EVIDENCE` captures local screenshots.

The browser fixture mounts the real `/otherstaff/profile-payment`, `/otherstaff/profile-regulatory`, and `/pharmacist/profile-rate` Expo route modules in React Native Web. Each has a 320px / 140% temporary-error case asserting no unconfirmed form, no server diagnostics, a visible keyboard retry, the identical scoped GET, and the restored form. Other cases cover denied and signed-out payment with no observed financial details, malformed rates, and late previous-account regulatory/rate reads. The recorded sign-in and profile navigation destinations are not actually mounted.

All data is synthetic. Regulatory fixtures use only a role setting; rate fixtures use only a Boolean display setting; payment fixtures include no banking, tax, super or other payment data. The fixture disallows writes, network calls outside the local harness and document/verification actions. Real accounts, submissions, verification, document pickers/uploads, device surfaces and installed native acceptance are outside scope.

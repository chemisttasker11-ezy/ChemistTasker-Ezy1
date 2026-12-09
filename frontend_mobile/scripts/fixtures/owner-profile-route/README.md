# Owner profile exact route fixture

From `frontend_mobile`:

```sh
CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/owner-profile-route/check.mjs
```

`CT_OWNER_PROFILE_EVIDENCE=/tmp/owner-profile` writes fixture screenshots.
`CT_OWNER_PROFILE_CASE=detail-retry` selects a scenario.

This mounts the actual `/owner/profile` and `/owner/profile-detail` Expo entry modules at
320px with 140% text. It exercises keyboard retry on the same saved profile, malformed and
denied replies, an expired session's Login pointer, and a late prior-account detail or
subscription response. Owner Profile Detail opens the actual detail screen by keyboard,
and unavailable detail goes back to the actual profile page. The detail draft is not
submitted. Login/Dashboard destinations are navigation pointers, not mounted screens.

The only permitted requests are in-memory synthetic GETs for the owner onboarding profile
and a synthetic subscription summary. Device APIs, nested account lifecycle controls,
external navigation, real authentication, profile/save operations, photo uploads,
subscriptions and payment are not under this fixture. The theme and gradient are mounted
through React Native Web, not on installed Android or iOS.

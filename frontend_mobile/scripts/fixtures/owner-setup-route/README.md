# Exact Expo owner first-run routes

With the root dependencies installed, run locally from `frontend_mobile`:

```sh
CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/owner-setup-route/check.mjs
```

Mounts the actual `/setup/owner/onboarding` and `/setup/owner/pharmacies` modules in React Native Web at 320 px and 140% text. Status and owner-profile failures hide the unconfirmed editor and retry by keyboard, a real first-run 404 opens a blank profile, and the same unsaved username survives forward/Back steps. A held old account cannot resume reads under the new account. Pharmacy-count 503 and 404 both stay on the pharmacy setup screen and recover, and the compact hero doesn't split the word 'pharmacy'; a confirmed incomplete profile goes to the actual onboarding entry. Controls mount the old routes' real parent layout at `/owner/onboarding/{step1,step2,step3,review}` to verify their redirects, not the child wizard in isolation. They do not count the underlying `_context` module as a screen.

Transport, auth, device APIs, animations and navigation runtime are fixture seams. All allowed data requests are synthetic in-memory GETs. No signup, verification, posting/profile/claim/create/save call, skip marker, photo/API/form submission, external traffic, installed-device proof, or production access. Set `CT_OWNER_SETUP_EVIDENCE` for local screenshot files.

`CT_OWNER_SETUP_CASE=legacy-context` first verifies from the checkout file list and pinned Expo Router that the old `/owner/onboarding/_context` URL resolves below the real forwarding layout. It then requests that exact path and checks that the actual current Owner Setup wizard opens on step 1 using just the authorized synthetic profile reads. The provider stub does not render a separate screen and is credited as redirect-only.

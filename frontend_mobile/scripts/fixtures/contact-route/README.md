# Expo Contact route: no-submit fixture

Run `node frontend_mobile/scripts/fixtures/contact-route/check.mjs` after the usual
frontend dependencies and Shared Core build. Its actual file route mounts with
React Native Web and the existing Paper/theme/font styling. The native navigator
header, account source, and unsaved-navigation guard have local seams. The
header assertion records its requested destination; it does not render Welcome.

Profiles cover five named form controls, keyboard topic choice and cold return
at 320px/140%, sanitized access-request prefill, and clearing old-account draft
text on account change. All browser traffic is loopback GET only; the synthetic
transport refuses every request. Do not press either submission button.

Set `CT_CHROMIUM_PATH` if Playwright needs a compatible Chromium binary.
Optional `CT_CONTACT_EVIDENCE` saves screenshots, `CT_AXE_SCRIPT` checks the
selected accessible-name rules, and `CT_CONTACT_FIXTURE_PORT` changes the
loopback port. Shared-module worktrees use `CT_CONTACT_FIXTURE_WORKSPACE`.
`--profile=guest|access|account-switch` selects a profile. `--baseline` checks
the original route's unnamed controls, using the new fixture with old source.

Use `--access-denied` to mount the actual Access denied route and its
real Contact destination. It checks the keyboard handoff with an
allowlisted portal path in the unsent draft and records the owner
workspace button's exact destination. It does not grant access,
submit a request, mount the owner dashboard, or use any API.

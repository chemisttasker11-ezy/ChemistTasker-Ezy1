# Explorer Profile / Basic Info route fixture

Run `CT_CHROMIUM_PATH=/path/to/chromium node frontend_mobile/scripts/fixtures/explorer-basic-info-route/check.mjs` from the repository root with the existing Expo, Vite and Playwright dependencies installed. Optional `CT_EXPLORER_BASIC_EVIDENCE` saves screenshots; `CT_EXPLORER_BASIC_CASE` selects a single scenario.

Mounts the actual two Expo route exports and the existing Shared Core transport on React Native Web. The local navigator, auth, native runtime/asset adapters, Places input and unrelated account-lifecycle section use fixture seams; no external request or client write is permitted. Covers profile-to-editor, exact read-only retry, denied-to-profile, verified empty record, malformed response and a deliberately held read during account replacement. This is not coverage of the Expo shell, Places, saves, identity verification, the account lifecycle or installed devices.

For an exact before/after comparison, copy the earlier Basic Info source into a temporary file adjacent to the current source (relative imports must be preserved), pass its absolute path via `CT_EXPLORER_BASIC_SOURCE`, and run with `--baseline`. Remove that file after the comparison.

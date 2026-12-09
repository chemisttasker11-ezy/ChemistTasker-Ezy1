# Hub context entry on four Expo routes

Run `node frontend_mobile/scripts/fixtures/hub-context-role-route/check.mjs` with the Web Playwright and mobile dependencies installed. Optional `CT_CHROMIUM_PATH`, `CT_HUB_CONTEXT_EVIDENCE`, and `CT_HUB_CONTEXT_PORT` choose a local browser, PNG output, and isolated loopback port.

The fixture imports the actual Pharmacist, Other Staff, Organisation, and delegated Admin Hub route files, renders the production Hub context screen in React Native Web, and exercises the real Shared Core mapper with synthetic read-only transport. Navigation, committed auth, device-only services, and the downstream feed boundary are seamed. This does not exercise app-shell authorization, live services, feed posting, content moderation, native device behavior, or full journey acceptance.

Compare the healthy matched PNG against the same fixture on the parent commit; `--baseline` expects the parent’s old account-transition behavior rather than a passing remediation.

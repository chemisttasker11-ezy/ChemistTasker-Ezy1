# Hub context and public handoff on Expo

Run `node frontend_mobile/scripts/fixtures/hub-context-role-route/check.mjs`
with the Web Playwright and mobile dependencies installed. Optional
`CT_CHROMIUM_PATH`, `CT_HUB_CONTEXT_EVIDENCE`, and `CT_HUB_CONTEXT_PORT`
choose a local browser, PNG output, and isolated loopback port.
Use `CT_HUB_CONTEXT_CASE=owner-retry` or `public` for a focused run.

The fixture imports the actual Pharmacist, Other Staff, Organisation,
delegated Admin and Owner Hub entries, renders the production Hub context
in React Native Web, and exercises the real Shared Core mapper with synthetic
GETs. The Owner's temporarily unavailable context is not presented as empty;
retry restores the authorised pharmacy. The downstream feed is a boundary
stub, not a verified feed.

The separate signed-out `/explore/hubs`, `/explore/hubs/:hub` and
`/explore/hubs/post/:id` entry modules mount the product handoff.
The loopback router seam derives parameters from the mounted path. The
operating-system open-URL stub fails the first request to the exact
tokenless public URL and records one keyboard retry; the route then
confirms the handoff and Back returns to the previous app screen. A
malformed post ID never reaches the OS open call and Back still works.
No actual external browser, external navigation or API request is allowed
in these profiles. This does not exercise app-shell authorisation, feed actions/live
services, installed-device behaviour, or full journey acceptance.

Compare the healthy matched PNG against the same fixture on the parent
commit; `--baseline` retains the original account-transition reproduction,
not a passing remediation.

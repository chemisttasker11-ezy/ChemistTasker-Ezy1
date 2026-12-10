# Publishing workspace route checks

These checks run the actual Next.js `/content` route in a loopback production
build. An anonymous browser checks the real sign-in destination and return
path. A signed-in writer opens the two synthetic grant areas and a read-only
draft view; an explicitly denied account can reach the existing access-request
form without listing any documents. Separate session and publishing-service
failures can be retried without claiming the account is forbidden. Fixtures
also check a mismatched publishing receipt, an old response after account
switch, and a same-account unsaved form after a temporary recheck failure.

1. Install the normal landing and e2e dependencies. Build and run Next with
   `HUB_API_URL=http://127.0.0.1:5044 PLATFORM_API_URL=http://127.0.0.1:5044 NEXT_TELEMETRY_DISABLED=1`.
   Bind Next to `127.0.0.1:5043`. A standalone build must include its static
   directory and public assets.
2. From `frontend_web/e2e`, run
   `CT_RUN_CONTENT_WORKSPACE=1 npx playwright test frontend-content-workspace.spec.mjs --workers=1`.
3. Set `CT_AXE_SCRIPT` to local Axe Core to scan the recovery state and
   `CT_CONTENT_EVIDENCE` to capture screenshots. If needed, override
   `CT_CONTENT_ORIGIN` and `CT_CONTENT_API_PORT`; keep both bindings on loopback.
4. `CT_CONTENT_BASELINE=1` characterizes the preceding implementation to
   capture matched healthy screens and confirm the old outage behavior.

The browser mocks reads using synthetic identity and publishing grants, blocks
remote requests and rejects every write. The server fixture supplies only the
community-hub destination. Opening a draft does not save it or submit a review,
and the contact form and sign-in destination are not submitted. This is scoped
frontend evidence, not credential, backend authorization, editorial
publication, moderation, or device acceptance.

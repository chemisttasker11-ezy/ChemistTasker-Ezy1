# Signed-out community route checks

Build and start the Next app on loopback with
`HUB_API_URL=http://127.0.0.1:5064 PLATFORM_API_URL=http://127.0.0.1:5064 NEXT_TELEMETRY_DISABLED=1`.
Bind the standalone server to `127.0.0.1:5063` and include its static and public assets.
From `frontend_web/e2e`, run:

```sh
CT_RUN_HUBS_JOURNEY=1 npx playwright test frontend-public-hubs-journey.spec.mjs --workers=1
```

Set `CT_HUBS_ORIGIN` and `CT_HUBS_API_PORT` to override the loopback ports.
Optional `CT_HUBS_EVIDENCE` captures frames and `CT_AXE_SCRIPT` enables a scoped
accessibility check on the temporary conversation error.

The route fixture uses real Next rendering and navigation with a synthetic read-only
community API. It verifies the directory, a selected hub and its conversation using
visible links, then returns to the directory. Confirmed missing and temporary
failure exercise separate boundaries; temporary retry must preserve the exact URL
and trigger a fresh server read. The fixture rejects non-read operations and blocks
non-local browser traffic. It does not accept account sign-in, posting, reactions,
comments, moderation, installed devices or the full cross-platform journey.
Use `CT_HUBS_BASELINE=1` only against the original build to characterize the old boundaries.

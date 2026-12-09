# Local public editorial recovery verification

Uses the built Next.js blog and news listings and article-detail routes, with a
loopback server standing in for the public editorial API. No live accounts,
content, publishing, comments, reactions, or provider access are used. This is
scoped public route evidence, not full J15 acceptance.

1. In `frontend_web/landing_next`, build with
   `HUB_API_URL=http://127.0.0.1:4794 PLATFORM_API_URL=http://127.0.0.1:4794 NEXT_TELEMETRY_DISABLED=1 npm run build`.
2. Copy `.next/static` and `public` into
   `.next/standalone/frontend_web/landing_next/.next/static` and
   `.next/standalone/frontend_web/landing_next/public`. From that standalone
   directory run `HOSTNAME=127.0.0.1 PORT=4793 HUB_API_URL=http://127.0.0.1:4794 PLATFORM_API_URL=http://127.0.0.1:4794 node server.js`.
3. In `frontend_web/e2e` run
   `CT_RUN_PUBLIC_EDITORIAL=1 npx playwright test frontend-public-editorial-recovery.spec.mjs --workers=1`.
   Set `CT_AXE_SCRIPT` to local axe-core to scan recovery cards and
   `CT_EDITORIAL_EVIDENCE_DIR` to capture image comparisons. The exact healthy
   listing and article fixtures can be compared across builds with
   `--grep healthy`. The test guards body and cover rendering, reader navigation,
   canonical article metadata, filtered retry scope, valid zero results,
   article noindex during a temporary failure, and real missing or wrong-kind
   links. Browser and fixture both reject non-read requests.

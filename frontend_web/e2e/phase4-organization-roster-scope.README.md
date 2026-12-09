# Organization roster entry regression

Runs the actual production-built Vite route through loopback Chromium. From
`frontend_web`, start a preview with a local API base:

```sh
VITE_API_URL=/api/v1 VITE_PUBLIC_SITE_ENABLED=0 npm run build
npx vite preview --host 127.0.0.1 --port 4288 --strictPort
```

In `frontend_web/e2e`, with a standard Playwright Chromium installed:

```sh
PLAYWRIGHT_PORT=4288 npx playwright test phase4-organization-roster-scope.spec.mjs --workers=1
```

`CT_ORG_ROSTER_EVIDENCE` saves matched pages. Set `CT_AXE_SCRIPT` to a local
Axe Core bundle for scoped recovery control checks. `CT_ORG_ROSTER_CHARACTERIZE=1`
asserts the old behavior with the same fixture on the pre-fix build only.

All user, pharmacy, assignment and timetable rows are synthetic. The test
permits only fixture reads, blocks external browser requests, rejects writes,
and asserts the real Timesheets and My Pharmacies destinations. It does not
test live service permissions, mutations, publication, or a full roster journey.

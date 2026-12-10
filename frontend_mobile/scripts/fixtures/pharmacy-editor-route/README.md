# Expo pharmacy form entry and recovery

From `frontend_mobile`, run:

```sh
CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/pharmacy-editor-route/check.mjs
```

Set `CT_PHARMACY_EDITOR_EVIDENCE` to a screenshot directory. Set `CT_PHARMACY_EDITOR_CASE` to a scenario or a `role:scenario` filter.

The fixture mounts all six actual role routes, not fallback components. Each edit alias first recovers a synthetic 503 by keyboard at 320 px and 140% text, retries the same pharmacy, then renders that confirmed name and the existing booking warning. Before the read confirms that pharmacy and edit authority, Save, edit fields and booking-impact reads are absent. Validated success retains the existing separate proprietor read. Controls cover missing or false permission, mismatched or null data, 403/404, bad IDs, signed-out/expired return routing, and late prior-pharmacy or account reads. Each role's Add screen starts empty without an edit read and Cancel targets that role's list; Owner's list itself is mounted. Admin and Organization list handoffs check only the route, not destination rendering.

Auth, navigator, backend, and device-only inputs are seamed. The fixture permits synthetic GETs only and aborts external requests. No clinic data, file submission, pharmacy save, permission change or actual login is involved. It is scoped route evidence, not installed-device or full journey acceptance.

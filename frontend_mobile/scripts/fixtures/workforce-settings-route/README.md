# Expo workforce settings read context

After the normal dependency installation and a Shared Core build in the checkout, run `node frontend_mobile/scripts/fixtures/workforce-settings-route/check.mjs`. Set `CT_CHROMIUM_PATH` and optional `CT_WORKFORCE_SETTINGS_EVIDENCE` as needed. Vite runs on loopback; adjust port or shared dependency directory with `CT_WORKFORCE_SETTINGS_PORT` and `CT_WORKFORCE_SETTINGS_WORKSPACE`. Select a single profile with `CT_WORKFORCE_SETTINGS_CASE=linked|empty|denied`.

This mounts the actual workforce settings hub, employment engagements, work settings and payroll configuration screens. It chooses one pharmacy in the hub while the active workspace points to another and verifies the selected pharmacy through the existing linked pages. Only synthetic GETs are permitted. The profiles check failed/mismatched reads, same-scope retry, confirmed empty and explicit off states, and a denied exit. No change, payment file, worker edit, device action, sharing, real credential or live payroll service is exercised; this is not installed acceptance.

Select `CT_WORKFORCE_SETTINGS_CASE=engagement` for the actual employment list-to-detail link and the separate direct agreed-rates view. These cases check the selected pharmacy, transient and mismatched reads, verified absence, denied access, and complete effective dates at both browser profiles. No edit, history change, rate calculation or save is triggered.

Select `CT_WORKFORCE_SETTINGS_CASE=setup` for the existing links into plain New engagement and Award preview. The three isolated profiles check failed and malformed input reads, exact same-pharmacy retry and return, and a confirmed list with no eligible staff. No worker data is edited, and neither form sends a preview or save request.

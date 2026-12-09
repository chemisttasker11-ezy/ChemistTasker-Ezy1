# Worker Basic Info recovery fixture

Run `CT_CHROMIUM_PATH=/path/to/chromium node frontend_mobile/scripts/fixtures/worker-basic-info-route/check.mjs` with the Expo, Vite and Playwright dependencies installed. `CT_WORKER_BASIC_EVIDENCE` saves screenshots; `CT_WORKER_BASIC_CASE` selects a scenario.

Mounts the actual Pharmacist and Other Staff Expo editor route exports with the Shared Core client, React Native Web and a synthetic GET-only transport. Covers verified name locks, temporary and malformed reads, role-local denial recovery, an empty record, same-role account replacement and a late response from the old account. Navigation to the profile is observed in the fixture router; the destination profile, Expo shell, saves, Places, AHPRA checks and installed devices are outside scope. The baseline option measures healthy forms and the pre-fix denial and account-switch behaviour.

`--legacy-pharmacist` mounts the exact older `/pharmacist/onboarding` app wrapper and follows its redirect to the actual current Basic Info form. A synthetic temporary GET failure recovers over keyboard retry at 320 px / 140% text; no old step screens, account actions or writes run. Only the redirect entry is new route evidence.

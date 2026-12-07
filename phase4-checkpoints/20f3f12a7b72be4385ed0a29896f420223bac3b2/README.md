# Verify Basic Info and calendar recovery across five routes

Previous exact product source recorded in backup: `32eb462ae774b801afd76f7af262e94fbd75f04d` (tree `628d77783add17c1a773ef63cf7dc2870d4f4c4c`).

New exact product source: `20f3f12a7b72be4385ed0a29896f420223bac3b2`.

Expected tree: `c55c2021c086423b3cf4756807ef9a4ce496d008`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Expo J13
Reproduced old same-role account draft persistence and futile retry on access denial. Actual Pharmacist and Other Staff Basic Info wrappers clear the previous draft immediately, reject late old-account reads, avoid mounting an editable form after temporary/malformed reads, and offer specific retry or back to profile depending on authority. Existing name/phone locks, eligibility/AHPRA rules and form payload retained. Eight final browser cases, three existing onboarding/OTP checks and full Expo TypeScript passed; four baseline probes establish original behavior. Other Staff matched screenshot byte-identical, Pharmacist 53/351000 pixels differed with the same layout. 320px/200% and keyboard retry were checked. Synthetic data and no real saves/providers/installed proof.

## Web J12
Actual Pharmacist, Other Staff and Organisation calendars no longer claim empty when the relevant read fails or a different pharmacy has not loaded. Read state keys to active month/account/pharmacy; Retry keeps authorisation and exact civil date, preserving 00:15–01:15 pharmacy-local display in a Sydney browser. No old-scope content or unrelated private/management data expected in the new view. Three production Chromium routes plus ten focused regressions, production Vite and TypeScript all passed. Wider browser attempt was interrupted and not claimed. Healthy matched 390px and 1440px screenshots were pixel-identical.

Integrated strict boundary and version audits passed, with the one fixture readiness-only loopback fetch individually recorded as non-runtime transport. No policy, workflow, main, #296, staging or deployment change. Five new scoped keys, not physical or final acceptance.

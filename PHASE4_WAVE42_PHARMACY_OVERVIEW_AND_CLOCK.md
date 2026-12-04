# Wave 42 · Delegated Pharmacy Overview and Expo clock status

Exact combined source `7b81834734bfb766bcea26c58eca0f654aac313f` / tree `c7dbbcd7cef58856e31f0c2bb3001f1bb37a3e96`, restore checkpoint 202. [Combined checks](visual/wave-42/PHASE4_WAVE42_INTEGRATED_CHECKS.txt).

## Web · Recovery stays on the authorized pharmacy

A temporary profile read failure now offers a read-only **Retry pharmacy details** for the authenticated admin's current assigned site only. Denied, not found and unusable responses show truthful unavailable state and never trigger team reads. A late profile response from a prior authorized assignment/account cannot change the current view; the team starts only on a validated, matching profile. Normal Overview is visually unchanged (four independent pixel-identical pairs). Exact `2538c3550b44c18aa3bfc7552bfb88267c0ad9c1`: 22 exact Chromium cases, eight scoped axe checks, matched 390/1440 both themes, Vite build/TS. Independent exact scoped GO including pending, terminal and natural keyboard focus. No active permission change, live mutation or global AT acceptance.

[Actual Web renders and replay](visual/wave-42/web-admin-pharmacy/PHASE4_WAVE42_DELEGATED_PHARMACY_OVERVIEW.md).

## Expo · Unknown is not clocked out

A failed read no longer invents "Not clocked in" or directs the worker to scan for clock-in. Retry repeats only the authorized status read; until verified, direction-dependent scanner, manual and break controls stay paused. The separately allowed location link remains available without invoking it. Verified idle, active, and break cards retain their baseline presentation. Exact tested `6d101766398cd92eba87550f32f6e2cc6699f9cd` (runtime `f68e29ba41eadb6d925cc00f7d7655b85e13c3ab`): 145 focused and isolated TS, 23 rendered RNW states per width at 320/390, four scoped axe checks. Independent GO for synthetic read-only/focus; no camera, location permission, real GPS/QR, actual attendance write, installed build or global AT claim.

[Actual Expo renders and replay](visual/wave-42/expo-worker-clock/PHASE4_WAVE42_EXPO_WORKER_CLOCK_STATUS.md).

Neither phase reports a deploy, hosted acceptance, change to Phase 3, payments, or live data.

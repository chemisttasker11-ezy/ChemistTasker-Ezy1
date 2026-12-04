# Wave 38 · Candidate response status and notification accessibility

**Exact combined source:** `b02f73c50c1a1527220b21c6dd273d3aaca2cb3e` / tree `3656538e651f4dacffe73fa9948181241077fbe5`, restore checkpoint 186. [Combined local checks](visual/wave-38/PHASE4_WAVE38_INTEGRATED_CHECKS.txt).

## Web · Candidate review in the delegated internal roster

A failed read for one date and audience previously looked like zero responses. Now the affected date and incomplete totals are marked unavailable while known candidate rows, adjacent days, and verified counts remain visible. Retry repeats only the same authorized read. Denied reads provide no retry; offer, booking, rate, write, public and non-delegated behavior are unchanged. An accessible literal “Total unavailable” is provided instead of a dash alone. Independent exact review found the date stayed intact and both theme focus outlines stayed readable, with no changed pixels beyond tolerance among eight healthy or genuinely empty controls. Tested Web standalone `b1f733db65a126383c0fe277ae6b3b2458c993a1`. Mixed-audience late-switch protection is browser interaction evidence, not a separate independently reviewed screenshot.

17 exact Chromium journeys, 52 focused contracts, eight scope-limited axe checks with four manual painted-contrast measurements, Vite and full TypeScript passed.

[Actual Web matched evidence and replay](visual/wave-38/web-candidate-reads/PHASE4_WAVE38_DELEGATED_CANDIDATE_READS.md).

## Expo · Pharmacist inbox

Already-read information with no action stays readable without presenting a fake button or occupying a keyboard tab stop. Existing access-aware roster, payload-only chat and verified marketplace destinations are preserved. After a confirmed synthetic read receipt, keyboard focus stays logical; it is not taken away from a user who has moved to another control. Independent actual RNW at 320 and 390 matched normal list appearance. Expo standalone `2148f0e130ff9657ba2ab95c83e43bbaf55d63eb`, 117 focused tests, TypeScript, 17 rendered states per width and four scoped axe checks. No live write, provider, installed-device or native assistive technology proof.

[Actual Expo matched evidence and replay](visual/wave-38/expo-notifications/PHASE4_WAVE38_EXPO_NOTIFICATION_ACTION_SEMANTICS.md).

No merge, deployment, hosted acceptance or change to Phase 3.

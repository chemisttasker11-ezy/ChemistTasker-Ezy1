# Wave 43 · Known contracted hours and current payment preferences

Exact combined source `ece26f0caa84f5da177eecc5d51c3c4d3e29b1d0` / tree `8546ab29cf8a686aaa0861e9e844fe7c46212ad8`, restore checkpoint 207. [Combined checks](visual/wave-43/PHASE4_WAVE43_INTEGRATED_CHECKS.txt).

## Web · Valid hours stay visible when another read fails

The scoped staff read and payroll configuration read are separated. An unavailable payroll configuration no longer hides successfully returned contracted hours: known rows stay visible but read-only until both current reads allow the existing editor. Each error offers an authorized retry for only its resource. Unchanged blur does not save. A deliberate save guards only that row while pending and reconciles only the acknowledged membership, leaving other drafts and focus intact. An after-receipt revert is a second deliberate action, not an automatic replay. Untouched effective date and work pattern remain in the existing write contract; this does not solve inherited backend concurrency/versioning for that metadata.

Exact Web `81c2016f99ebeccfff8325539c5128900b604107`: 26 Chromium including four adjacent, eight scoped axe, Vite build/TS, matched 390/1440 both themes, healthy content preserved. Independent final review verified the held same-row regression and adjacent draft; the pending saving message is proven by browser assertions, not the post-revert screenshot. No live payroll, stage, widening authority or real writes.

[Exact Web actual renders and replay](visual/wave-43/web-contracted-hours/PHASE4_WAVE43_CONTRACTED_HOURS_RECOVERY.md).

## Expo · A failed read is not an ABN check

The existing pharmacist profile form appears only after a verified current read. A read error offers same-account GET Retry without showing a false pending ABN status or an editable unknown saved profile. On RNW, Retry retains focus through pending and repeat failure and moves to the heading only if the user stayed on the active control. Old account responses are fenced. Normal legacy authenticated GET/default-profile initialization is unchanged; no new PATCH, verification or provider call from Retry.

Exact Expo `6fe0944af460492e1002a76b2c2e29ddd1a65c5a`: 78 scoped, Expo TS, 19 actual states per width at 320/390 and six scope-limited axe checks; final healthy TFN comparisons pixel-identical in the final rerender. Independent verified same RNW states and no real identifiers, device/AT or installed proof.

[Exact Expo actual renders and replay](visual/wave-43/expo-payment-profile/PHASE4_WAVE43_EXPO_PHARMACIST_PAYMENT_PROFILE.md).

No deployment, hosted gate, Phase 3 change or live financial operation.

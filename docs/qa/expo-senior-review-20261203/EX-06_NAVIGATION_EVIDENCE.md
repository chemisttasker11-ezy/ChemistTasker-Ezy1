# EX-06 — unmatched-route recovery (source candidate)

Reviewed source: f16aadcd9fa5308a46fd7c1f1b39515334369650. Scope: root Expo +not-found fallback, root authentication gate and session-return storage; no change to known resource routes or backend authority.

Confirmed source defect: +not-found immediately redirected using account role rather than canonical active persona. Root AuthGate could also treat the unmatched route as a protected destination or preserve it after expiry.

Correction: explicit ContentState recovery, no raw URL or token display; guarded replacement of "/" reuses canonical home/startup routing. The root gate recognizes the root router-confirmed +not-found segment only, after expiry, AHPRA and phone-verification checks; owner setup retains its existing mandatory routing. Valid resource detail routes and denied capabilities retain their existing behaviour. Unknown links are not saved as session-return destinations.

Regression cases in existing hosted and isolated mobile cohorts: signed-out and six signed-in roles, loading, explicit guarded action, frozen AHPRA, phone verification, owner setup, expired-session unknown link vs valid prior return, valid dynamic route/query preservation. Results NOT RUN at publication. Native and browser rendered review NOT RUN.

Skill execution: source-level critique identified silent/competing redirects; onboarding/clarity/distillation chose one recovery action using existing navigation; hardening preserves guard precedence and session return; adaptation uses native safe area/scroll, existing tokens and ContentState. Inspected repository Expo router route-structure reference, ContentState, UX handbook page-family/authority guidance, Impeccable reference guidance and craft-floor, Ponytail and native UI principles. Full Impeccable CLI context/detector and independent review are BLOCKED by unavailable authenticated local checkout; no claim of complete skill execution. Actual route-segment runtime, rendered accessibility, 1.6x scaling, back gestures and physical devices remain unverified. No new dependencies.

Disposition: IMPLEMENTED SOURCE CANDIDATE — pending exact-head tests and independent rendered review.

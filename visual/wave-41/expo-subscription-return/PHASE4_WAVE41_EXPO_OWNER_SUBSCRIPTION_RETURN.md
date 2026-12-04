# Wave 41 | One authenticated owner status read on a checkout return

## Observed defect and corrected scope
The prior Expo owner screen mounted one current subscription GET and issued a second identical GET when the current initial route carried checkout=success or seat_success. The newer request won even when the first was valid and the newer transport failed. A single lifecycle controller now starts one initial read for that current account/role/session/site and uses it for the initial return. A later recognized return after URL cleanup remains a new status observation, even if its marker is the same as before. Neutral success-marker feedback still says status is being checked rather than claiming payment. Cancel and extra-seat cancel still say checkout was cancelled, without their own extra status read. A genuine single status failure retains the explicit read-only Refresh status, and repeated invocation of that control while pending does not duplicate the GET.

On the static owner route, return parameters are cleared in place (including other incoming query keys), rather than replacing the stack route. Code inspection of local Expo Router 58.0.30 and React Navigation StackRouter 7.6.4 found that native REPLACE creates a new route key, so the extra remount could restart an otherwise deduplicated mount status read. Authorized alternate return paths such as Organization billing retain their configured navigation. Committed auth generation, account/site lineage and request sequencing fence all late responses. Existing amounts, subscription rendering, cancellation and website/payment authority are unchanged; a return only selects when to request authoritative status, never determines it.

Used existing Paper controls, design-system layout, Expo/Vercel data/async scope guidance and the senior package verification handbook. No new dependencies, status badge, payment route or product layout.

## Actual matched rendering
Real Expo owner route in React Native Web/Paper at 320×900 and 390×900, fixed clock, synthetic signed-in owner and account; Expo router/native Alert/auth/transport are fixture adapters. The paired before success and seat_success pending/duplicate-failure/current captures and check JSON show both old identical GETs, first valid status discarded, then an artificial error. The final candidate shows a single read, with the same neutral feedback and confirmed 8 seats / 3 extras when that one read returns valid. Candidate query-cleanup metadata separately proves the owner used the in-place parameter boundary, not route replacement. The genuine error is still actionable by natural keyboard Tab/Enter and gets one additional read. Healthy and canceled controls retain the original presentation. I opened the actual 320px false-error and confirmed replacement frames. The existing website CTA can visually truncate at 320px (pre-existing, not redesigned here); the full button name remains in the accessibility tree.

18 candidate captured states per width include both initial markers and both cancel markers, later same marker success after cleanup, genuine failure-to-retry, later return superseding an older held read, StrictMode development effect replay with authoritative inactive status, ambiguous markers, and same-id auth generation/account switch. Both widths: no browser page error, horizontal overflow, external link or provider, no checkout launch or writes. Four scoped axe scans returned no violations. No claim of installed iOS/Android behavior, native alert or deep-link acceptance, production billing, real payments or provider operations. The local router source informs the remount fix; it is not installed-device evidence.

## Exact validation and recovery
76 focused tests covered status coalescing, static owner cleanup, alternate organization path, old account/site scopes, current cancellation tests and billing-alert authority. Isolated Expo TypeScript exited 0. The exact base-to-final binary patch in this package recreated the final tree when applied to a temporary clean baseline Git index.

    node --test frontend_mobile/scripts/{subscription-website-handoff,billing-notification-routing,auth-startup,gm01-auth-clients}.test.cjs

Extract fixture.tar.gz into separate scratch locations with populated product dependencies and local Chromium/axe-core:

    CT_BASELINE=1 CT_PRODUCT=/path/to/baseline CT_EVIDENCE=/absolute/out/before bash ./run.sh
    CT_PRODUCT=/path/to/candidate CT_EVIDENCE=/absolute/out/after CT_AXE=/absolute/axe-core/axe.min.js bash ./run.sh

Set CT_PORT or CT_CHROMIUM if needed. No hosted acceptance started.

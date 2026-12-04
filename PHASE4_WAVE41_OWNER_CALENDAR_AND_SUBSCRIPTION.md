# Wave 41 · Owner Calendar date and Expo subscription-status return

Exact combined product `f97324c295d64bc9dd44860456e361bcbb09b9af` / tree `1f2a37f1a04346d48fedd782e9af3641d3f077e8`, restore checkpoint 200. [Combined local checks](visual/wave-41/PHASE4_WAVE41_INTEGRATED_CHECKS.txt).

## Web · Keep the date the owner actually selected

Direct non-today entries and changing between two of the owner's authorized pharmacies no longer bounce to today or fetch the wrong calendar month. Month/day navigation, Today, a separately verified note link, browser Back and unrelated safe query fields retain their behavior. Existing Delegated Calendar, branding, policies and actions are unchanged. Independent exact `4682139a5098e26bc0677563deca77c9c15ccdf8` connected evidence: 23 local Chromium checks, exact production Vite and TS, 390/1440 light/dark, four healthy Today comparisons independently pixel-identical. Existing note-link behavior and pharmacy switch were separate controls; no note-bearing cross-site action or actual writing claimed.

[Exact Web renders, traces and replay](visual/wave-41/web-owner-calendar/PHASE4_WAVE41_OWNER_CALENDAR_CIVIL_DATE.md).

## Expo · One authoritative seat-status check on return

An existing successful checkout marker used to start two identical same-scope status reads. A failed duplicate could hide a valid result. The owner screen now checks current authenticated status once on initial return; later recognized returns can request fresh status, and a genuine failure still has one manual Refresh. Canonical owner query cleanup runs in place; the alternate authorized organization path still uses its existing route replacement (mock-mounted only). A return marker is not treated as proof of payment. Exact tested standalone `d4d3152accd4641ab4c592c8f9ce7aff28b83c7a`: 76 scoped checks and TS; independently reviewed actual RNW at 320 and 390 with healthy appearance visually unchanged, one GET and no route replacement in the owner replay adapter. Adapter evidence does not prove installed route keys, deep links or provider settlement. No payment, billing provider, real account write or release.

[Exact Expo renders, traces and replay](visual/wave-41/expo-subscription-return/PHASE4_WAVE41_EXPO_OWNER_SUBSCRIPTION_RETURN.md).

No merge, deploy, hosted workflow or Phase 3 change.

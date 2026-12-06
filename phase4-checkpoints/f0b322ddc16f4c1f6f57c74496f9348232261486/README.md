# Expo posting workspace and private draft recovery

Previous exact product source recorded in backup: `6daf1635cecd4016f24383ea8d83e95b27adde89` (tree `b649b6d5c1116a71e29ae531514c8a4ea69deb22`).

New exact product source: `f0b322ddc16f4c1f6f57c74496f9348232261486`.

Expected tree: `1c78e80380bc64d01a53c7a00f85732a2858f3a9`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Expo J03 scoped private draft route receipt

- Baseline source: `df2afca4e41e00c743ba597dcdc67fd866ea78b9`
- Isolated candidate: `58494d8fca737bc4387a3193a37afd90792b49ee`
- Runnable opt-in: `node frontend_mobile/scripts/fixtures/post-shift-route/check.mjs`

| Exact route | Role and scope | Proof |
| --- | --- | --- |
| `/owner/post-shift` | Owner, synthetic pharmacy 7 | Actual Expo wrapper in Chromium RNW at 320 pixels with 140% text and 390 normal; no mutation on mount/typing, then explicit private draft action sends one scoped write and waits for matching receipt. Held request accepts later edits; failed confirmation replays byte-equivalent command ID, scope, revision and payload; matching older receipt explicitly leaves newer edits unsaved, then the same draft ID saves revision 2 only on another press. |
| `/organization/post-shift` | Organization user with manage_roster, synthetic pharmacy 8 | Actual Expo wrapper in Chromium RNW at 390; private button posts only to private draft API for selected pharmacy 8, not shift/posting/purchase, and confirms exact receipt. |
| `/admin/post-shift` | Delegated pharmacist with roster capability in synthetic pharmacy 9, then no roster permission, then unresolved workspace | Actual Expo wrapper in Chromium RNW at 390 for allowed save; 320 enlarged for denied warm/cold and readiness checks. Denied state has no draft button or API calls. Cold Go back replaces to existing admin home destination; with history it goes back. Pending scope shows progress without requests, then authorized resolution reads the pharmacy list once and enables saving. |

Baseline delegated denial reproduced one unnecessary synthetic pharmacy-list GET. Existing Admin shell's Back callback already falls back to `/admin` on a cold navigation; this candidate gives the inline Go back action the same fallback independently. The corresponding existing Owner and Organization dashboard destinations are retained. The application’s allowed role, pharmacy, visibility, payment, posting and notification rules are unchanged.

Expo Router and data-fetching guidance informed keeping role context separate from filesystem entrypoints, waiting on hydration, and preserving form inputs across explicit save/confirmed retry. Genjutsu’s operational interaction guidance supports honest status with existing motion rather than extra effects. Paired brand-font healthy saved images at owner 320/390, organization 390 and admin 390 were byte-identical for baseline/candidate with readiness gate. Focused before-save images can differ during the existing floating-label transition; they are not used as identical visual controls. Existing app Paper theme and Inter/Outfit faces are used; the installed shell and device-only loader/animation behavior are not assessed by this RNW fixture.

Synthetic tests do not accept real authorization enforcement, installed Android/iOS, a real backend, a purchase/payment, publication or notifications, navigation shell, or the full J03 posting journey. The fixture records the requested navigation method and destination, not a mounted admin home destination.

Final isolated candidate: browser 8/8, Expo TypeScript passed, adjacent 95/95. Three saved controls are byte-identical on the final navigation fallback run; the admin control has an isolated floating-label capture difference.

Eight exact browser checks, 95 adjacent tests and Expo TypeScript passed. Independent visual GO, three exact pixel-identical final branded healthy save controls. The final admin frame differs only at the existing floating Description label animation; the earlier candidate admin frame was pixel-identical. Exact reviewed product and fixture files match this integrated source byte-for-byte.

Final installed acceptance preparation (not run): Android requires an ABI-matched test APK; iOS requires a signed device build with provisioning. Verify packaged app ID, embedded/update identity and fixture destinations before installation. Confirm an offline-ready WebView2 runtime for Windows kiosk. Default simulator and renderer artifacts do not count as installed acceptance.

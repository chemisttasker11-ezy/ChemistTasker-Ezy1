# Wave 38 | Actionable and informational Expo notifications

## What changed
The actual Expo pharmacist alert list previously made an already-read informational notice a button although Enter did nothing. The same authorized decision now drives both rendering and activation, so an already-read notice with no resolved action is readable text, not a stop in the keyboard Tab order. It keeps its title, full message, important status, date, lavender icon well and card styling. Missing URL is not treated as missing action: payload-only roster publication and chat still navigate to their existing destinations. Existing finance/sensitive receipt recognizers preserve precedence: a recognized blocked route never falls into another resolver, and accepted marketplace and private targets still do the current-account detail check before navigation. Previously available canonical destinations, including inbox aliases returned by guarded resolvers, were not changed.

An unread notice still has its original mark-read behavior, including the explicit check and authorized single-list receipt. Once read, a now-inert control disappears. On RNW only, if the reader activated it by keyboard and stayed on that exact connected control until the mock server acknowledged the receipt, focus lands on the same stable card (programmatically focusable, not a new Tab stop). Tab then continues to the next real action. If they move away, or the inbox unmounts and remounts, the old receipt cannot focus another surface. React Native retains its existing disabled pending check. RNW shows a busy check without disabling the focused native DOM button, and existing in-flight protection prevents keyboard repeats from issuing another request. Reads, writes, navigation policy and server authority are otherwise unchanged.

Applied the established design system/Paper row appearance, Impeccable action versus static-content semantics, Expo/Vercel scoped async continuation guidance and the senior handbook. No additional component library or visual redesign.

## Actual rendered evidence
Exact product route and native route selectors rendered with React Native Web/Paper at 320×900 and 390×900 in light mode, synthetic signed-in pharmacist, fixed clock, matching fixture states. Auth/shell transport, provider/router and native glyph drawing are fixture boundaries. The before keyboard tab falsely lands on `before/informational-focused-{320,390}.png`; candidate passes that card and lands directly on the genuine `after/roster-focused-{320,390}.png`. The paired `both-notices` and `empty` frames show unchanged content presentation. The browser logs cover roster and auditable private/marketplace navigation, payload-only message routing, no-fallback billing denial, and explicit unread controls. I visually opened the actual previous false focus and candidate genuine roster focus, and candidate focus returning to a just-read passive card. Both matched acquisitions had the same dates, status words, styling and visible role. The focus outline on the genuinely actionable rows uses the existing RNW styling.

Candidate `receipt-row-returned`, `receipt-check-returned`, `receipt-*-reread`, `receipt-user-moved`, and `receipt-remounted` cover real keyboard focus using only natural Tab, Enter, Space and a deterministic local mock read receipt. Holding/repeating input did not issue a duplicate receipt, a stale same-scope inbox re-read did not recreate the old unread action, and the deliberate separate remount did not receive the abandoned focus intent. The next Tab after the temporary card anchor visits the following real chat action, skipping the denied notice. See per-width `checks-*.json`, which separately record fixture receipts, unexpected writing calls (none), and checks. Neither the code nor the fixture performed any live write, provider operation or external network request. No browser page error or horizontal overflow; four scoped axe scans returned no violations. This is RNW evidence, not installed Android/iOS, screen-reader spoken output, dark-mode, or hosted acceptance.

## Repeat and recover
```
node --test frontend_mobile/features/notifications/*.test.mjs frontend_mobile/scripts/{m4-notifications,notification-push-preferences,marketplace-notifications,referee-notification-routing,received-ratings,billing-notification-routing,team-cover-notification-routing,m4-shell-unread}.test.cjs
```
117 focused contracts passed; isolated Expo TypeScript exited 0. Exact source hashes and trees are in `source.txt`. Both exact binary patches are provided; to restore the full candidate from the stated clean baseline, use the single full base-to-final patch (it includes runtime and tests).
```
git apply --index source-5d8b4253-to-2148f0e1.patch
git write-tree
```
Extract `fixture.tar.gz` separately into each scratch location. Use populated product dependencies, a local Chromium, and a local axe-core file:
```
CT_BASELINE=1 CT_PRODUCT=/path/to/baseline CT_EVIDENCE=/absolute/output/before bash ./run.sh
CT_PRODUCT=/path/to/candidate CT_EVIDENCE=/absolute/output/after CT_AXE=/absolute/axe-core/axe.min.js bash ./run.sh
```
Set `CT_PORT` or `CT_CHROMIUM` where the default is unavailable.

# Wave 37 | Next shifts: failed read is not live confirmation

## Reproduced and corrected
The previous app kept showing “Live shift list refreshed,” a “NEXT SHIFT” badge and enabled location clock-in/out after the collection could no longer be verified, provided the phone-storage adapter could not supply a fallback. The worker still needs the pharmacy, local time and address for orientation, not a false booking confirmation.

The actual route now revokes the live indicator and normal next-shift badge whenever a current read fails, keeps previously authorized rows as explicitly last-loaded display information, and uses the existing offline guard to pause Location clock-in/out. A single “Refresh confirmed shifts” is visible before retained cards, re-reading the same authorized list only. A cold outage does not say no shifts, and an authoritative empty result still does. A current successful reply replaces the old rows and restores regular actions and visual hierarchy. During a pending refresh the badge says the list is being checked; an old disk cache cannot replace the current scope’s more recent loaded data. Prior account or persona rows cannot render before session identity is committed, and only the latest read in the current scope can publish. A separate link-check result cannot clear collection failure.

The Calendar/Maps use their existing independent fresh verification before handing off, with no change to endpoint, exact assignment match, pharmacy timezone, or native link behavior. This wave does not change permission rules, attendance submissions, offline evidence notes/stamps, provider policy, or queue replays. The existing stale per-card caution is intentionally still visible when scrolling past the summary. Used established amber and violet tokens, preserved Paper cards and typography, and applied repository design-system, UI Styling, Impeccable loading/recovery guidance, Expo/Vercel async scope, and the senior verification handbook.

## Actual before and after
Matched light Chromium running React Native Web at 320×900 and 390×900, pharmacist fixture, Brisbane pharmacy and Sydney browser, same fixed clock on both shots. Real source page, Paper, shared date/sanitization model and actual persistence fallback; the injectable storage adapter rejects every read/write and stores nothing for this reproduction. Auth/router shell, native notes and arrival-evidence children, transport and the activity indicator graphic are fixture boundaries. Identity-progress cases establish removal of old data and accessible loading role, not native spinner appearance.

See the `{before,after}/failed-refresh-{320,390}.png` pair for the former contradictory live label versus the new last-loaded card and prioritized read-only Refresh. Also `cold`, `empty`, `healthy`, `failed-retry`, `recovered` and candidate-only `rotation-checking-identity`, `rotation-ready`, `account-switch-checking-identity`, `account-switch-ready`, `newer-check-wins`. The restored result deliberately has a new pharmacy name compared with the initial healthy state (the same across baseline and candidate), proving the recovery presents the current response. Assess unchanged normal visuals with `image-parity.txt`. I opened the actual 320 failed-read pair and 390 cold recovery state; amber is reserved for unverified facts and the original violet action is visible before the old card.

Both candidate widths passed eleven rendered states, two scoped axe scans each, and logged no browser errors, unexpected external calls, links or horizontal overflow. Storage save attempts in the captured transcript are synthetic cache writes that are deliberately rejected; no domain write, attendance action, provider call, or real location permission was attempted. Calendar/Maps controls remained available behind their own existing live checks; synthetic mounted tests continue to verify exact-assignment and time-zone guarding without launching a provider. See the per-width check JSON.

## Exact rerun
Source and trees: `source.txt`. Isolated Expo TypeScript exited 0. 54/54 targeted mounted/auth/contracts including genuine disk display-only fallback, malformed current response, read ordering, session boundary, cold vs empty, and two independent external-link controls:
```
node --test frontend_mobile/scripts/{m4-next-shifts-guard,next-shifts-access,auth-startup,gm01-auth-clients}.test.cjs
```
Extract `fixture.tar.gz` separately for each exact checkout with installed deps and local Chromium. From each fixture directory:
```
CT_BASELINE=1 CT_PRODUCT=/path/to/baseline CT_EVIDENCE=/absolute/output/before bash ./run.sh
CT_PRODUCT=/path/to/candidate CT_EVIDENCE=/absolute/output/after CT_AXE=/absolute/axe-core/axe.min.js bash ./run.sh
```
Set `CT_PORT` and `CT_CHROMIUM` if different from fixture defaults. This does not establish installed Android/iOS, screen reader speech, trusted location, external Calendar/Maps, real attendance, or hosted acceptance. Layout transit from healthy bottom Refresh to first stale recovery placement is intentional; keyboard activation (not uninterrupted focus during that move) was exercised.

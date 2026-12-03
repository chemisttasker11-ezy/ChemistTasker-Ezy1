# Expo Worker Home: clear recovery without losing useful work

**Surface:** the Expo `/pharmacist/dashboard` and `/otherstaff/dashboard` route entry modules through React Native Web. No Android, iOS or physical-device acceptance is claimed. Synthetic read fixtures, not actual requests or provider behaviour.

- Before exact source: `f77d2afd4ea6e1eda284fe7ac0e46e81131b2c53`, tree `ad717fff799e958db2e6d873154954018c6e6ab2`.
- After exact isolated source: `d7f461c801e8715fd4e81cb0b399f2d18b96ed71`, tree `2466bc23002ec9e4c8a308849f3bc45814c90b09`. Its only source diff from the before tree is `frontend_mobile/roles/shared/dashboard/WorkerHome.tsx`.
- Independent visual critic inspected same-state 320px and 390px pairs, full failure and positive controls. They approved the scoped hierarchy and asked to remove repeated recovery prose. The final peer rechecked the actual rerender and the visible intermediate busy state, and approved this scope.

## Observed and changed

Platform worker, clock status refused while dashboard reads worked: the huge multicolour CTA and “Try again” made a failed read feel like the primary task, and did not say what clicking would check. The original also accepted two rapid keyboard activations, starting two repeated batches (observed three total including the initial read). Full outage had a different giant centered treatment. The updated neutral card describes the uncertainty, lets the user “Refresh Home”, and keeps already loaded recommendations and invoices visible. The existing branded next-action card remains for a confirmed clock status. A disabled busy label blocks repeat taps; the guard does not perform clock operations, bookings, or navigation. It is tied to the current loader and existing response generation. It also avoids claiming an outage is definitely due to being offline. The full outage offers the same recovery; it never presents fabricated empty content.

Design System: reused canonical SectionCard, Button, and Inter/body tokens; no new palette, dependency or authority. Impeccable Operate/critique/craft floor: reduced decorative severity and put the actual next step next to the message. Expo and Vercel React Native guidance: explicit async state, existing accessible hit target and minimal section/component work. Original Phase 4 playbook NA01 and Light Senior Review: actual keyboard action and correct in-scope recovery, no changed business policy. Launcher could not run locally; repo guidance applied directly.

## Evidence and tests

- Partial clock failure at 320×820 and 390×820, pharmacy name and finance values populated, light theme: `partial-{320,390}-{before,after}.png`.
- Critical Home reads all fail at 390×820: `all-fail-390-{before,after}.png`.
- Single read in progress, with known sections retained at 390×820: `partial-390-refreshing.png`.
- Positive clocked screen and staff roster baseline comparisons were byte-identical before/after (see hashes). Existing clock CTA route is still `/attendance/clock`; confirmed status is not invented when the clock read fails.
- Before: six replay controls, demonstrating duplicate reads. After: seven Chromium scenarios; 3 scoped RNW axe checks had zero violations (selected WCAG 2.0 A/AA and 2.1 AA tags). Keyboard Enter completes successful recovery with one extra batch, guarded retries restore the button if the read fails again, no inferred clock action or navigation, and the already-loaded recommendation correctly routes to `/pharmacist/shifts/12`. The test only records destination intents; it does not claim the mock router launched an installed destination.
- 16 Node logic/fallback checks and complete Expo source-mapped TypeScript check passed at the after source. Full native suite and platform screen-reader validation remain pending.
- **Open, distinct density issue:** synthetic RNW 320px Staff Home at 130% CSS zoom wraps the `Requests` heading mid-word while its existing action shares the header; both source captures are byte-identical. This is not a passing 130% visual disposition. Fix the Worker Home consumer/canonical SectionCard response under a separate review against its other affected surfaces. At 320px nominal, `Shifts for you` also wraps at words because its existing action is long; still legible, and not part of this patch. The application currently binds this native screen to light tokens; neither browser zoom nor RNW represent OS dynamic type, TalkBack, or VoiceOver.

## Portable fixture

Extract `wave11-worker-home-rnw-fixture.tgz` into an empty scratch directory. Use a reconstructed exact source checkout for `CT_SOURCE_ROOT`, installed locked mobile/web dependencies, and set:
- `CT_VITE_JS`: path to the workspace's installed `frontend_web/node_modules/vite/bin/vite.js`.
- `CT_PLAYWRIGHT`: installed Playwright module directory; `CT_CHROMIUM`: Chromium executable (verified Chromium 143.0.7499.0; Node 24.22.3, Playwright 1.60.0-alpha-1775951570000, react-native-web 0.21.4, Paper 5.15.3, axe-core 4.11.4); `CT_AXE_JS`: installed `axe-core/axe.min.js`.
- `CT_LUCIDE_WEB`: the existing `frontend_web/node_modules/lucide-react/dist/cjs/lucide-react.js` for equivalent icon shapes in the browser shim.
- `CT_FIXTURE_FONTS`: directory containing `Inter_400Regular.ttf`, `Inter_500Medium.ttf`, `Inter_600SemiBold.ttf`, `Outfit_500Medium.ttf`, and `Outfit_600SemiBold.ttf`, copied unmodified from the locked mobile packages `@expo-google-fonts/inter` and `@expo-google-fonts/outfit`.
- Optional `CT_EVIDENCE_OUT` (default current directory), `CT_PROBE_PORT` (default 4911). Use separate fresh fixture directories for before and after so its installed dependencies and screenshots remain isolated.

From each fresh fixture directory:
```sh
bash run.sh before partial:320 partial:390 all-fail:390 clocked:390 double-fail:390 internal:320:1.3
bash run.sh after partial:320 partial:390 all-fail:390 clocked:390 retry:390 double-fail:390 internal:320:1.3
```

Fixture uses real routed components, semantic tokens, BrandBanner, SectionCard and Button. Expo router/auth/API/gradient interpolation, haptics, animations/activity indicator and unsupported device modules are scoped browser doubles; the Button's busy/disabled semantics are projected onto RNW by the pressable adapter. Data and time are fixed for equivalent inspection. No native completion, backend concurrency or remote gates inferred.

A fresh archive extraction reran the 390px partial and keyboard retry cases; the settled and intermediate busy PNGs matched the approved originals byte for byte.

# Phase 4 Wave 36 Web: availability mini-calendar

Candidate `ba5fa348c3cf6c9c66584fe6fbe387466ce8ca3c` (tree `e5fb732ea493b1692beff098181c030c115fb423`) versus exact W35 `87800f5b9d1ed1dc3524131e512bc2c02dea44f4`. Route: `/dashboard/pharmacist/availability`. See the [tracked scope and identity](source.txt). Local production Vite build, synthetic Pharmacist, December 2026 and Australia/Brisbane. No external request reached a provider. The retained maps loader may try its pre-existing SDK request; the test aborts that request before network. No API write was allowed or observed in the calendar cases. No install, device, touch hardware, seeded backend or provider acceptance is inferred.

## Meaningful defect, minimal design correction
The old fixed white canvas fought the dark theme: month label and ordinary day numbers were almost lost and the navigation icons disappeared into the background. Light-mode adjacent-month dates remained live but used 35% opacity and were difficult to read. A focused date responded to mouse down but did not change on a native keyboard Enter. These failures reproduce at 320px, 390px and 1440px.

The light calendar keeps its established deep-purple regular dates and selected violet. The dark calendar uses the canonical ink canvas and crisp text, with purple saved/selected dates and a restrained green recurring preview. Adjacent-month numbers now use the theme's secondary ink rather than whole-button opacity, and both view sizes preserve the existing Monday-first 42-day geometry. Keyboard/assistive native click toggles once only: pointer mouse-down still prepares the same date/drag operation and pointer click does not repeat it. Left-button drag retains the same select-and-extend behavior; right click no longer acts as selection. Each date exposes its full civil date and a pressed state, and the two arrows have names and retain focus on navigation. Typing and actual date-generation, recurrence, permission, save and backend policy are unchanged.

The focus ring is a quiet brand token, not an animated focus pulse. Pointer ripple is retained. Month arrows are 44×44 at all widths. Desktop date cells fit 71.1×44; the 7-column mobile canvas cannot fit 44px across each date without a wider canvas or different pattern. The tested 320/390 date cells are 24.6×38 and 31.7×38; both now exceed the WCAG 2.2 AA size minimum, without claiming 44px or general mobile/AT acceptance. The nearby existing mode-switch buttons are outside W36 and still warrant separate dark contrast review.

## Rendered portfolio
[Dark matched pairs](dark-paired-portfolio.png), [light matched pairs](light-paired-portfolio.png): old on the left, fixed on the right; top to bottom 320, 390, 1440. Actual audited application captures, same data/time/theme; focus is on December 2, with December 8 independently selected and December 18 saved. For native scale, open [320 dark before](screens/before-320-dark-selected-focus.png), [320 dark after](screens/after-320-dark-selected-focus.png), [390 dark full viewport](screens/after-390-dark-selected-focus-viewport.png), and [1440 dark recurring preview](screens/after-1440-dark-recurring.png). The montage is just a scaled arrangement of raw PNGs, not new art or an approved global snapshot replacement.

Actual painted contrast from all six fixed captures:
| Part | Light (before → after) | Dark (before → after) |
| --- | --- | --- |
| Month heading | 18.18 → 18.18 | 1.13 → 15.96 |
| Arrow glyph | 4.61 → 11.12 | ~1.00 → 8.41 |
| Regular day | 11.12 → 11.12 | 1.81 → 15.96 |
| Adjacent-month date | 2.05 → 5.30 | 1.22 → 9.03 |
| Selected white text on violet | 9.21 → 9.21 | 9.21 → 9.21 |
| New keyboard focus ring | 11.12 | 8.41 |
| Recurring preview on its tint | 6.19 | 8.48 |

Computed styles are used only to locate named expected foregrounds; [the replayable sampler](sample-calendar-pixels.py) checks actual RGB and observed ink pixel counts against their real background and verifies the three ring-edge crops. See [all rendered colour receipts](painted-contrast.json). Baseline transparent/opacity colours are supported from the same screenshot pixels. Axe flagged three colour-contrast nodes as incomplete around focus (focused date, nearby ordinary date, selected date); no scoped violations. Painted-pixel sampling covers their matching color/state groups; no full-page accessibility compliance is inferred.

Applied the repository design-system state guidance (canonical semantic surfaces and clear pressed/hover/focus states), Impeccable hardening/craft-floor (actual incumbent on both themes, keyboard and pointer, responsive quality without reworking approved geometry), and the senior handbook (exact revisions, controlled fixtures, reliable screenshots, distinct verification scopes). Before/after renders of all six dimensions were inspected.

## Verification and replay
- 6/6 matched baseline Chromium reproductions and 6/6 candidate interactions: 42 cells, Enter and Space exactly once, actual held-pointer drag, adjacent previous/next dates, right-click control, explicit month navigation, independent saved/date-off wording, unchanged selected input across month navigation, recurring preview, no horizontal overflow. Candidate scoped axe 6 scans, zero violations; incomplete as above.
- 4/4 targeted W35 Chromium regressions on the same candidate (uncertain recurrence end, partial regular save/manual reselect, availability 503 keyboard recovery, existing Dates off request ID). Full Vite TypeScript and production build passed. No Phase 3 or Expo changes.
- Independent review is separate; this package is implementing lane verification, not release approval.

Build both checkouts with the existing Shared Core/dependency setup and `VITE_API_URL=http://127.0.0.1:8000 npm run build -- --outDir /tmp/w36-after` in `frontend_web`. Serve the before and after builds with local Vite preview; no backend should listen at port 8000. Copy the included config into candidate `frontend_web/e2e`, then:

```bash
CT_CALENDAR_PORT=46865 CT_CALENDAR_SCREENSHOTS=1 CT_CALENDAR_RESULTS=/tmp/w36-one \
  CT_CALENDAR_AXE_FILE=/absolute/path/to/axe-core/axe.min.js \
  node node_modules/@playwright/test/cli.js test --config playwright.local.mjs --grep '320px dark'
```

For before append `CT_CALENDAR_BASELINE=1` and the before preview's port. Repeat the six width/theme pairs. If a restricted Chromium is supplied via `CT_CHROMIUM`, use fresh single-test browser processes for reproducibility. Run `python3 sample-calendar-pixels.py screens` to recheck the retained raw screenshot pairs.
